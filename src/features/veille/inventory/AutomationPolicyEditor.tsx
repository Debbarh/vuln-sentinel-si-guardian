import {useState,useId,useRef,useEffect} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useTranslation} from 'react-i18next';
import {Button} from '@/components/ui/button';
import {Checkbox} from '@/components/ui/checkbox';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {watchRpc} from '../api';
import {defaultAutomationPolicy,validateAutomationPolicy,type AutomationPolicyState} from './automation-policy';
import './automation-locales';
export function AutomationPolicyEditor({tenant,actor,collector}:{tenant:string;actor:string;collector:string}){
 const{t}=useTranslation('collectorAutomation'),[opened,setOpened]=useState(false);
 const query=useQuery({queryKey:['inventory-collector-automation',tenant,actor,collector],enabled:opened,gcTime:0,retry:false,queryFn:()=>watchRpc('watch_collector_automation_policy',{t:tenant,collector})as Promise<AutomationPolicyState>});
 return <section className="space-y-3 rounded-lg border p-3"><Button variant="outline" onClick={()=>setOpened(v=>!v)}>{t('title')}</Button>{opened&&(query.error?<p role="alert">{t('error')}</p>:query.data?<AutomationPolicyForm key={tenant+actor+collector} tenant={tenant} collector={collector} initial={query.data}/>:<p role="status">{t('loading')}</p>)}</section>;
}
function AutomationPolicyForm({tenant:tenantId,collector:collectorId,initial}:{tenant:string;collector:string;initial:AutomationPolicyState}){
  const{t}=useTranslation('collectorAutomation'),id=useId();
  const[record,setRecord]=useState(initial),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),generation=useRef(0);useEffect(()=>()=>{generation.current++;},[]);
  const c=record.config??defaultAutomationPolicy();
  return <form key={record.revision} className="space-y-3" onChange={event=>{if(event.target instanceof HTMLInputElement&&event.target.name){setConsent(false);setNotice('');}}} onSubmit={async event=>{
   event.preventDefault();if(!consent||busy)return;const data=new FormData(event.currentTarget),stamp=generation.current;
   const config={...c,enabled:data.get('enabled')==='on',glpi:data.get('glpi')==='on',network:data.get('network')==='on',transmit:data.get('transmit')==='on',interval_minutes:Number(data.get('interval')),timezone:String(data.get('timezone')),start_minute:Number(data.get('start')),end_minute:Number(data.get('end'))};
   if(data.get('remote')==='on')Object.assign(config,{remote:true});else delete config.remote;
   try{validateAutomationPolicy(config);}catch{setNotice(t('error'));return;}setBusy(true);
   try{const next=await watchRpc('watch_collector_automation_policy_save',{t:tenantId,collector:collectorId,expected_revision:record.revision,config})as AutomationPolicyState;if(stamp===generation.current){setRecord(next);setConsent(false);setNotice(t('saved'));}}
   catch{if(stamp===generation.current)setNotice(t('error'));}finally{if(stamp===generation.current)setBusy(false);}
  }}><p className="text-sm text-muted-foreground">{t('help')}</p><fieldset disabled={busy} className="space-y-3">
   <label className="flex items-center gap-2"><Checkbox name="enabled" defaultChecked={c.enabled}/>{t('enabled')}</label>
   <label className="flex items-center gap-2"><Checkbox name="glpi" defaultChecked={c.glpi}/>{t('glpi')}</label>
   <label className="flex items-center gap-2"><Checkbox name="network" defaultChecked={c.network}/>{t('network')}</label>
   <label className="flex items-center gap-2"><Checkbox name="remote" defaultChecked={c.remote??false}/>{t('remote')}</label>
   <label className="flex items-center gap-2"><Checkbox name="transmit" defaultChecked={c.transmit}/>{t('transmit')}</label>
   <div className="grid gap-3 sm:grid-cols-2">{([{key:'interval',value:c.interval_minutes,min:60,max:10080},{key:'start',value:c.start_minute,min:0,max:1439},{key:'end',value:c.end_minute,min:1,max:1440}]as const).map(f=><div key={f.key} className="space-y-1"><Label htmlFor={id+f.key}>{t(f.key)}</Label><Input id={id+f.key} name={f.key} type="number" required min={f.min} max={f.max} defaultValue={f.value}/></div>)}<div className="space-y-1"><Label htmlFor={id+'tz'}>{t('timezone')}</Label><Input id={id+'tz'} name="timezone" required defaultValue={c.timezone}/></div></div>
   <div className="flex gap-2"><Checkbox id={id+'consent'} checked={consent} onCheckedChange={v=>setConsent(v===true)}/><Label htmlFor={id+'consent'} className="leading-relaxed">{t('confirm')}</Label></div><Button disabled={!consent||busy}>{t('save')}</Button>
  </fieldset>{notice&&<p role="status">{notice}</p>}</form>;
 }
