// Synthetic services bind to loopback only. No command is executed on the test host.
import {generateKeyPairSync} from 'node:crypto';
import ssh2 from 'ssh2';
import https from 'node:https';
export const fixturePassword='SYNTHETIC-ONLY-PASSWORD';
export async function sshFixture(){
 const {privateKey}=generateKeyPairSync('rsa',{modulusLength:3072,privateKeyEncoding:{type:'pkcs1',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
 const key=ssh2.utils.parseKey(privateKey),publicKey=key.type+' '+key.getPublicSSH().toString('base64'),connections=new Set(),audit={auth:0,commands:[]};
 const answer=command=>{
  const c=command.replace(/^LANG=C /,'');
  if(c==='id -u')return ['1000\n',0];if(c==='hostname')return ['DELL-SYNTHETIC\n',0];if(c==='hostname -f')return ['dell-synthetic.test.invalid\n',0];if(c==='hostname -d')return ['test.invalid\n',0];
  if(c==='uname -s')return ['Linux\n',0];if(c==='which dpkg-query >/dev/null')return ['',0];if(c==='lsb_release -i')return ['Distributor ID:\tDebian\n',0];if(c.startsWith('dpkg-query --show'))return ['firefox\tamd64\t140.0-fixture\t100\tweb\tinstall ok installed\n',0];return ['',1];
 };
 const server=new ssh2.Server({hostKeys:[privateKey]},client=>{connections.add(client);client.on('error',()=>{}).on('close',()=>connections.delete(client));client.on('authentication',context=>{audit.auth++;if(context.method==='password'&&context.username==='inventory-fixture'&&context.password===fixturePassword)context.accept();else context.reject(['password']);});client.on('ready',()=>client.on('session',accept=>{const session=accept();session.on('exec',(accept,_reject,info)=>{audit.commands.push(info.command);const channel=accept(),[out,status]=answer(info.command);channel.on('error',()=>{});channel.write(out);channel.exit(status);channel.end();});}));});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 return {port:server.address().port,publicKey,audit,close:()=>{connections.forEach(c=>c.end());server.close();}};
}
export async function winrmFixture(key,cert){
 const audit={requests:0,auth:0};let redirect=null;
 const namespaces='xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:n="http://schemas.xmlsoap.org/ws/2004/09/enumeration" xmlns:w="http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd" xmlns:p="http://schemas.microsoft.com/wbem/wsman/1/wsman.xsd" xmlns:wsmid="http://schemas.dmtf.org/wbem/wsman/identity/1/wsmanidentity.xsd"';
 const server=https.createServer({key,cert,minVersion:'TLSv1.2'},async(req,res)=>{
  audit.requests++;if(redirect){res.writeHead(302,{location:redirect});res.end();return;}
  let body='';for await(const b of req){body+=b;if(body.length>512000){res.writeHead(413);res.end();return;}}
  if(req.headers.authorization!=='Basic '+Buffer.from('inventory-fixture:'+fixturePassword).toString('base64')){res.writeHead(401,{'www-authenticate':'Basic realm="fixture"'});res.end();return;}audit.auth++;
  let header='',content='';if(body.includes('Identify'))content='<wsmid:IdentifyResponse xmlns:wsmid="http://schemas.dmtf.org/wbem/wsman/identity/1/wsmanidentity.xsd"><wsmid:ProtocolVersion>http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd</wsmid:ProtocolVersion><wsmid:ProductVendor>Microsoft Corporation</wsmid:ProductVendor><wsmid:ProductVersion>OS: 10.0.0 SP: 0.0 Stack: 3.0</wsmid:ProductVersion></wsmid:IdentifyResponse>';
  else{
   const get=name=>body.match(new RegExp('<\\w+:'+name+'[^>]*>([^<]+)</'))?.[1]??'';
   header='<a:Action>http://schemas.xmlsoap.org/ws/2004/09/enumeration/EnumerateResponse</a:Action><a:RelatesTo>'+get('MessageID')+'</a:RelatesTo><p:OperationID>'+get('OperationID')+'</p:OperationID>';
   let items='';if(body.toLowerCase().includes('win32_computersystem'))items='<x:Win32_ComputerSystem xmlns:x="http://schemas.microsoft.com/wbem/wsman/1/wmi/root/cimv2/Win32_ComputerSystem"><x:DNSHostName>DELL-WINDOWS-FIXTURE</x:DNSHostName><x:Name>DELL-WINDOWS-FIXTURE</x:Name><x:Manufacturer>Dell Inc.</x:Manufacturer><x:Model>OptiPlex Fixture</x:Model></x:Win32_ComputerSystem>';
   content='<n:EnumerateResponse><w:Items>'+items+'</w:Items><w:EndOfSequence/></n:EnumerateResponse>';
  }
  res.writeHead(200,{'content-type':'application/soap+xml;charset=UTF-8'});res.end('<s:Envelope '+namespaces+'><s:Header>'+header+'</s:Header><s:Body>'+content+'</s:Body></s:Envelope>');
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 return {port:server.address().port,audit,redirectTo:url=>{redirect=url;},close:()=>{server.closeAllConnections();server.close();}};
}
