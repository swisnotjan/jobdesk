export const statusNames={new:'Not applied',applied:'Applied',interview:'Interview',offer:'Offer',rejected:'Rejected',withdrawn:'Withdrawn'};
export const stageIcons={new:'file-text',applied:'send',interview:'calendar-days',offer:'circle-check',rejected:'circle-x',withdrawn:'log-out'};
export function jobPresentation(job){
 const status=statusNames[job.status]?job.status:'new',verdict=job.assessment?.verdict;
 const restricted=job.assessment?.eligibility==='blocked'||job.assessment?.constraints?.some(c=>c.status==='blocked');
 const match=(restricted?'low':({yes:'strong',maybe:'possible',no:'low'})[verdict])||(['failed','needs_description'].includes(job.processing)||job.archived_at||status!=='new'?'unrated':'pending');
 return {status,label:statusNames[status],match,matchLabel:({strong:'Strong match',possible:'Possible match',low:'Low match',unrated:'Not reviewed',pending:'Pending'})[match],level:({strong:3,possible:2,low:1})[match]||0,processing:job.processing==='processing'};
}

export function notRatedReason(job){
 const reasons={
  sign_in:'This site requires sign-in. Open the job, then use Update from open page.',
  access_blocked:'The site blocked background reading. Open the job, complete any verification, then use Update from open page.',
  unavailable:'This job is no longer available. Any saved details are kept.',
  load_failed:'The page could not be loaded. Retry review to try again.',
  description_missing:'The full description could not be found. Open the job and use Update from open page.',
  reader_unavailable:'The background browser could not start. Check the connection in Settings, then retry.',
  ai_failed:'Codex could not finish the review. Check Codex sign-in and usage limits, then retry.'
 };
 if(reasons[job.processingErrorCode])return reasons[job.processingErrorCode];
 if(job.processing==='needs_description')return reasons.description_missing;
 if(job.processing==='failed')return reasons.ai_failed;
 if(job.facts?.history_import)return 'Imported history: no new AI review was run. Use Review job again if needed.';
 return job.archived_at?'This job was archived before review.':'This job has not been reviewed.';
}

export function jobWarnings(job){
 const a=job.assessment;if(!a)return null;
 const tone={strong:'success',possible:'warning',low:'error'}[jobPresentation(job).match];if(!tone)return null;
 // Old assessments retain their data; only new reviews have a concise generated headline.
 const fallback=a.constraints?.find(c=>c.status==='blocked')?.reason||a.reason||a.risk||a.summary;
 const text=(a.headline?.trim()||fallback?.trim()||'').replace(/^(?:подавайся|пропусти|рассмотри отклик|стоит откликнуться|apply|skip|consider applying|worth applying)\s*:\s*/iu,'').replace(/[.!?;:…\s]+$/u,'');return text?{tone,text}:null;
}
export function reviewParagraphs(assessment){
 if(!assessment)return [];
 const value=assessment.analysis||[assessment.summary,assessment.reason,assessment.risk].filter(s=>s?.trim()).join('\n\n');
 const paragraphs=value.replace(/\\r\\n|\\n/g,'\n').split(/\r?\n+/).map(p=>p.trim()).filter(Boolean);
 return paragraphs;
}
