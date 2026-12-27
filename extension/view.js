import {jobPresentation} from './presentation.js';
import {duplicateIndex} from './duplicates.js';
export const applicationStates=['applied','interview','rejected','withdrawn','offer'];
export function visibleJobs(jobs,{query='',status=[],scope='all',savedOnly=false,period='all',sort='newest',match=[],searchEverywhere=true}={},now=new Date()){
 const duplicates=duplicateIndex(jobs);
 const start=new Date(now);if(period==='today')start.setHours(0,0,0,0);else if(period==='week')start.setTime(start.getTime()-7*86400000);else if(period==='month')start.setTime(start.getTime()-30*86400000);
 const cutoff=period==='all'?-Infinity:start.getTime(),q=query.trim().toLocaleLowerCase();
 const chosen=value=>Array.isArray(value)?value:value==='all'?[]:[value],stages=chosen(status),matches=chosen(match);
 const rank=j=>({strong:3,possible:2,low:1}[jobPresentation(j).match]||0)*1000+(Number(j.assessment?.match_score)||0);
 return jobs.filter(j=>{
  if(duplicates.hidden.has(j.id))return false;
  const members=duplicates.members.get(j.id)||[j];
  if(q&&!members.some(x=>[x.title,x.company,x.location,x.description,x.notes,x.assessment?.analysis,x.assessment?.headline,x.assessment?.summary,x.url,...(x.aliases||[])].join(' ').replace(/\*\*/g,'').toLocaleLowerCase().includes(q)))return false;
  if(q&&searchEverywhere)return true;
  if(period!=='all'&&new Date(j.created).getTime()<cutoff)return false;
  if(scope==='archive'&&!j.archived_at||scope==='all'&&j.archived_at)return false;
  if(savedOnly&&!members.some(x=>x.saved))return false;
  if(stages.length&&!stages.includes(j.status))return false;
  if(matches.length&&!matches.includes(jobPresentation(j).match))return false;
  return true;
 }).sort((a,b)=>(sort==='match'?rank(b)-rank(a):0)||(sort==='oldest'?String(a.created).localeCompare(String(b.created)):String(b.created).localeCompare(String(a.created)))||(a.collection_id&&a.collection_id===b.collection_id?(a.collection_index||0)-(b.collection_index||0):0)||String(a.id).localeCompare(String(b.id)));
}
