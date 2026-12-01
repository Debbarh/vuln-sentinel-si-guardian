import net from 'node:net';
import {randomBytes,timingSafeEqual,createPublicKey} from 'node:crypto';
import ssh2 from 'ssh2';
import {fail,MAX_REPORT_BYTES} from '../shared/client.mjs';

/** Private one-use RPC sockets for the packaged GLPI adapter. No credentials in argv,
 * environment, files, log output, or the loopback protocol. No agent/key/config fallback. */
export async function openRemoteSshBridge(target,profile,signal){
 if(signal?.aborted)fail('collection_cancelled');
 try{const key=ssh2.utils.parseKey(profile.host_key);if(key instanceof Error)throw key;const info=createPublicKey(key.getPublicPEM());if(!((info.asymmetricKeyType==='rsa'&&info.asymmetricKeyDetails?.modulusLength>=2048)||info.asymmetricKeyType==='ed25519'||(info.asymmetricKeyType==='ec'&&['prime256v1','secp384r1','secp521r1'].includes(info.asymmetricKeyDetails?.namedCurve))))throw Error('weak host key');}catch{fail('remote_host_key');}
 const client=new ssh2.Client(),expected=Buffer.from(profile.host_key.split(' ')[1],'base64');let trusted=false,checked=false;
 const abort=()=>client.destroy();signal?.addEventListener('abort',abort,{once:true});
 try{await new Promise((resolve,reject)=>{
  client.once('ready',resolve);client.once('error',error=>reject(Error(checked&&!trusted?'remote_host_key':error.level==='client-authentication'?'remote_auth':'remote_unavailable')));client.once('close',()=>reject(Error('remote_unavailable')));
  client.connect({host:target.address,port:target.port,username:profile.username,password:profile.password,readyTimeout:10000,
   tryKeyboard:false,authHandler:['password'],algorithms:{serverHostKey:['ssh-ed25519','ecdsa-sha2-nistp256','ecdsa-sha2-nistp384','ecdsa-sha2-nistp521','rsa-sha2-512','rsa-sha2-256'],hmac:['hmac-sha2-256-etm@openssh.com','hmac-sha2-512-etm@openssh.com','hmac-sha2-256','hmac-sha2-512']},hostVerifier:key=>{checked=true;trusted=Buffer.isBuffer(key)&&key.length===expected.length&&timingSafeEqual(key,expected);return trusted;}});
 });}catch(error){signal?.removeEventListener('abort',abort);client.destroy();fail(signal?.aborted?'collection_cancelled':['remote_host_key','remote_auth'].includes(error.message)?error.message:'remote_unavailable');}
 if(!trusted){client.destroy();fail('remote_host_key');}
 const token=randomBytes(32).toString('hex'),sockets=new Set();let closed=false,busy=false,total=0,count=0,alive=true;client.on('close',()=>{alive=false;});
 const frame=(socket,data)=>{const body=Buffer.from(JSON.stringify(data)),header=Buffer.alloc(4);header.writeUInt32BE(body.length);socket.end(Buffer.concat([header,body]));};
 const server=net.createServer(socket=>{
  sockets.add(socket);socket.on('error',()=>{});socket.on('close',()=>sockets.delete(socket));socket.setTimeout(15000,()=>socket.destroy());
  let buffer=Buffer.alloc(0),started=false,bytes=0;
  socket.on('data',chunk=>{
   if(started){socket.destroy();return;}bytes+=chunk.length;if(bytes>16388){socket.destroy();return;}buffer=Buffer.concat([buffer,chunk]);if(buffer.length<4)return;
   const size=buffer.readUInt32BE(0);if(size>16384||size<2){socket.destroy();return;}if(buffer.length<size+4)return;
   let request;try{request=JSON.parse(buffer.subarray(4).toString('utf8'));}catch{socket.destroy();return;}started=true;buffer.fill(0);
   if(bytes!==size+4||!request||Object.keys(request).sort().join(',')!=='command,token'||typeof request.token!=='string'||!/^[a-f0-9]{64}$/.test(request.token)||!timingSafeEqual(Buffer.from(request.token),Buffer.from(token))||typeof request.command!=='string'||Buffer.byteLength(request.command)>8192||request.command.includes('\0')||busy||closed||++count>2000){socket.destroy();return;}
   busy=true;
   client.exec('LANG=C '+request.command,{pty:false},(error,channel)=>{
    if(error){busy=false;frame(socket,{status:1,stdout:''});return;}
    const chunks=[];let output=0,stderr=0,overflow=false;
    const timeout=setTimeout(()=>channel.destroy(),12000);
    channel.on('data',part=>{output+=part.length;total+=part.length;if(output>MAX_REPORT_BYTES||total>MAX_REPORT_BYTES*4){overflow=true;channel.destroy();}else chunks.push(part);});
    channel.stderr.on('data',part=>{stderr+=part.length;if(stderr>1024*1024){overflow=true;channel.destroy();}});
    channel.on('error',()=>{});
    channel.once('close',status=>{clearTimeout(timeout);busy=false;const data=Buffer.concat(chunks);frame(socket,{status:overflow?1:status??1,stdout:overflow?'':data.toString('base64')});data.fill(0);chunks.forEach(c=>c.fill(0));});
   });
  });
 });
 const close=()=>{if(closed)return;closed=true;signal?.removeEventListener('abort',abort);signal?.removeEventListener('abort',close);sockets.forEach(s=>s.destroy());server.close();client.destroy();expected.fill(0);};
 try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});signal?.addEventListener('abort',close,{once:true});if(signal?.aborted){close();fail('collection_cancelled');}return {parameters:{port:server.address().port,token},healthy:()=>alive&&!closed,close};}
 catch{close();fail('remote_unavailable');}
}
