import {it,expect,vi} from 'vitest';
import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {DesktopEngine,ORIGIN} from '../src/engine.mjs';
import {EncryptedStore} from '../src/store.mjs';
import {RemoteDiscovery} from '../src/remote-discovery.mjs';
import {RemoteMandate} from '../src/remote-mandate.mjs';
import {validateRemotePolicy,defaultRemotePolicy} from '../shared/remote-policy.ts';
import {validateRemoteProfile} from '../src/remote-profiles.mjs';
import {fail} from '../shared/client.mjs';
import {handleCollector} from './server-handler.ts';
const id='11111111-1111-4111-8111-111111111111',tid='22222222-2222-4222-8222-222222222222',lease='33333333-3333-4333-8333-333333333333';
const target={id:tid,address:'192.168.10.20',protocol:'ssh',port:22,tls_name:'',credential_ref:'linux-local'};
const profile={name:'linux-local',protocol:'ssh',username:'inventory',password:'ONLY-LOCAL-AUTH-SECRET',ca_pem:'',host_key:'ssh-ed25519 '+Buffer.from('synthetic-public-host-key-fixture').toString('base64')};
function fixture(){let r=null,pub='',status='active',now=Date.now(),sequence='0';const received=[],accepted=new Map(),digest=v=>createHash('sha256').update(v).digest('hex');
 const policy={revision:1,config:{...defaultRemotePolicy(),enabled:true,targets:[{...target}]}};
 const rpc=vi.fn(async(url,init)=>{const p=JSON.parse(await new Response(init.body).text());let data;
 if(url.endsWith('watch_collector_enroll')){pub=p.public_key;data={id,fingerprint:digest(Buffer.from(pub,'hex')),status};}
 else if(url.endsWith('watch_collector_key'))data={id,public_key:pub,fingerprint:digest(Buffer.from(pub,'hex')),status,sequence};
 else if(url.endsWith('watch_collector_remote_mandate'))data={collector_id:id,request_id:p.request_id,key_fingerprint:p.key_fingerprint,...policy,issued_at:new Date(now).toISOString(),expires_at:new Date(now+299000).toISOString()};
 else if(url.endsWith('watch_collector_begin'))data=accepted.get(p.batch)??{ack:false,lease};
 else if(url.endsWith('watch_collector_receive')){received.push(p.payload_text);sequence=String(Number(sequence)+1);data={ack:true,id:p.batch,hash:digest(p.payload_text),sequence,status:'queued'};accepted.set(p.batch,data);}
 else throw Error('unexpected fixture RPC');return Response.json(data);});
 const http=vi.fn((url,init)=>handleCollector(new Request(url,init),{url:'http://fixture.invalid',collectorOrigin:ORIGIN,serviceKey:'FIXTURE-NOT-SECRET'},rpc,()=>now));
 const store={available:async()=>true,read:async()=>structuredClone(r),write:async v=>{r=structuredClone(v);},exclusive:async fn=>fn()};
 const engine=new DesktopEngine(store,{http,clock:()=>now,monotonic:()=>now});
 const worker={collect:vi.fn(async(cid,{remote:{target:t}})=>Buffer.from('{"deviceid":"cyber-skill-remote-'+cid+'-'+t.id+'","itemtype":"Computer","content":{"versionclient":"GLPI 1.21","hardware":{"name":"DELL-FIXTURE"},"bios":{"smanufacturer":"Dell Inc.","smodel":"OptiPlex"},"users":[{"login":"alice"}],"softwares":[{"name":"Firefox","version":"140"}],"password":"DEVICE-SECRET","license_key":"LICENSE-SECRET","future":{"counter":18446744073709551615}}}'))};
 return {engine,store,http,rpc,policy,worker,received,discovery:new RemoteDiscovery(engine,worker,{clock:()=>now}),revoke:()=>{status='revoked';},advance:n=>{now+=n;}};
}
async function ready(f){await f.engine.initialise();await f.engine.enroll(tid,'cse_'+'a'.repeat(64));await f.engine.saveRemoteProfile(profile);}
it('retains exhaustive hardware/software/user fields and exact numbers, removes secrets, reviews before the original signed GLPI push',async()=>{
 const f=fixture();await ready(f);await f.discovery.step(await f.discovery.authority(),{consent:true});expect(f.worker.collect).toHaveBeenCalledTimes(1);expect(f.received).toHaveLength(0);
 const s=await f.engine.state();expect(s.pending.kind).toBe('remote');expect(s.remoteRun).toMatchObject({successes:1,failures:0,index:1});expect(JSON.stringify(s)).not.toContain(profile.password);
 await expect(f.engine.deliver('push',true)).rejects.toThrow('review_required');const p=await f.engine.preview();expect(p.reports[0]).toMatch(/DELL-FIXTURE/);expect(p.reports[0]).toContain('Firefox');expect(p.reports[0]).toContain('alice');expect(p.reports[0]).toContain('18446744073709551615');expect(p.reports[0]).not.toMatch(/DEVICE-SECRET|LICENSE-SECRET|ONLY-LOCAL/);
 expect(JSON.parse(p.reports[0]).cyber_skill_remote).toEqual({target_id:tid,address:target.address,protocol:'ssh',port:22,revision:1});await f.engine.deliver('push',true);expect(f.received).toHaveLength(1);expect(f.http.mock.calls.every(c=>!c[1].body.includes(profile.password))).toBe(true);
});
it('requires local consent, matching local credentials and an empty pending slot',async()=>{const f=fixture();await ready(f);const m=await f.discovery.authority();await expect(f.discovery.step(m)).rejects.toThrow('collection_consent');await f.engine.removeRemoteProfile(profile.name);await expect(f.discovery.step(m,{consent:true})).rejects.toThrow('mandate_required');await f.engine.saveRemoteProfile(profile);await f.engine.prepare([Buffer.from('{"deviceid":"original-pending","content":{"versionclient":"GLPI"}}')]);const before=await f.store.read();await expect(f.discovery.step(m,{consent:true})).rejects.toThrow('pending_batch_exists');expect((await f.store.read()).pending).toEqual(before.pending);expect(f.worker.collect).not.toHaveBeenCalled();});
it('does not run if revoked or offline, discards bytes if scope changes mid-collection',async()=>{
 const f=fixture();await ready(f);const m=await f.discovery.authority();f.revoke();await expect(f.discovery.step(m,{consent:true})).rejects.toThrow('forbidden');expect(f.worker.collect).not.toHaveBeenCalled();
 const g=fixture();await ready(g);const original=g.worker.collect;g.worker.collect=vi.fn(async(...args)=>{const b=await original(...args);g.policy.revision++;return b;});await expect(g.discovery.step(await g.discovery.authority(),{consent:true})).rejects.toThrow('mandate_changed');expect((await g.engine.state()).pending).toBe(null);
 const h=fixture();await ready(h);const hm=await h.discovery.authority();h.engine.http=vi.fn().mockRejectedValue(Error('offline'));await expect(h.discovery.step(hm,{consent:true})).rejects.toThrow('offline');expect(h.worker.collect).not.toHaveBeenCalled();
});
it('reports individual trust/authentication failures without fabricating devices or leaking dependency output',async()=>{const f=fixture();await ready(f);f.worker.collect=vi.fn(async()=>fail('remote_trust_or_auth'));await f.discovery.step(await f.discovery.authority(),{consent:true});const s=await f.engine.state();expect(s.pending).toBe(null);expect(s.remoteRun).toMatchObject({successes:0,failures:1,errors:[{address:target.address,code:'remote_trust_or_auth'}]});});
it('cancels in-flight work and keeps reports off the server',async()=>{const f=fixture();await ready(f);f.worker.collect=vi.fn(async(_id,{signal})=>{f.discovery.stop();expect(signal.aborted).toBe(true);fail('collection_cancelled');});await expect(f.discovery.step(await f.discovery.authority(),{consent:true})).rejects.toThrow('collection_cancelled');expect((await f.engine.state()).pending).toBe(null);expect(f.received).toHaveLength(0);});
it.each(['8.8.8.8','127.0.0.1','169.254.1.2','10.0.0.1/8','localhost','192.168.001.001','::ffff:192.168.10.20'])('refuses public, indirect or noncanonical targets %s',address=>{expect(()=>validateRemotePolicy({...defaultRemotePolicy(),targets:[{...target,address}]})).toThrow();});
it('rejects secret-bearing policies, duplicate addresses, invalid profile trust and incompatible protocols',()=>{expect(()=>validateRemotePolicy({...defaultRemotePolicy(),password:'SECRET'})).toThrow();expect(()=>validateRemotePolicy({...defaultRemotePolicy(),targets:[target,{...target,id:id}]})).toThrow();expect(()=>validateRemoteProfile({...profile,host_key:''})).toThrow('remote_trust_required');expect(()=>validateRemoteProfile({...profile,protocol:'winrm',host_key:'',ca_pem:''})).toThrow('remote_trust_required');});
it('keeps fresh correlated mandates only in memory and expires on clock rollback or restart',async()=>{const f=fixture();await ready(f);await f.engine.fetchRemoteMandate();expect((await f.engine.state()).remoteMandate.status).toBe('ready');expect((await f.store.read()).remoteMandate).toBeUndefined();const restarted=new DesktopEngine(f.store,{http:f.http});expect((await restarted.state()).remoteMandate).toBe(null);f.advance(300001);expect((await f.engine.state()).remoteMandate.status).toBe('expired');f.engine.http=vi.fn().mockRejectedValue(Error('offline'));await expect(f.engine.fetchRemoteMandate()).rejects.toThrow('offline');expect((await f.engine.state()).remoteMandate).toBe(null);const now=Date.now(),m=new RemoteMandate({revision:1,config:{...defaultRemotePolicy(),enabled:true,targets:[target]},issued_at:new Date(now).toISOString(),expires_at:new Date(now+299000).toISOString()},now,100);expect(m.fresh(now-1,101)).toBe(false);});
it('encrypts remote passwords at rest and never exposes them in renderer or network summaries',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'remote-encryption-')),key=randomBytes(32);const crypto={available:async()=>true,encrypt:async v=>{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);const b=Buffer.concat([c.update(v,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),b]);},decrypt:async b=>{const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString();}};
 try{const engine=new DesktopEngine(new EncryptedStore(path.join(dir,'private'),crypto));await engine.initialise();const s=await engine.saveRemoteProfile(profile);expect(JSON.stringify(s)).not.toContain(profile.password);expect(fs.readFileSync(engine.store.file).includes(Buffer.from(profile.password))).toBe(false);expect((await engine.record()).remoteProfiles[0].password).toBe(profile.password);}finally{key.fill(0);fs.rmSync(dir,{recursive:true,force:true});}
});

