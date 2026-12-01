import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {remoteLanguage,remoteLocales} from './remote-locales';
const labels={fr:['Nom du poste','Fabricant','Modèle','Système','Logiciels déclarés','Rechercher un logiciel','Afficher la suite','Information non rapportée'],en:['Computer name','Manufacturer','Model','Operating system','Reported software','Search software','Show more','Not reported'],ar:['اسم الحاسوب','الشركة المصنعة','الطراز','نظام التشغيل','البرامج المبلغ عنها','البحث عن برنامج','عرض المزيد','لم يتم الإبلاغ عنها'],ary:['سميّة الحاسوب','الشركة المصنعة','الموديل','النظام','البرامج اللي تبلّغات','قلب على برنامج','بيّن المزيد','المعلومة ما تبلّغاتش']};
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const text=(v:unknown)=>typeof v==='string'?v:'';
export function ComputerReportSummary({value,language}:{value:unknown;language:string}){
 const [search,setSearch]=useState(''),[limit,setLimit]=useState(20),lang=remoteLanguage(language),l=labels[lang],r=object(value),c=object(r.content),h=object(c.hardware),bios=object(c.bios),os=object(c.operatingsystem);
 if(!text(r.deviceid)||!text(c.versionclient))return null;
 const software=Array.isArray(c.softwares)?c.softwares.map(object):[],filtered=software.filter(s=>(text(s.name)+' '+text(s.version)+' '+text(s.publisher)).toLocaleLowerCase().includes(search.toLocaleLowerCase()));
 const fields=[[l[0],text(h.name)],[l[1],text(bios.smanufacturer)||text(bios.bmanufacturer)],[l[2],text(bios.smodel)],[l[3],[text(os.full_name)||text(os.name),text(os.version)].filter(Boolean).join(' ')]];
 return <section className="min-w-0 space-y-4 rounded-lg border bg-muted/20 p-4"><h4 className="font-semibold">{remoteLocales[lang].report}</h4><dl className="grid gap-4 text-sm sm:grid-cols-2">{fields.map(([label,v])=><div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words"><bdi>{v||l[7]}</bdi></dd></div>)}</dl><div className="space-y-3"><p className="text-sm font-medium">{l[4]} : {software.length||l[7]}</p>{software.length>0&&<><Input aria-label={l[5]} placeholder={l[5]} value={search} onChange={e=>{setSearch(e.target.value);setLimit(20);}}/><ul className="divide-y text-sm">{filtered.slice(0,limit).map((s,i)=><li key={i} className="flex flex-wrap justify-between gap-2 py-2"><bdi>{text(s.name)||l[7]}</bdi><span className="break-all text-muted-foreground"><bdi>{[text(s.version),text(s.publisher)].filter(Boolean).join(' · ')||l[7]}</bdi></span></li>)}</ul>{filtered.length>limit&&<Button variant="outline" size="sm" onClick={()=>setLimit(v=>v+20)}>{l[6]}</Button>}</>}</div></section>;
}
