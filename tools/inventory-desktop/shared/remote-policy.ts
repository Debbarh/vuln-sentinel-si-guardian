const formatDate=(value:number|Date,options:Intl.DateTimeFormatOptions,locale:string)=>new Intl.DateTimeFormat(locale,options).format(value);
import {parseAddress, parseRange} from './network-policy.ts';
export type RemoteTarget={id:string;address:string;protocol:'winrm'|'ssh';port:number;tls_name:string;credential_ref:string};
export type RemotePolicy={enabled:boolean;targets:RemoteTarget[];timezone:string;start_minute:number;end_minute:number;interval_minutes:number};
export type RemotePolicyState={revision:number;config:RemotePolicy|null;updated_at:string|null};
export const defaultRemotePolicy=():RemotePolicy=>({enabled:false,targets:[],timezone:'Africa/Casablanca',start_minute:0,end_minute:1440,interval_minutes:1440});
export const remoteProfileName=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z][a-zA-Z0-9_.-]{0,63}$/.test(v);
export function validateRemoteTarget(target:unknown):RemoteTarget{
 const t=target as RemoteTarget;
 if(!t||Object.keys(t).sort().join(',')!=='address,credential_ref,id,port,protocol,tls_name'||typeof t.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(t.id)||!['winrm','ssh'].includes(t.protocol)||!Number.isInteger(t.port)||t.port<1||t.port>65535||!remoteProfileName(t.credential_ref)||typeof t.address!=='string'||typeof t.tls_name!=='string')throw Error('collector.remote_invalid');
 const a=parseAddress(t.address);parseRange(t.address+'/'+a.bits);
 const inside=['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','fc00::/7'].map(parseRange).some(r=>r.bits===a.bits&&a.value>=r.value&&a.value<=r.last);
 if(!inside||t.tls_name.length>253||(t.tls_name!==''&&!/^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/.test(t.tls_name))||(t.protocol==='ssh'&&t.tls_name!==''))throw Error('collector.remote_invalid');
 return t;
}
export function validateRemotePolicy(policy:unknown):RemotePolicy{
 const p=policy as RemotePolicy;
 if(!p||Object.keys(p).sort().join(',')!=='enabled,end_minute,interval_minutes,start_minute,targets,timezone'||typeof p.enabled!=='boolean'||!Array.isArray(p.targets)||p.targets.length>256||(p.enabled&&!p.targets.length)||!Number.isInteger(p.interval_minutes)||p.interval_minutes<60||p.interval_minutes>10080||!Number.isInteger(p.start_minute)||!Number.isInteger(p.end_minute)||p.start_minute<0||p.end_minute>1440||p.start_minute>=p.end_minute||typeof p.timezone!=='string')throw Error('collector.remote_invalid');
 formatDate(0,{timeZone:p.timezone},'en');p.targets.forEach(validateRemoteTarget);
 if(new Set(p.targets.map(t=>t.id)).size!==p.targets.length||new Set(p.targets.map(t=>t.address+':'+t.port)).size!==p.targets.length)throw Error('collector.remote_invalid');return p;
}
export function remoteWindow(p:RemotePolicy,now:Date):boolean{
 const parts=formatDate(now,{timeZone:p.timezone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'},'en-GB').split(':');const minute=Number(parts[0])*60+Number(parts[1]);return minute>=p.start_minute&&minute<p.end_minute;
}
