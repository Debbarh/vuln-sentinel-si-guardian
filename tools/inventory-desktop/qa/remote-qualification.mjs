// Actual pinned GLPI adapter + synthetic loopback SSH/WinRM. No customer or host inventory.
import net from 'node:net';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {LocalGlpi,collectionEnvironment,runBounded} from '../src/glpi-local.mjs';
import {openRemoteSshBridge} from '../src/remote-ssh.mjs';
import {sshFixture,winrmFixture,fixturePassword} from './remote-fixtures.mjs';
async function main(){
if(process.env.GITHUB_ACTIONS!=='true'&&!process.argv.includes('--local-fixtures'))throw Error('Explicit disposable fixture qualification required');
const repo=process.cwd(),directory=fs.mkdtempSync(path.join(os.tmpdir(),'cs-remote-qa-')),id='11111111-1111-4111-8111-111111111111',tid='22222222-2222-4222-8222-222222222222';let ssh,winrm;
try{
 const glpi=new LocalGlpi(path.join(directory,'glpi'),path.join(repo,'tools/inventory-desktop/src/glpi-runner.pl'));
 const version=await glpi.collect(id,{mode:'version'});version.fill(0);
 const work=path.join(directory,'runtime');fs.mkdirSync(work,{mode:0o700});fs.mkdirSync(path.join(work,'var'));const extract=path.join(work,'extracted'),env=collectionEnvironment('',work);let root,command,args;
 if(process.platform==='darwin'){
  await runBounded('/usr/sbin/pkgutil',['--expand-full',path.join(directory,'glpi/packages/GLPI-Agent-1.21_arm64.pkg'),extract],{cwd:work,env,capture:false});root=path.join(extract,'GLPI-Agent-1.21_arm64.pkg/Payload/Applications/GLPI-Agent');command=path.join(root,'bin/perl');args=['lib','lib/darwin-thread-multi-2level','lib/perl5/site_perl/5.44.0','agent'].map(p=>'-I'+path.join(root,p));
 }else if(process.platform==='win32'){
  const system=env.SystemRoot||'C:\\Windows';await runBounded(path.join(system,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoLogo','-NoProfile','-NonInteractive','-Command','Expand-Archive -LiteralPath $env:CS_GLPI_ARCHIVE -DestinationPath $env:CS_GLPI_EXTRACT -Force'],{cwd:work,env:{...env,CS_GLPI_ARCHIVE:path.join(directory,'glpi/packages/GLPI-Agent-1.21-x64.zip'),CS_GLPI_EXTRACT:extract},capture:false});root=extract;command=path.join(root,'perl/bin/glpi-agent.exe');args=['-I'+path.join(root,'perl/lib'),'-I'+path.join(root,'perl/agent')];
 }else{
  const image=path.join(work,'glpi.AppImage');fs.copyFileSync(path.join(directory,'glpi/packages/glpi-agent-1.21-x86_64.AppImage'),image);fs.chmodSync(image,0o700);await runBounded(image,['--appimage-extract'],{cwd:work,env,capture:false});root=path.join(work,'squashfs-root');command=path.join(root,'AppRun');args=['--perl'];
 }
 const runtime=collectionEnvironment(root,work);runtime.HOME=work;
 if(process.platform==='linux'){runtime.APPDIR=root;runtime.PERL5LIB=['usr/share/glpi-agent/lib','usr/lib/x86_64-linux-gnu/perl5/5.26','usr/share/perl5','usr/lib/x86_64-linux-gnu/perl/5.26','usr/share/perl/5.26','usr/lib/x86_64-linux-gnu/perl-base'].map(p=>path.join(root,p)).join(':');}
 runtime.CS_GLPI_LIB=process.platform==='win32'?path.join(root,'perl/agent'):process.platform==='linux'?path.join(root,'usr/share/glpi-agent/lib'):path.join(root,'agent');runtime.CS_GLPI_DATA=process.platform==='linux'?path.join(root,'usr/share/glpi-agent'):path.join(root,'share');
 fs.writeFileSync(path.join(work,'setup.pm'),"package setup;use Exporter 'import';our @EXPORT=('%setup');our %setup=(datadir=>$ENV{CS_GLPI_DATA},libdir=>$ENV{CS_GLPI_LIB},vardir=>$ENV{CS_GLPI_WORK}.'/var');1;\n");
 const invoke=async(target,profile,bridge)=>{const input=Buffer.from(JSON.stringify({target,profile,bridge}));try{return await runBounded(command,[...args,'-I'+work,path.join(repo,'tools/inventory-desktop/src/glpi-remote-runner.pl'),id,'remote'],{cwd:work,env:runtime,input,timeout:120000,stderrCodes:['remote_unavailable','remote_tls','remote_auth','remote_trust_or_auth']});}finally{input.fill(0);}};
 ssh=await sshFixture();const target={id:tid,address:'127.0.0.1',protocol:'ssh',port:ssh.port,tls_name:'',credential_ref:'fixture'},profile={protocol:'ssh',name:'fixture',username:'inventory-fixture',password:fixturePassword,host_key:ssh.publicKey,ca_pem:''};
 await assert.rejects(openRemoteSshBridge(target,{...profile,host_key:profile.host_key.slice(0,-20)+'A'.repeat(20)}),/remote_host_key/);assert.equal(ssh.audit.auth,0);
 await assert.rejects(openRemoteSshBridge(target,{...profile,password:'INCORRECT-FIXTURE-PASSWORD'}),/remote_auth/);
 const bridge=await openRemoteSshBridge(target,profile);let report;
 const beforeUnauthorized=ssh.audit.commands.length;await new Promise((resolve,reject)=>{const socket=net.connect(bridge.parameters.port,'127.0.0.1',()=>{const body=Buffer.from(JSON.stringify({token:'é'.repeat(64),command:'hostname'})),header=Buffer.alloc(4);header.writeUInt32BE(body.length);socket.write(Buffer.concat([header,body]));});socket.on('error',reject);socket.on('close',resolve);socket.setTimeout(3000,()=>{socket.destroy();reject(Error('Unauthorised bridge client was not closed'));});});assert.equal(ssh.audit.commands.length,beforeUnauthorized);

 try{const bytes=await invoke(target,{protocol:'ssh',username:profile.username,password:''},bridge.parameters);report=JSON.parse(bytes);bytes.fill(0);assert.equal(bridge.healthy(),true);}finally{bridge.close();}
 assert.equal(report.content.hardware.name,'DELL-SYNTHETIC');assert.ok(report.content.softwares.some(s=>s.name==='firefox'&&s.version==='140.0-fixture'));assert.equal(report.deviceid,`cyber-skill-remote-${id}-${tid}`);
 const cert=path.join(work,'fixture-cert.pem'),key=path.join(work,'fixture-key.pem');await runBounded('openssl',['req','-x509','-newkey','rsa:3072','-sha256','-nodes','-keyout',key,'-out',cert,'-days','2','-subj','/CN=fixture.test.invalid','-addext','subjectAltName=DNS:fixture.test.invalid'],{cwd:work,env:{...runtime,PATH:process.env.PATH},capture:false});
 winrm=await winrmFixture(fs.readFileSync(key),fs.readFileSync(cert));const wt={...target,protocol:'winrm',port:winrm.port,tls_name:'wrong.test.invalid'},wp={protocol:'winrm',username:profile.username,password:fixturePassword,ca_pem:fs.readFileSync(cert,'utf8')};
 await assert.rejects(invoke(wt,wp),/remote_tls/);assert.equal(winrm.audit.requests,0);assert.equal(winrm.audit.auth,0);
 const windows=await invoke({...wt,tls_name:'fixture.test.invalid'},wp);report=JSON.parse(windows);windows.fill(0);assert.equal(report.content.hardware.name,'DELL-WINDOWS-FIXTURE');assert.equal(report.content.bios.smanufacturer,'Dell Inc.');assert.equal(report.content.bios.smodel,'OptiPlex Fixture');
 const before=winrm.audit.requests;winrm.redirectTo('http://127.0.0.1:1/forbidden');await assert.rejects(invoke({...wt,tls_name:'fixture.test.invalid'},wp),/remote_unavailable/);assert.equal(winrm.audit.requests,before+1);
 const sources=['src/glpi-local.mjs','src/glpi-remote-runner.pl','src/remote-ssh.mjs','src/remote-discovery.mjs','src/remote-mandate.mjs'];
 const proof={passed:true,platform:process.platform,arch:process.arch,sshSoftwareDetected:true,winrmMachineIdentified:true,loopbackRejectsUnauthenticatedClients:true,hostKeyVerifiedBeforeAuth:true,tlsNameVerifiedBeforeAuth:true,redirectBlocked:true,customerRequests:0,targetsLoopbackOnly:true,sourceHashes:Object.fromEntries(sources.map(p=>[p,createHash('sha256').update(fs.readFileSync(path.join(repo,'tools/inventory-desktop',p))).digest('hex')]))};
 fs.mkdirSync('.codex/artifacts/cyber-skill/desktop-client',{recursive:true});fs.writeFileSync('.codex/artifacts/cyber-skill/desktop-client/remote-qa.json',JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(proof));
}finally{ssh?.close();winrm?.close();fs.rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}

}
main().catch(()=>{console.error("Remote fixture qualification failed; no customer endpoint was contacted.");process.exitCode=1;});
