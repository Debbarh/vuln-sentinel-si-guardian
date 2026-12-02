import {it,expect,vi} from 'vitest';
import {createHash,randomUUID} from 'node:crypto';
import {DesktopEngine,ORIGIN} from '../src/engine.mjs';
import {CollectorScheduler} from '../src/automation.mjs';
import {RemoteDiscovery} from '../src/remote-discovery.mjs';
import {defaultRemotePolicy} from '../shared/remote-policy.ts';
import {defaultAutomationPolicy,validateAutomationPolicy} from '../shared/automation-policy.ts';
import {handleCollector} from './server-handler.ts';
import {fail} from '../shared/client.mjs';
const id='11111111-1111-4111-8111-111111111111',lease='33333333-3333-4333-8333-333333333333';
const profile={name:'local-only',protocol:'ssh',username:'inventory',password:'LOCAL-PASSWORD-NEVER-SENT',ca_pem:'',host_key:'ssh-ed25519 '+Buffer.from('synthetic-public-host-key').toString('base64')};
function fixture(count=1){
 let record=null,publicKey='',sequence='0',now=Date.now(),status='active';const received=[],accepted=new Map(),hash=v=>createHash('sha256').update(v).digest('hex');
 const auto={revision:1,config:{...defaultAutomationPolicy(),enabled:true,glpi:false,remote:true,transmit:true,interval_minutes:60,timezone:'UTC'}},scope={revision:1,config:{...defaultRemotePolicy(),enabled:true,interval_minutes:120,timezone:'UTC',targets:Array.from({length:count},(_,i)=>({id:randomUUID(),address:'192.168.10.'+(i+20),protocol:'ssh',port:22,tls_name:'',credential_ref:profile.name}))}};
 const rpc=async(url,init)=>{const p=JSON.parse(await new Response(init.body).text());let result;
  if(url.endsWith('watch_collector_enroll')){publicKey=p.public_key;result={id,fingerprint:hash(Buffer.from(publicKey,'hex')),status};}
  else if(url.endsWith('watch_collector_key'))result={id,public_key:publicKey,fingerprint:hash(Buffer.from(publicKey,'hex')),status,sequence};
  else if(url.endsWith('watch_collector_automation_mandate')||url.endsWith('watch_collector_remote_mandate'))result={collector_id:id,request_id:p.request_id,key_fingerprint:p.key_fingerprint,...(url.endsWith('remote_mandate')?scope:auto),issued_at:new Date(now).toISOString(),expires_at:new Date(now+299000).toISOString()};
  else if(url.endsWith('watch_collector_begin'))result=accepted.get(p.batch)??{ack:false,lease};
  else if(url.endsWith('watch_collector_receive')){received.push(p.payload_text);sequence=String(Number(sequence)+1);result={ack:true,id:p.batch,hash:hash(p.payload_text),sequence,status:'queued'};accepted.set(p.batch,result);}
  else throw Error('unexpected fixture RPC');return Response.json(result);
 };
 const http=vi.fn((url,init)=>handleCollector(new Request(url,init),{url:'http://fixture.invalid',collectorOrigin:ORIGIN,serviceKey:'NOT-A-REAL-KEY'},rpc,()=>now));
 const store={available:async()=>true,read:async()=>structuredClone(record),write:async v=>{record=structuredClone(v);},exclusive:async fn=>fn()},engine=new DesktopEngine(store,{http,clock:()=>now,monotonic:()=>now});
 const worker={collect:vi.fn(async(cid,{remote:{target}})=>Buffer.from(JSON.stringify({deviceid:`cyber-skill-remote-${cid}-${target.id}`,content:{versionclient:'GLPI 1.21',hardware:{name:'SYNTHETIC-COMPUTER'},softwares:[{name:'Synthetic software',version:'1'}],password:'DEVICE-SECRET'}})))};
 const remote=new RemoteDiscovery(engine,worker,{clock:()=>now}),local=vi.fn(),scheduler=new CollectorScheduler(engine,local,{remote,clock:()=>now});
 return {engine,store,worker,remote,scheduler,local,http,received,auto,scope,clock:()=>now,advance:ms=>{now+=ms;},revoke:()=>{status='revoked';}};
}
async function ready(f){await f.engine.initialise();await f.engine.enroll(randomUUID(),'cse_'+'a'.repeat(64));await f.engine.saveRemoteProfile(profile);}
it('accepts legacy policies unchanged and only accepts an explicit boolean remote task',()=>{
 const legacy=defaultAutomationPolicy();expect(validateAutomationPolicy(legacy)).toBe(legacy);expect(Object.hasOwn(legacy,'remote')).toBe(false);
 expect(()=>validateAutomationPolicy({...legacy,enabled:true,glpi:false,remote:true})).not.toThrow();
 expect(()=>validateAutomationPolicy({...legacy,enabled:true,glpi:false})).toThrow();
 for(const remote of [null,'true',1])expect(()=>validateAutomationPolicy({...legacy,remote})).toThrow();
});
it('requires standing consent plus the exact authorised scope and local profile',async()=>{
 const f=fixture();await ready(f);expect(await f.scheduler.tick()).toBe(false);await expect(f.scheduler.enable(false)).rejects.toThrow('collection_consent');
 await f.engine.removeRemoteProfile(profile.name);await expect(f.scheduler.enable(true)).rejects.toThrow('mandate_required');expect(f.worker.collect).not.toHaveBeenCalled();
});
it('schedules only explicit remote computers and honours the slower cadence without sending credentials',async()=>{
 const f=fixture();await ready(f);await f.scheduler.enable(true);expect(await f.scheduler.tick()).toBe(true);expect(f.local).not.toHaveBeenCalled();expect(f.worker.collect).toHaveBeenCalledTimes(1);expect(f.received).toHaveLength(1);
 expect(JSON.stringify(f.http.mock.calls)).not.toContain(profile.password);expect(f.received[0]).not.toContain('DEVICE-SECRET');const a=await f.scheduler.state();expect(a.lastSuccess).toBe(f.clock());expect(a.nextAt).toBe(f.clock()+120*60000);
 f.advance(60*60000);expect(await f.scheduler.tick()).toBe(false);expect(f.worker.collect).toHaveBeenCalledTimes(1);
});
it('leaves automatically generated reports for human review when transmission is disabled',async()=>{
 const f=fixture();await ready(f);f.auto.config.transmit=false;await f.scheduler.enable(true);await f.scheduler.tick();const before=await f.store.read();expect(before.pending.automation.job).toBe('remote');expect(before.automation.lastSuccess).toBe(null);expect(f.received).toHaveLength(0);
 f.advance(120*60000+1);expect(await f.scheduler.tick()).toBe(false);expect(f.worker.collect).toHaveBeenCalledTimes(1);await expect(f.engine.deliver('push',true)).rejects.toThrow('review_required');
 await f.engine.preview();await f.engine.deliver('push',true);f.advance(120*60000+1);expect(await f.scheduler.tick()).toBe(true);expect(f.worker.collect).toHaveBeenCalledTimes(1);expect((await f.scheduler.state()).lastSuccess).toBe(f.clock());
});
it('recovers a lost acknowledgement after restart without collecting again',async()=>{
 const f=fixture();await ready(f);await f.scheduler.enable(true);const http=f.engine.http;let lose=true;f.engine.http=async(url,init)=>{const response=await http(url,init);if(url.endsWith('/push')&&lose){lose=false;throw Error('lost response');}return response;};
 expect(await f.scheduler.tick()).toBe(false);expect(f.received).toHaveLength(1);f.advance(61000);const scheduler=new CollectorScheduler(f.engine,f.local,{remote:new RemoteDiscovery(f.engine,f.worker,{clock:f.clock}),clock:f.clock});expect(await scheduler.tick()).toBe(true);expect(f.worker.collect).toHaveBeenCalledTimes(1);expect(f.received).toHaveLength(1);expect((await scheduler.state()).lastSuccess).toBe(f.clock());
});
it('stops at a rejected password, preserves successful reports and blocks restart or scope changes',async()=>{
 const f=fixture(3);await ready(f);const collect=f.worker.collect;f.worker.collect=vi.fn(async(...args)=>f.worker.collect.mock.calls.length===2?fail('remote_auth'):collect(...args));await f.scheduler.enable(true);expect(await f.scheduler.tick()).toBe(false);
 const r=await f.store.read();expect(f.worker.collect).toHaveBeenCalledTimes(2);expect(r.pending.count).toBe(1);expect(r.remoteRun.blockedProfile).toBe(profile.name);expect(r.automation.enabled).toBe(false);expect(r.automation.error).toBe('remote_auth');expect(r.automation.lastSuccess).toBe(null);expect(f.received).toHaveLength(0);
 f.advance(86400000);const restarted=new CollectorScheduler(f.engine,f.local,{remote:f.remote,clock:f.clock});expect(await restarted.tick()).toBe(false);f.scope.revision++;await expect(restarted.enable(true)).rejects.toThrow('remote_auth');await f.engine.saveRemoteProfile({...profile,name:'unrelated'});await expect(restarted.enable(true)).rejects.toThrow('remote_auth');expect(f.worker.collect).toHaveBeenCalledTimes(2);
});
it('does not retry partially unavailable computers before the approved cadence, even after restart',async()=>{
 const f=fixture(2);await ready(f);const collect=f.worker.collect;f.worker.collect=vi.fn(async(...args)=>args[1].remote.target.address.endsWith('.21')?fail('remote_unavailable'):collect(...args));await f.scheduler.enable(true);expect(await f.scheduler.tick()).toBe(false);expect((await f.scheduler.state()).error).toBe('remote_partial');expect((await f.scheduler.state()).lastSuccess).toBe(null);
 f.advance(61000);const restarted=new CollectorScheduler(f.engine,f.local,{remote:f.remote,clock:f.clock});expect(await restarted.tick()).toBe(false);expect(f.worker.collect).toHaveBeenCalledTimes(2);f.advance(120*60000);await restarted.tick();expect(f.worker.collect).toHaveBeenCalledTimes(4);
});
it('requires renewed consent when scope changes and discards a result after a mid-run policy change',async()=>{
 const f=fixture();await ready(f);await f.scheduler.enable(true);f.scope.revision++;expect(await f.scheduler.tick()).toBe(false);expect((await f.scheduler.state()).enabled).toBe(false);expect(f.worker.collect).not.toHaveBeenCalled();
 const g=fixture();await ready(g);const collect=g.worker.collect;g.worker.collect=vi.fn(async(...args)=>{const b=await collect(...args);g.auto.revision++;return b;});await g.scheduler.enable(true);expect(await g.scheduler.tick()).toBe(false);expect((await g.store.read()).pending).toBe(null);expect(g.received).toHaveLength(0);expect((await g.scheduler.state()).enabled).toBe(false);
});
it('durably pauses in-flight remote collection and never sends a manual remote batch automatically',async()=>{
 const f=fixture();await ready(f);await f.scheduler.enable(true);let start;const started=new Promise(r=>{start=r;});f.worker.collect=vi.fn(async(_id,{signal})=>{start();return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{try{fail('collection_cancelled');}catch(e){reject(e);}},{once:true}));});const tick=f.scheduler.tick();await started;await f.scheduler.pause();await tick;expect((await f.scheduler.state()).enabled).toBe(false);expect((await f.store.read()).pending).toBe(null);
 const g=fixture();await ready(g);await g.remote.step(await g.remote.authority(),{consent:true});const before=(await g.store.read()).pending;await g.scheduler.enable(true);expect(await g.scheduler.tick()).toBe(false);expect((await g.store.read()).pending).toEqual(before);expect(g.received).toHaveLength(0);
});
it('invalidates local automatic approval when a local remote profile changes',async()=>{
 const f=fixture();await ready(f);await f.scheduler.enable(true);await f.engine.saveRemoteProfile({...profile,password:'CORRECTED-LOCAL-PASSWORD'});expect((await f.scheduler.state()).enabled).toBe(false);expect(await f.scheduler.tick()).toBe(false);expect(f.worker.collect).not.toHaveBeenCalled();
});
it('continues batches above fifty computers without rescanning prior batches',async()=>{
 const f=fixture(52);await ready(f);await f.scheduler.enable(true);await f.scheduler.tick();expect(f.worker.collect).toHaveBeenCalledTimes(50);expect((await f.scheduler.state()).lastSuccess).toBe(null);f.advance(300001);await f.scheduler.tick();expect(f.worker.collect).toHaveBeenCalledTimes(52);expect(f.received).toHaveLength(2);expect((await f.scheduler.state()).lastSuccess).toBe(f.clock());
});
it('does not turn a lost acknowledgement for a partial run into immediate recollection',async()=>{
 const f=fixture(2);await ready(f);const collect=f.worker.collect;f.worker.collect=vi.fn(async(...args)=>args[1].remote.target.address.endsWith('.21')?fail('remote_unavailable'):collect(...args));await f.scheduler.enable(true);const http=f.engine.http;let lose=true;f.engine.http=async(url,init)=>{const response=await http(url,init);if(url.endsWith('/push')&&lose){lose=false;throw Error('lost response');}return response;};
 expect(await f.scheduler.tick()).toBe(false);expect(f.worker.collect).toHaveBeenCalledTimes(2);f.advance(61000);const restarted=new CollectorScheduler(f.engine,f.local,{remote:f.remote,clock:f.clock});expect(await restarted.tick()).toBe(false);expect(f.received).toHaveLength(1);expect(f.worker.collect).toHaveBeenCalledTimes(2);expect((await restarted.state()).error).toBe('remote_partial');expect((await restarted.state()).nextAt).toBeGreaterThanOrEqual(f.clock()+120*60000);
});