it('stops on the first rejected credential and keeps it blocked across restart, scope changes and unrelated profile edits',async()=>{
 const f=fixture();await ready(f);f.policy.config.targets.push({...target,id:'44444444-4444-4444-8444-444444444444',address:'192.168.10.21'});f.worker.collect=vi.fn(async()=>fail('remote_auth'));
 await f.discovery.step(await f.discovery.authority(),{consent:true});expect(f.worker.collect).toHaveBeenCalledTimes(1);expect((await f.engine.state()).remoteRun).toMatchObject({index:1,total:2,failures:1,successes:0,blockedProfile:profile.name});
 const restarted=new DesktopEngine(f.store,{http:f.http,clock:f.engine.clock,monotonic:f.engine.monotonic}),discovery=new RemoteDiscovery(restarted,f.worker,{clock:f.engine.clock});f.policy.revision++;
 await restarted.saveRemoteProfile({...profile,name:'unrelated'});await expect(discovery.step(await discovery.authority(),{consent:true})).rejects.toThrow('remote_auth');expect(f.worker.collect).toHaveBeenCalledTimes(1);
 await restarted.removeRemoteProfile('unrelated');await expect(discovery.step(await discovery.authority(),{consent:true})).rejects.toThrow('remote_auth');
 await restarted.saveRemoteProfile({...profile,password:'CORRECTED-SYNTHETIC-PASSWORD'});expect((await restarted.state()).remoteRun).toBe(null);
});
