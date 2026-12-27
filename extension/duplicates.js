import {canonical,normalize} from './store.js';
const hasApplication=j=>!!j.applied_at||['applied','interview','offer','rejected','withdrawn'].includes(j.status)||j.status_history?.some(h=>['applied','interview','offer','rejected','withdrawn'].includes(h.to));
// A display projection: no records, dates, letters or application events are merged/deleted.
export function duplicateIndex(jobs){
 const byId=new Map(jobs.map(j=>[String(j.id),j])),parent=new Map(jobs.map(j=>[String(j.id),String(j.id)]));
 const find=id=>{let p=id;while(parent.get(p)!==p)p=parent.get(p);while(parent.get(id)!==id){const next=parent.get(id);parent.set(id,p);id=next;}return p;};
 const join=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent.set(b,a);};
 const sources=new Map(),sourceKey=url=>{try{const u=new URL(url),key=canonical(url);if(/(^|\.)(linkedin\.com|hh\.ru)$/.test(u.hostname)&&!key.startsWith('linkedin:')&&!key.startsWith('hh:'))return null;if(/^\/(?:jobs?|careers?|vacancies|positions?|openings?|search)?\/?$/i.test(u.pathname)&&![...u.searchParams.keys()].some(k=>/job|req|position|gh_jid/i.test(k)))return null;return key;}catch{return null;}};
 for(const j of jobs)for(const url of [j.url,...(j.aliases||[])].filter(Boolean)){const key=sourceKey(url);if(!key)continue;if(sources.has(key))join(String(j.id),sources.get(key));else sources.set(key,String(j.id));}
 for(const j of jobs){const ref=j.assessment?.duplicate_of;if(ref===undefined||ref===null)continue;const other=byId.get(String(ref))||byId.get(sources.get(sourceKey(String(ref))));if(other)join(String(j.id),String(other.id));}
 const groups=new Map();for(const j of jobs){const key=find(String(j.id));if(!groups.has(key))groups.set(key,[]);groups.get(key).push(j);}
 const representative=new Map(),members=new Map(),hidden=new Set();
 for(const group of groups.values()){
  const sorted=[...group].sort((a,b)=>Number(hasApplication(b))-Number(hasApplication(a))||(hasApplication(a)?String(b.applied_at||b.updated||b.created).localeCompare(String(a.applied_at||a.updated||a.created)):0)||String(a.created).localeCompare(String(b.created))||String(a.id).localeCompare(String(b.id)));
  const original=sorted[0];members.set(original.id,group);
  for(const j of group){representative.set(j.id,original.id);if(j.id!==original.id)hidden.add(j.id);}
 }
 return {representative,members,hidden};
}
export function reviewPeers(jobs,targets,limit=24){
 const ids=new Set(targets.map(j=>j.id)),companies=new Set(targets.map(j=>normalize(j.company)).filter(Boolean));
 const titleWords=j=>new Set(normalize(j.title).split(' ').filter(w=>w.length>2)),targetWords=targets.map(titleWords);
 const score=j=>Math.max(...targetWords.map(words=>[...titleWords(j)].filter(w=>words.has(w)).length))*10+Number(hasApplication(j))*5;
 return jobs.filter(j=>!ids.has(j.id)&&companies.has(normalize(j.company))).sort((a,b)=>score(b)-score(a)||String(b.created).localeCompare(String(a.created))).slice(0,limit).map(j=>({id:j.id,url:j.url,title:j.title,company:j.company,location:j.location,status:j.status,applied_at:j.applied_at||null,excerpt:j.description?.slice(0,800)||''}));
}
