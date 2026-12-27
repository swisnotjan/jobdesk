import {duplicateIndex} from './duplicates.js';
// Persistent queue policy. The browser alarm survives panel closure and worker sleep.
export const BATCH_SIZE=10,IDLE_MS=5000;
export const unprocessedJobs=s=>{const hidden=duplicateIndex(s.jobs).hidden;return s.jobs.filter(j=>!hidden.has(j.id)&&j.method!=='demo'&&!j.archived_at&&!j.assessment&&!j.processing&&['new','selected'].includes(j.status));};
export const pendingJobs=s=>{const hidden=duplicateIndex(s.jobs).hidden;return s.jobs.filter(j=>!hidden.has(j.id)&&j.method!=='demo'&&!j.archived_at&&j.processing==='pending'&&!['skipped','applied','interview','rejected','withdrawn','offer'].includes(j.status));};
export function batchDue(s,force=false,now=Date.now()){
  if(s.tasks.some(t=>t.kind==='batch'&&['queued','running'].includes(t.state)))return [];
  const pending=pendingJobs(s).filter(j=>!(j.read_retry_at>now));
  if(!pending.length||!force&&(s.autoProcess===false||pending.length<BATCH_SIZE&&now<(s.processAfter||Infinity)))return [];
  return pending.slice(0,BATCH_SIZE);
}
export function queueDeadline(s,now=Date.now()){
 const pending=pendingJobs(s),available=pending.filter(j=>!(j.read_retry_at>now));
 if(!available.length)return pending.length?Math.min(...pending.map(j=>j.read_retry_at||now)):now+IDLE_MS;
 const oldest=Math.min(...available.map(j=>Date.parse(j.queued_at)||now));return Math.min(now+IDLE_MS,oldest+15000);
}
// Retry only confirmed temporary reading failures. Never repeat a finished AI review.
export function retryReading(job,code,manual=false,now=Date.now()){
 if(job.assessment||!['access_blocked','load_failed'].includes(code)||!manual&&(job.archived_at||job.status!=='new')||(job.read_retry_count||0)>=2)return false;
 const attempt=job.read_retry_count||0;job.read_retry_count=attempt+1;job.read_retry_at=now+[15000,45000][attempt];job.processing='pending';job.queued_at=new Date(now).toISOString();if(manual)job.review_requested=true;return true;
}
export function resetReadRetry(job){delete job.read_retry_at;delete job.read_retry_count;}
export function enqueue(job){if(!job.assessment&&!job.processing){job.processing='pending';job.processingError='';job.queued_at=new Date().toISOString();}}
