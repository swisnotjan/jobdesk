// Pure data rules shared by the extension and its regression tests.
export const freshState=()=>({version:3,jobs:[],tasks:[],profile:'',roles:'',exclude:'',letter_style:'',legacyImported:false,lastScan:null});
export const normalize=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}+#]+/gu,' ').trim();
export function matchesRole(title,roles,exclude=''){
  const text=normalize(title),words=text.split(' ');
  const groups=value=>String(value||'').split(/[,;\n]+/).map(normalize).filter(Boolean);
  const matches=phrase=>phrase.split(' ').every(word=>words.some(w=>w===word||word.length>=4&&w.startsWith(word)));
  return !!text&&(roles==='*'||groups(roles).some(matches))&&!groups(exclude).some(matches);
}
export function canonical(value){
  const u=new URL(value);if(!/^https?:$/.test(u.protocol)||u.username||u.password)throw Error('Нужна обычная ссылка http(s).');
  const host=u.hostname.replace(/^www\./,'');let id;
  if(host==='linkedin.com'&&(id=u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/)?.[1]||u.searchParams.get('currentJobId')))return 'linkedin:'+id;
  if(/(^|\.)hh\.ru$/.test(host)&&(id=u.pathname.match(/\/vacancy\/(\d+)/)?.[1]))return 'hh:'+id;
  u.hostname=host;u.hash='';u.pathname=u.pathname.replace(/\/$/,'');
  for(const k of [...u.searchParams.keys()])if(/^utm_/i.test(k)||['trk','trackingId','refId','gh_src','source'].includes(k))u.searchParams.delete(k);
  u.searchParams.sort();return u.href;
}
export const workflowStatus=value=>({later:'selected',seen:'skipped'}[value]||value||'new');
export function migrateJob(job){
 job.status=workflowStatus(job.status);
 if(job.status==='selected'){job.saved=true;job.status='new';}
 if(job.status==='skipped'){
  const transition=[...(job.status_history||[])].reverse().find(h=>h.to==='skipped'&&['new','applied','interview','rejected','withdrawn','offer'].includes(h.from));
  job.archived_at=job.archived_at||transition?.at||job.updated||job.created||new Date().toISOString();
  job.status=transition?.from||(job.applied_at?'applied':'new');
 }
 return job;
}
export function rememberDescription(job,text,sourceUrl,at=new Date().toISOString()){
  if(!text)return;const raw=String(text),description=raw.slice(0,200000);
  const versions=job.snapshots||[];
  if(job.description&&!versions.length)versions.push({captured_at:job.description_captured_at||job.updated||job.created||at,url:job.url,title:job.title,company:job.company,location:job.location,text:job.description});
  if(!versions.length||versions[versions.length-1].text!==description)versions.push({captured_at:at,url:sourceUrl||job.url,title:job.title,company:job.company,location:job.location,text:description});
  job.snapshots=versions.length>2?[versions[0],versions[versions.length-1]]:versions;
  job.description=description;job.description_truncated=raw.length>200000||(raw.length===200000&&job.description_truncated===true);job.description_captured_at=at;
}
// Conservative cleanup: remove browser/UI duplication, never infer a different role.
export function cleanJobTitle(value){
 let title=String(value||'').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&nbsp;/gi,' ').replace(/[\u200B\uFEFF]/g,'').replace(/\s+/g,' ').trim().replace(/^Selected,?\s+/i,'').replace(/\s*\(Verified job\)/ig,'').replace(/\s+with verification\s*$/i,'').trim();
 const words=title.split(' ');if(words.length%2===0){const half=words.length/2;if(words.slice(0,half).join(' ').toLocaleLowerCase()===words.slice(half).join(' ').toLocaleLowerCase())title=words.slice(0,half).join(' ');}
 return title.slice(0,500);
}
export function mergeJob(state,item,imported=false){
  item={...item,title:cleanJobTitle(item.title)};
  const aliases=(item.aliases||[]).filter(a=>{try{canonical(a);return true;}catch{return false;}});
  const key=item.url?canonical(item.url):(/^manual:[a-f0-9-]+$/.test(item.id||'')?item.id:null);if(!key)throw Error('A job needs a link or a manual identifier.');const existing=state.jobs.find(j=>j.id===key||j.aliases?.some(a=>canonical(a)===key));
  if(existing){
    for(const k of ['title','company','location','country','location_resolution','listed_location','origin_name','origin_url'])if(!(existing.description?.length>=100&&!item.description&&!['LinkedIn job card','hh vacancy card','JobPosting'].includes(item.method)&&['title','company'].includes(k))&&item[k]&&!(k==='title'&&/^(full.time|part.time|apply|verified job)$/i.test(item[k])))existing[k]=String(item[k]).slice(0,2000);
    if(item.description&&(item.description.length>=(existing.description||'').length||!imported&&item.description.length>=100))rememberDescription(existing,item.description,item.url);
    if(imported&&['applied','interview','rejected','withdrawn','offer'].includes(item.status)&&!['applied','interview','rejected','withdrawn','offer'].includes(existing.status)){existing.status=item.status;existing.applied_at=item.applied_at||new Date().toISOString();}
    if(imported){
      // Preserve imported history/context when this URL already exists locally.
      if(item.notes&&item.notes!==existing.notes){const before=String(existing.notes||'');existing.notes=before&& !String(item.notes).includes(before)?before+'\n\n'+item.notes:String(item.notes);}
      if(Array.isArray(item.status_history)){const events=[...(existing.status_history||[]),...item.status_history];existing.status_history=[...new Map(events.map(event=>[JSON.stringify(event),event])).values()];}
    }
    existing.aliases=[...new Set([...(existing.aliases||[]),...(item.url?[item.url]:[]),...aliases])];
    if(imported&&(item.saved||['selected','later'].includes(item.status)))existing.saved=true;
    existing.last_seen_at=new Date().toISOString();for(const k of ['published_at','expires_at'])if(item[k])existing[k]=item[k];if(item.facts)existing.facts={...(existing.facts||{}),...item.facts};
    existing.updated=new Date().toISOString();return {job:existing,added:false};
  }
  const job={...item,id:key,url:item.url,title:String(item.title||'').slice(0,500),company:item.company||'',location:item.location||'',description:String(item.description||'').slice(0,200000),status:['new','selected','seen','skipped','later','applied','interview','rejected','withdrawn','offer'].includes(item.status)?item.status:(imported?'seen':'new'),created:item.created||new Date().toISOString(),updated:item.updated||new Date().toISOString(),aliases:[...new Set([...(item.url?[item.url]:[]),...aliases])]};
  if(typeof job.assessment==='string'){try{job.assessment=JSON.parse(job.assessment);}catch{job.assessment=null;}}
  migrateJob(job);job.last_seen_at=job.last_seen_at||new Date().toISOString();if(job.description)rememberDescription(job,job.description,job.url,job.description_captured_at||job.created);
  state.jobs.push(job);return {job,added:true};
}
export function importSnapshot(state,snapshot){
  const restoreProfileRevision=!state.profile;
  if(snapshot.format&&snapshot.format!=='jobdesk.journal')throw Error('Unsupported journal format.');if(snapshot.schema_version&&snapshot.schema_version>1)throw Error('This journal needs a newer Jobdesk version.');
  const rows=Array.isArray(snapshot)?snapshot:snapshot.jobs;if(!Array.isArray(rows))throw Error('В файле нет списка вакансий.');
  if(state.autoProcess===undefined&&typeof snapshot.autoProcess==='boolean')state.autoProcess=snapshot.autoProcess;
  let imported=0,invalid=0;const mapping=new Map();
  for(const row of rows){try{const {job}=mergeJob(state,row,true);mapping.set(row.id,job);imported++;}catch{invalid++;}}
  for(const alias of snapshot.aliases||[]){const job=mapping.get(alias.job_id);if(job){try{canonical(alias.url);job.aliases=[...new Set([...job.aliases,alias.url])];}catch{}}}
  for(const d of snapshot.drafts||[]){const job=mapping.get(d.job_id);if(job&&!job.letter)job.letter=d.body;}
  if(state.profile_context===undefined&&typeof snapshot.profile_context==='string')state.profile_context=snapshot.profile_context;
  if(!state.profile_files?.length&&Array.isArray(snapshot.profile_files))state.profile_files=snapshot.profile_files.filter(f=>typeof f.name==='string'&&typeof f.text==='string').map(f=>({name:f.name,text:f.text}));
  for(const key of ['profile','roles','exclude','letter_style'])if(!state[key]&&snapshot[key])state[key]=String(snapshot[key]);
  if(restoreProfileRevision&&state.profile===snapshot.profile&&Number.isInteger(snapshot.profile_revision))state.profile_revision=snapshot.profile_revision;
  for(const job of mapping.values())if(job.assessment?.duplicate_of){const duplicate=mapping.get(job.assessment.duplicate_of)||state.jobs.find(j=>j.id===job.assessment.duplicate_of);job.assessment.duplicate_of=duplicate?.id||null;}
  return {imported,invalid};
}
export function csvRows(text){
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(cell);cell='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(Boolean))rows.push(row);row=[];cell='';}else cell+=c;}
  row.push(cell);if(row.some(Boolean))rows.push(row);if(quoted)throw Error('Незакрытая кавычка в CSV.');
  const headers=(rows.shift()||[]).map(x=>x.replace(/^\uFEFF/,'').trim().toLowerCase());
  const names={url:['url','ссылка','link','job url'],title:['title','вакансия','должность','role','position'],company:['company','компания'],location:['location','локация'],status:['status','статус'],applied_at:['applied_at','date applied','дата','date']};
  return rows.map(values=>{const j={};for(const [key,aliases]of Object.entries(names)){const i=headers.findIndex(h=>aliases.includes(h));if(i>=0)j[key]=values[i]||'';}j.status=({applied:'applied','откликнулся':'applied','отправлен':'applied','отклик отправлен':'applied',interview:'interview',interviewing:'interview','интервью':'interview',rejected:'rejected',declined:'rejected',withdrawn:'withdrawn','отказ':'rejected',offer:'offer','оффер':'offer'})[j.status?.toLowerCase()]||'seen';return j;});
}
export function exportCsv(jobs){const cols=['company','title','url','location','status','applied_at'];const quote=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';return '\uFEFF'+[cols,...jobs.map(j=>cols.map(k=>j[k]))].map(row=>row.map(quote).join(',')).join('\r\n');}
