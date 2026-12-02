import {stringify} from 'lossless-json';
import {policyDigest} from './automation.mjs';
import {fetchRemoteMandate} from './remote-mandate.mjs';
import {readFullReport} from '../shared/report-json.ts';
import {fail,MAX_REPORT_BYTES} from '../shared/client.mjs';
const safeErrors=new Set(['remote_unavailable','remote_tls','remote_auth','remote_trust_or_auth','remote_host_key','collection_timeout','collection_failed','invalid_report']);
const hash=m=>policyDigest(m.value.config);

/** Sequential explicit endpoints only: no subnet expansion, broadcast or credential probing. */
export class RemoteDiscovery {
 constructor(engine,worker,{clock=Date.now,mandate=fetchRemoteMandate}={}){Object.assign(this,{engine,worker,clock,mandate});this.running=false;this.progress=null;this.controller=null;}
 stop(){this.controller?.abort();}
 async authority(){const r=await this.engine.record();return this.mandate(r.identity,this.engine.http,this.clock,this.engine.monotonic);}
 async step(expected,{consent=false,signal,authorize,scheduled,cycle=null}={}){
  if(consent!==true)fail('collection_consent');if(scheduled&&(typeof authorize!=='function'||!cycle||scheduled.cycle!==cycle||scheduled.job!=='remote'))fail('collection_consent');if(this.running)fail('collector_locked');this.running=true;this.controller=new AbortController();
  const cancel=()=>this.controller?.abort();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
  const files=[];let size=0;
  try{
   const initial=await this.engine.store.exclusive(async()=>{const r=await this.engine.record();if(r.pending)fail('pending_batch_exists');return r;}),fingerprint=hash(expected);
   if(initial.remoteRun?.blockedProfile)fail('remote_auth');
   if(expected.summary(this.clock(),this.engine.monotonic(),initial.remoteProfiles).status!=='ready')fail('mandate_required');
   const fresh=async target=>{if(this.controller.signal.aborted)fail('collection_cancelled');await authorize?.();const m=await this.authority();if(m.value.revision!==expected.value.revision||hash(m)!==fingerprint)fail('mandate_changed');m.authoriseTarget(target,this.clock(),this.engine.monotonic(),initial.remoteProfiles);return m;};
   const old=initial.remoteRun;
   let run=old&&old.hash===fingerprint&&old.revision===expected.value.revision&&(old.cycle??null)===cycle&&old.index<expected.targets.length?structuredClone(old):{hash:fingerprint,revision:expected.value.revision,cycle,index:0,total:expected.targets.length,successes:0,failures:0,errors:[],completedAt:null};
   for(let index=run.index;index<expected.targets.length;index++){
    const target=expected.targets[index];await fresh(target);this.progress={...run};
    const profile=initial.remoteProfiles.find(p=>p.name===target.credential_ref&&p.protocol===target.protocol);if(!profile)fail('credentials_invalid');
    let raw,clean,validation=null,validationError=null;
    const timer=setInterval(()=>{if(validation)return;validation=fresh(target).catch(e=>{validationError=e;this.controller.abort();}).finally(()=>{validation=null;});},30000);
    try{
     raw=await this.worker.collect(initial.identity.state.collectorId,{mode:'remote',remote:{target,profile},signal:this.controller.signal});
     if(validation)await validation;if(validationError)throw validationError;await fresh(target);
     const {payload}=readFullReport(new TextDecoder('utf-8',{fatal:true}).decode(raw));
     if(payload?.deviceid!==`cyber-skill-remote-${initial.identity.state.collectorId}-${target.id}`||!payload.content?.hardware?.name||typeof payload.content.hardware.name!=='string'||!payload.content.versionclient)fail('invalid_report');
     clean=Buffer.from(stringify({...payload,cyber_skill_remote:{target_id:target.id,address:target.address,protocol:target.protocol,port:target.port,revision:expected.value.revision}}));
     if(clean.length>MAX_REPORT_BYTES)fail('file_size');
    }catch(e){
     if(validationError)throw validationError;if(this.controller.signal.aborted||!safeErrors.has(e.code))throw e;
     run={...run,index:index+1,failures:run.failures+1,errors:[...run.errors,{address:target.address,code:e.code}]};
     if(e.code==='remote_auth'){run={...run,blockedProfile:target.credential_ref,completedAt:this.clock()};this.progress={...run};if(!files.length)await this.save(run);break;}
     this.progress={...run};if(!files.length)await this.save(run);continue;
    }finally{clearInterval(timer);if(validation)await validation;raw?.fill(0);}
    if(size+clean.length>MAX_REPORT_BYTES){clean.fill(0);break;}
    files.push(clean);size+=clean.length;run={...run,index:index+1,successes:run.successes+1};this.progress={...run};
    if(files.length===50)break;
   }
   if(run.index===expected.targets.length)run.completedAt=this.clock();
   if(files.length)return await this.engine.prepareRemote(files,run,scheduled);
   await this.save(run);return this.engine.state();
  }finally{signal?.removeEventListener('abort',cancel);files.forEach(b=>b.fill(0));this.running=false;this.controller=null;this.progress=null;}
 }
 async save(run){await this.engine.store.exclusive(async()=>{const r=await this.engine.record();r.remoteRun=run;await this.engine.store.write(r);});}
}
