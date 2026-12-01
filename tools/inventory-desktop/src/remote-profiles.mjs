import {remoteProfileName} from '../shared/remote-policy.ts';
import {fail} from '../shared/client.mjs';
export function validateRemoteProfile(value){
 if(!value||Object.keys(value).sort().join(',')!=='ca_pem,host_key,name,password,protocol,username'||!remoteProfileName(value.name)||!['winrm','ssh'].includes(value.protocol)||typeof value.username!=='string'||!value.username.trim()||Buffer.byteLength(value.username)>256||/[\x00-\x1f\x7f]/.test(value.username)||typeof value.password!=='string'||Buffer.byteLength(value.password)<8||Buffer.byteLength(value.password)>1024||/[\x00\r\n]/.test(value.password)||typeof value.ca_pem!=='string'||typeof value.host_key!=='string')fail('credentials_invalid');
 if(value.protocol==='winrm'){
  if(value.host_key!==''||Buffer.byteLength(value.ca_pem)>8192||!/^(?:\s*-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----\s*)+$/.test(value.ca_pem))fail('remote_trust_required');
 }else if(value.ca_pem!==''||! /^(?:ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(?:256|384|521)) [A-Za-z0-9+/]{24,2048}={0,2}$/.test(value.host_key))fail('remote_trust_required');
 return value;
}
export const remoteProfileSummary=p=>({name:p.name,protocol:p.protocol,username:p.username});
