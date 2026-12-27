import {reviewPeers,duplicateIndex} from './duplicates.js';
import {letterText,candidateIdentity} from './application.js';
import {connectCompanion,companionState,signInCompanion} from './companion.js';
import {normalizeJobLocation,applySourceMetadata} from './location.js';
import {journalSnapshot} from './journal.js';
import {batchDue,pendingJobs,unprocessedJobs,enqueue,queueDeadline,retryReading,resetReadRetry} from './queue.js';
import {collectPage} from './collect.js';
import {readPage} from './browser.js';
import {freshState,mergeJob,importSnapshot,csvRows,exportCsv,canonical,normalize,rememberDescription,workflowStatus,migrateJob,cleanJobTitle} from './store.js';
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(console.error);
let config=null,db,state,writing=Promise.resolve(),collecting=false,collectRun=null,polling=false,startingBatch=false,syncingJournal=false,journalCopy=null;
const ready=(async()=>{
  try{const r=await fetch(chrome.runtime.getURL('local.json'));if(r.ok)config=await r.json();}catch{}
  db=await openJournal(config?.mode==='test'?'jobdesk-test':config?.journal||'jobdesk');
  state=await new Promise((resolve,reject)=>{const r=db.transaction('local').objectStore('local').get('state');r.onsuccess=()=>resolve(r.result||freshState());r.onerror=()=>reject(r.error);});
  await mutate(s=>{s.journal_id=s.journal_id||crypto.randomUUID();s.jobs.forEach(migrateJob);for(const j of s.jobs)if(j.processing==='processing'&&!s.tasks.some(t=>['queued','running'].includes(t.state)&&(t.job_ids?.includes(j.id)||t.job_id===j.id)))j.processing=j.assessment?'done':'pending';});
  // Importing personal history is always an explicit Settings action.
})();
function openJournal(name){return new Promise((resolve,reject)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>r.result.createObjectStore('local');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function mutate(fn){const action=writing.catch(()=>{}).then(async()=>{const next=structuredClone(state),result=fn(next);next.revision=(state.revision||0)+1;await new Promise((resolve,reject)=>{const t=db.transaction('local','readwrite');t.objectStore('local').put(next,'state');t.oncomplete=resolve;t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error||Error('Could not save changes.'));});state=next;chrome.alarms?.create('journal-sync',{when:Date.now()+3000});chrome.runtime.sendMessage({type:'changed'}).catch(()=>{});return result;});writing=action;return action;}
async function remote(path,data){
 if(config?.mode==='test')throw Error('Test workspace disconnected.');
 if(state?.codexDisconnected&&['assist','health'].includes(path))throw Error('Connect Codex in Settings.');
 const payload=data===undefined?undefined:{...data,...(path==='assist'?{request_id:crypto.randomUUID()}:{} )};
 let endpoint=await connectCompanion();
 if(path==='assist'&&endpoint.health?.authenticated===false)throw Error('Sign in to Codex in Settings to enable automatic review.');
 const send=()=>fetch(endpoint.base+'/api/'+path,{method:payload===undefined?'GET':'POST',headers:{Authorization:'Bearer '+endpoint.token,'Content-Type':'application/json'},body:payload===undefined?undefined:JSON.stringify(payload),signal:AbortSignal.timeout(path==='pdf'?45000:8000)});
 let response;try{response=await send();}catch{endpoint=await connectCompanion(true);response=await send();}
 const value=await response.json();if(!response.ok)throw Error(value.error||'The companion could not complete this request.');return value;
}
let offscreenOpening=null;
let linkedInReading=Promise.resolve();
function browserDescription(job){
 if(!/^https:\/\/(?:[^/]+\.)?linkedin\.com\//i.test(job.url||''))return readBrowserDescription(job);
 // Pace the same site rather than triggering its rate limit with parallel requests.
 const request=linkedInReading.catch(()=>{}).then(()=>readBrowserDescription(job));
 linkedInReading=request.then(()=>new Promise(resolve=>setTimeout(resolve,700)),()=>{});return request;
}
async function readBrowserDescription(job){
 try{
  const url=new URL(job.url);if(url.protocol!=='https:'||/^(localhost|127\.|10\.|192\.168\.|\[)/i.test(url.hostname))return null;
  if(!await chrome.permissions.contains({origins:[url.origin+'/*']}))return null;
  const id=/(^|\.)linkedin\.com$/.test(url.hostname)&&url.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/)?.[1];
  const sources=id?['https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/'+id,url.href]:[url.href];
  for(const source of sources){
   try{
    const response=await fetch(source,{credentials:source.includes('/jobs-guest/')?'omit':'include',signal:AbortSignal.timeout(12000)});if(!response.ok)continue;
    const raw=await response.text();if(raw.length>3000000)continue;
    if(!(await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[chrome.runtime.getURL('offscreen.html')]})).length){
     if(!offscreenOpening)offscreenOpening=chrome.offscreen.createDocument({url:'offscreen.html',reasons:['DOM_PARSER'],justification:'Read full job descriptions from downloaded HTML without opening tabs.'}).finally(()=>offscreenOpening=null);
     await offscreenOpening;
    }
    const result=await chrome.runtime.sendMessage({target:'offscreen',html:raw,url:job.url,title:job.title});if(result?.value)return {...result.value,description_source:source.includes('/jobs-guest/')?'linkedin-guest-http':'browser-http'};
   }catch{}
  }
  return null;
 }catch{return null;}
}

const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(x=>x.toString(16).padStart(2,'0')).join('');
async function inject(tabId,func,args=[]){const [{result}]=await chrome.scripting.executeScript({target:{tabId},func,args});if(!result)throw Error('No page data returned. Reload the page and try again.');if(result.error)throw Error(result.error);return result;}
function getJob(id){const job=state.jobs.find(j=>j.id===id);if(!job)throw Error('Job not found.');return job;}
const announce=()=>chrome.runtime.sendMessage({type:'changed'}).catch(()=>{});
async function stopCollect(id){const run=collectRun;if(!run||id&&run.id!==id)return {stopped:false};if(run.phase==='saving')return {stopped:false};run.stopping=true;announce();
 try{await inject(run.tabId,function(id){(globalThis.__jobdeskScrapeStops??=new Set()).add(id);globalThis.__jobdeskScrapes?.get(id)?.abort();return {ok:true};},[run.id]);}catch{}return {stopped:true};}
async function collect(msg){
 if(collecting)throw Error('This page is already being scraped.');
 const run={id:crypto.randomUUID(),tabId:msg.tabId,stopping:false,phase:'reading'};collectRun=run;collecting=true;announce();
 try{const result=await inject(msg.tabId,collectPage,[{runId:run.id}]);
  if(!run.stopping&&!result.stopped){const tab=await chrome.tabs.get(msg.tabId);
   if(!result.items.length&&(/linkedin\.com\/jobs\/view\/|hh\.ru\/vacancy\//.test(tab.url)||/\/(jobs?|careers?|vacanc(?:y|ies)|positions?|openings?|stellen|recruitment)\/[^/?]+/i.test(new URL(tab.url).pathname)&&!/\/search[/?]/i.test(tab.url))){
    try{const detail=await inject(msg.tabId,readPage,['job',{runId:run.id}]);if(!run.stopping&&detail.verified&&detail.description?.length>=100)result.items.push({...detail,method:'detail DOM'});}catch(e){if(!run.stopping)throw e;}
   }
  }
  result.stopped=!!(result.stopped||run.stopping);run.phase='saving';announce();
  const scan=await mutate(s=>{let added=0,enqueued=0;const collectedAt=new Date().toISOString(),collectionId=crypto.randomUUID();for(const [index,item] of result.items.entries()){const r=mergeJob(s,normalizeJobLocation({...item,listed_location:normalizeJobLocation(item).location,created:collectedAt,collection_id:collectionId,collection_index:index,origin_url:result.url,origin_name:new URL(result.url).hostname}));if(r.added)added++;if(!r.job.assessment&&!r.job.processing&&['new','selected'].includes(r.job.status)){enqueue(r.job);enqueued++;}}if(added||enqueued)s.processAfter=queueDeadline(s);s.lastScan={...result,items:undefined,matched:result.items.length,added,at:new Date().toISOString()};return s.lastScan;});scheduleQueue();return scan;
 }catch(e){if(run.stopping)return {stopped:true,added:0,matched:0};throw e;}
 finally{collecting=false;collectRun=null;announce();inject(run.tabId,function(id){globalThis.__jobdeskScrapes?.delete(id);globalThis.__jobdeskScrapeStops?.delete(id);return {ok:true};},[run.id]).catch(()=>{});}
}
async function capture(msg){
 const data=normalizeJobLocation(msg.data||await inject(msg.tabId,readPage,['job']));canonical(data.url);
 if(!String(data.title||'').trim()||String(data.description||'').trim().length<100)throw Error('Add a title and at least 100 characters of job description.');
 const job=await mutate(s=>{
  const j=msg.id?s.jobs.find(j=>j.id===msg.id):null;if(msg.id&&!j)throw Error('Job not found.');
  if(!j){const r=mergeJob(s,data);enqueue(r.job);s.processAfter=queueDeadline(s);return r.job;}
  if(s.tasks.some(t=>['queued','running'].includes(t.state)&&(t.job_id===j.id||t.job_ids?.includes(j.id))))throw Error('Wait for this job’s current AI task to finish before updating it.');
  const key=canonical(data.url),other=s.jobs.find(other=>other.id!==j.id&&(other.id===key||other.aliases?.some(url=>canonical(url)===key)));
  if(other)throw Error('This page already belongs to another saved job. Open that job instead; application histories were kept separate.');
  if(j.description&&!j.snapshots?.length)rememberDescription(j,j.description,j.url,j.description_captured_at||j.created);
  const oldUrl=j.url;j.url=data.url;j.aliases=[...new Set([...(j.aliases||[]),oldUrl,data.url].filter(Boolean))];
  for(const k of ['title','company'])j[k]=k==='title'?cleanJobTitle(data[k]):String(data[k]||'').trim().slice(0,2000);applySourceMetadata(j,{location:data.location,facts:data.facts});
  for(const k of ['published_at','expires_at','location_resolution'])if(data[k]!==undefined)j[k]=data[k];
  rememberDescription(j,data.description,data.url);j.method='manual page correction';j.updated=new Date().toISOString();
  if(j.prepared?.answers)j.application_answers=j.prepared.answers.map(a=>({question:j.prepared.fields?.find(f=>f.id===a.field_id)?.label||'',answer:a.answer,needs_input:!!a.needs_input}));
  for(const k of ['assessment','assessmentKey','assessment_meta','autoLetterKey','autoLetterError','prepared','processing','processingError'])delete j[k];
  if(['new','selected'].includes(j.status)){enqueue(j);s.processAfter=queueDeadline(s);}return j;
 });scheduleQueue();return job;
}
const automaticDrafts=new Set();
async function assist(msg){
  if(!msg.automatic)return performAssist(msg);
  if(automaticDrafts.has(msg.id))return {queued:true};
  automaticDrafts.add(msg.id);try{return await performAssist(msg);}finally{automaticDrafts.delete(msg.id);}
}
async function performAssist(msg){if(msg.automatic&&duplicateIndex(state.jobs).hidden.has(msg.id))return {cached:true};if(msg.automatic&&state.autoProcess===false)return {cached:true,paused:true};const job=getJob(msg.id);if(msg.automatic&&!job.assessment)return {cached:true,waiting:true};if(job.processing==='processing')throw Error('This job is already being reviewed.');if(!state.profile.trim())throw Error('Add your CV or profile in Settings. Scraping does not require it.');if(!job.description||job.description.length<100)throw Error('Read or paste the job description first.');const active=state.tasks.find(t=>t.job_id===job.id&&t.kind===msg.kind&&['queued','running'].includes(t.state));if(active)return active;
  const peers=reviewPeers(state.jobs,[job]);
  const letterContext={profile_revision:state.profile_revision||0,description_at:job.description_captured_at||''};
  const payload={kind:msg.kind,profile:state.profile,job:{id:job.id,title:job.title,company:job.company,location:job.location||'',description:job.description.slice(0,30000)},peers,letter:letterText(job.letter),letter_style:state.letter_style,fields:msg.fields||[],instruction:msg.instruction||'',question:msg.question||'',page_url:msg.page_url||''};const key=await hash(msg.kind==='assess'?{profile:payload.profile,job:payload.job,peers:payload.peers}:payload);
  if(msg.kind==='assess'&&job.assessmentKey===key)return {state:'done',cached:true};
  if(msg.kind==='letter'&&msg.automatic){if(job.letter?.trim())return {cached:true};await mutate(s=>{const j=s.jobs.find(j=>j.id===job.id);j.autoLetterKey=key;j.autoLetterError='';});}
  let response;try{response=await remote('assist',payload);}catch(e){if(msg.kind==='letter'&&msg.automatic)await mutate(s=>{s.jobs.find(j=>j.id===job.id).autoLetterError=e.message;});throw e;}const task={id:response.task,job_id:job.id,kind:msg.kind,state:'queued',key,tabId:msg.tabId,page_url:msg.page_url,fields:msg.fields,manual:msg.manual,instruction:msg.instruction||'',letterBase:job.letter||'',letterContext,created:new Date().toISOString()};
  await mutate(s=>{s.tasks=[task,...s.tasks.filter(t=>!(t.job_id===job.id&&t.kind===msg.kind))].slice(0,50);});poll();return task;
}
async function poll(){if(polling)return;polling=true;const keep=setInterval(()=>chrome.runtime.getPlatformInfo(),20000);try{while(state.tasks.some(t=>['queued','running'].includes(t.state))){for(const task of state.tasks.filter(t=>['queued','running'].includes(t.state))){try{const remoteTask=await remote('task?id='+task.id);await mutate(s=>{const t=s.tasks.find(t=>t.id===task.id&&t.job_id===task.job_id);if(!t)return;t.state=remoteTask.state;t.error=remoteTask.error;if(t.state==='failed'&&t.kind==='letter'){const j=s.jobs.find(j=>j.id===t.job_id);if(j)j.autoLetterError=t.error||'Draft could not be prepared.';}if(t.state==='failed'&&t.kind==='batch'){for(const j of s.jobs.filter(j=>t.job_ids?.includes(j.id))){j.processing='failed';j.processingErrorCode='ai_failed';j.processingError=t.error||'Job review failed. Retry this job.';}}if(t.state!=='done')return;const r=JSON.parse(remoteTask.result);if(t.kind==='letter'&&typeof r.body==='string')r.body=r.body.replace(/\\r\\n|\\n/g,'\n');if(t.kind==='batch'){for(const id of t.job_ids){const j=s.jobs.find(j=>j.id===id),item=r.jobs?.find(j=>j.id===id);if(!j)continue;if(item?.description){rememberDescription(j,item.description,j.url);if(item.description_source&&item.description_source!=='saved')j.description_source=item.description_source;}if(item?.assessment){j.processingErrorCode='';j.assessment=item.assessment;j.assessment_meta={at:new Date().toISOString(),model:item.model||null};if(item.source_title)j.title=cleanJobTitle(item.source_title);if(item.source_company)j.company=item.source_company;if(item.description)rememberDescription(j,item.description,j.url);if(item.source_fields)applySourceMetadata(j,item.source_fields);if(item.source_title)j.title=cleanJobTitle(item.source_title);if(item.source_company)j.company=item.source_company;Object.assign(j,normalizeJobLocation(j));j.processing='done';j.processingError='';resetReadRetry(j);}else{j.processing=item?.error_code==='ai_failed'?'failed':'needs_description';j.processingErrorCode=item?.error_code||'description_missing';j.processingError=item?.error||'No result returned. Retry this job.';retryReading(j,j.processingErrorCode,t.manualReview);}}return;}const j=s.jobs.find(j=>j.id===t.job_id);t.result=r;if(!j)return;if(t.kind==='assess'){j.assessment=r;j.assessmentKey=t.key;}if(t.kind==='letter'){if(!r.body?.trim())throw Error('Codex returned an empty draft. Retry to prepare a letter.');j.autoLetterError='';const meta={...t.letterContext,...(r.document&&typeof r.document==='object'?{document:Object.fromEntries(['name','contact','heading'].map(k=>[k,String(r.document[k]||'').slice(0,500)]))}:{}),notes:r.notes||'',at:new Date().toISOString()};j.letter_candidate={body:letterText(r.body),meta};if((j.letter||'')===t.letterBase){if(j.letter)j.letter_previous={body:j.letter,meta:j.letter_meta||null,after:letterText(r.body)};j.letter=letterText(r.body);j.letter_meta=meta;}else t.error='A new letter is ready. Your edited draft was preserved.';}if(t.kind==='answers')j.prepared={...r,profile_revision:t.letterContext?.profile_revision,letterBase:t.letterBase,job_id:j.id,tabId:t.tabId,page_url:t.page_url,fields:t.fields,manual:t.manual};});}catch(e){await mutate(s=>{const t=s.tasks.find(t=>t.id===task.id&&t.job_id===task.job_id);if(t){t.state='failed';t.error=e.message;if(t.kind==='letter'){const j=s.jobs.find(j=>j.id===t.job_id);if(j)j.autoLetterError=e.message;}if(t.kind==='batch')for(const j of s.jobs.filter(j=>t.job_ids?.includes(j.id))){j.processing='failed';j.processingErrorCode='ai_failed';j.processingError=e.message;}}});}}if(state.tasks.some(t=>['queued','running'].includes(t.state)))await new Promise(r=>setTimeout(r,2000));}}finally{clearInterval(keep);polling=false;scheduleQueue();}}

const requestedReviews=()=>state.jobs.filter(j=>j.review_requested&&j.processing!=='processing');
async function requestReview(id){
 const job=getJob(id);
 if(job.processing==='processing'||job.review_requested||state.tasks.some(t=>t.kind==='batch'&&['queued','running'].includes(t.state)&&t.job_ids?.includes(id)))return {queued:true};
 if(!state.profile?.trim())throw Error('Add your CV or instructions in Settings before reviewing a job.');
 if(state.codexDisconnected)throw Error('Connect Codex in Settings.');
 await mutate(s=>{const j=s.jobs.find(j=>j.id===id);resetReadRetry(j);j.review_requested=true;j.processing='pending';j.processingError='';j.processingErrorCode='';});
 scheduleQueue();return {queued:true};
}
async function scheduleQueue(){
 await ready;
 if(state.codexDisconnected||startingBatch||state.tasks.some(t=>t.kind==='batch'&&['queued','running'].includes(t.state)))return;
 if(!state.profile?.trim())return;
 const requested=requestedReviews(),manual=requested.find(j=>!(j.read_retry_at>Date.now()));
 if(manual){runBatch(true,manual.id).catch(console.error);return;}
 const auto=state.autoProcess!==false||state.forceDrain;
 if(auto&&batchDue(state,state.forceDrain).length){runBatch(!!state.forceDrain).catch(console.error);return;}
 const pending=auto?pendingJobs(state):[],times=requested.map(j=>j.read_retry_at||Date.now());
 if(pending.length){const earliest=Math.min(...pending.map(j=>j.read_retry_at||0));times.push(earliest>Date.now()?earliest:state.processAfter||queueDeadline(state));}
 if(!times.length){if(state.forceDrain)await mutate(s=>{s.forceDrain=false;});return;}
 chrome.alarms?.create('process-jobs',{when:Math.max(Date.now()+1000,Math.min(...times))});
}
async function runBatch(force=false,onlyId=null){
 if(state.codexDisconnected)throw Error('Connect Codex in Settings.');
 if(startingBatch)return {queued:true};
 if(!state.profile?.trim())throw Error('Add your CV or profile in Settings before reviewing jobs.');
 startingBatch=true;announce();let ids=[];
 const keep=setInterval(()=>chrome.runtime.getPlatformInfo(),20000);
 try{
  if(force&&!onlyId)await mutate(s=>{s.forceDrain=true;s.queueError='';});
  const jobs=onlyId?(state.tasks.some(t=>t.kind==='batch'&&['queued','running'].includes(t.state))?[]:[getJob(onlyId)]):batchDue(state,force||state.forceDrain);
  if(!jobs.length)return {queued:true};
  ids=jobs.map(j=>j.id);
  await mutate(s=>{for(const j of s.jobs.filter(j=>ids.includes(j.id))){j.processing='processing';j.processingError='';}});
  const peers=reviewPeers(state.jobs,jobs);
  for(let offset=0;offset<jobs.length;offset+=2){
   const captured=await Promise.all(jobs.slice(offset,offset+2).map(async j=>({id:j.id,value:(j.description?.length||0)>=100?null:await browserDescription(j)})));
   if(captured.some(x=>x.value))await mutate(s=>{for(const {id,value} of captured){const j=s.jobs.find(j=>j.id===id);if(!j||!value)continue;rememberDescription(j,value.description,j.url);j.description_source=value.description_source||'browser-http';applySourceMetadata(j,Object.fromEntries(['title','company','location','facts','published_at','expires_at'].filter(key=>value[key]).map(key=>[key,value[key]])));}});
   if(state.autoProcess===false&&!force){await mutate(s=>{for(const j of s.jobs.filter(j=>ids.includes(j.id)))j.processing='pending';});return {paused:true};}
  }
  const prepared=ids.map(id=>getJob(id));
  const response=await remote('assist',{kind:'batch',profile:state.profile,jobs:prepared.map(j=>({id:j.id,url:j.url,title:j.title,company:j.company,location:j.location||'',description:j.description||''})),peers});
  await mutate(s=>{s.queueError='';for(const j of s.jobs.filter(j=>ids.includes(j.id))){j.processing='processing';j.processingError='';delete j.review_requested;}s.tasks=[{id:response.task,kind:'batch',job_ids:ids,manualReview:!!onlyId,state:'queued',created:new Date().toISOString()},...s.tasks].slice(0,100);});
  poll();return {count:ids.length};
 }catch(e){
  await mutate(s=>{if(!onlyId)s.queueError=e.message;s.forceDrain=false;for(const j of s.jobs.filter(j=>ids.includes(j.id))){j.processing='failed';j.processingErrorCode='ai_failed';j.processingError=e.message;delete j.review_requested;}});
  if(force)throw e;return {error:e.message};
 }finally{clearInterval(keep);startingBatch=false;announce();if(requestedReviews().length)scheduleQueue();}
}

async function syncJournal(){if(syncingJournal)return;syncingJournal=true;try{const snapshot=journalSnapshot(state);const result=await remote('journal',snapshot);journalCopy={saved_at:result.saved_at,path:result.path,revision:snapshot.revision};if(state.revision!==snapshot.revision)chrome.alarms?.create('journal-sync',{when:Date.now()+3000});}catch(e){journalCopy={error:e.message};chrome.alarms?.create('journal-sync',{when:Date.now()+60000});}finally{syncingJournal=false;chrome.runtime.sendMessage({type:'changed'}).catch(()=>{});}}
chrome.alarms?.onAlarm.addListener(alarm=>{if(alarm.name==='journal-sync'){ready.then(syncJournal).catch(console.error);return;}if(alarm.name==='companion-reconnect'){ready.then(()=>{if(config?.mode==='test')throw Error('Test workspace disconnected.');return connectCompanion(true);}).then(()=>{scheduleQueue();syncJournal();announce();}).catch(()=>{});return;}if(alarm.name==='process-jobs')scheduleQueue().catch(console.error);});

async function bulkStatus(ids,status){
 const stages=['new','applied','interview','rejected','withdrawn','offer'];
 if(!Array.isArray(ids)||ids.length>10000||!['selected','unsave','skipped','restore',...stages].includes(status))throw Error('Invalid job selection.');
 const selected=new Set(ids),token=crypto.randomUUID(),at=new Date().toISOString(),field=['selected','unsave'].includes(status)?'saved':['skipped','restore'].includes(status)?'archived_at':'status',after=field==='saved'?status==='selected':field==='archived_at'?(status==='skipped'?at:null):status;
 const result=await mutate(s=>{const changes=[];for(const job of s.jobs){
  if(!selected.has(job.id)||field==='archived_at'&&status==='skipped'&&job.archived_at)continue;
  const set=(key,value)=>{const before=key==='saved'?!!job[key]:job[key]??null;if(before===value)return;changes.push({id:job.id,field:key,before,after:value});job.status_history=[...(job.status_history||[]),{field:key,from:before,to:value,at,operation:token}];job[key]=value;job.updated=at;};
  set(field,after);if(field==='status'&&status!=='new'&&!job.applied_at)set('applied_at',at);
 }
 s.statusUndo={token,changes};return {token,count:new Set(changes.map(c=>c.id)).size};});scheduleQueue();return result;
}
async function undoStatus(token){
 const result=await mutate(s=>{if(s.statusUndo?.token!==token)throw Error('A newer action replaced this undo.');let count=0,skipped=0;const restoredIds=new Set();for(const change of [...s.statusUndo.changes].reverse()){const job=s.jobs.find(j=>j.id===change.id),field=change.field||'status';if(!job||(field==='saved'?!!job[field]:job[field]??null)!==change.after||[...(job.status_history||[])].reverse().find(h=>(h.field||'status')===field)?.operation!==token){skipped++;continue;}job[field]=change.before;job.updated=new Date().toISOString();job.status_history.push({field,from:change.after,to:change.before,at:job.updated,undo_of:token});restoredIds.add(job.id);count=restoredIds.size;}delete s.statusUndo;return {count,skipped};});scheduleQueue();return result;
}
async function chooseLetter(msg){return mutate(s=>{const j=s.jobs.find(j=>j.id===msg.id);if(!j)throw Error('Job not found.');if((j.letter||'')!==msg.expected)throw Error('Your letter changed. Review the current text and try again.');if(msg.action==='dismiss'){delete j.letter_candidate;}else if(msg.action==='undo'){if(!j.letter_previous||j.letter_previous.after!==j.letter)throw Error('This rewrite can no longer be undone. Your current text was kept.');j.letter=j.letter_previous.body;j.letter_meta=j.letter_previous.meta;delete j.letter_previous;delete j.letter_candidate;}else if(msg.action==='use'){if(!j.letter_candidate)throw Error('This draft is no longer available.');j.letter_previous={body:j.letter||'',meta:j.letter_meta||null,after:j.letter_candidate.body};j.letter=j.letter_candidate.body;j.letter_meta=j.letter_candidate.meta;}else throw Error('Unknown letter action.');j.updated=new Date().toISOString();return {ok:true};});}
async function repairMetadata(rows){
 if(!Array.isArray(rows)||rows.length>2000)throw Error('Invalid metadata corrections.');
 return mutate(s=>{let changed=0,skipped=0;for(const row of rows){const j=s.jobs.find(j=>j.id===row.id);if(!j||!row.expected||!row.values||Object.entries(row.expected).some(([k,v])=>j[k]!==v)){skipped++;continue;}
 const values=Object.fromEntries(['title','company','location'].filter(k=>typeof row.values[k]==='string'&&row.values[k].trim()).map(k=>[k,k==='title'?cleanJobTitle(row.values[k]):row.values[k].trim().slice(0,2000)]));
 const previous=Object.fromEntries(Object.keys(values).filter(k=>j[k]!==values[k]).map(k=>[k,j[k]||'']));if(!Object.keys(previous).length)continue;
 j.facts={...(j.facts||{}),metadata_corrections:[...(j.facts?.metadata_corrections||[]),{at:new Date().toISOString(),source:String(row.source||'').slice(0,500),previous,values}]};Object.assign(j,values);j.updated=new Date().toISOString();changed++;}return {changed,skipped};});
}
async function handle(msg){await ready;if(config?.mode==='test'&&msg.type.startsWith('companion-'))throw Error('Test workspace disconnected.');switch(msg.type){case 'repair-metadata':return repairMetadata(msg.rows);case 'review-job':return requestReview(msg.id);case 'feedback':return remote('feedback',{id:msg.id,text:msg.text});case 'repair-location':{const job=getJob(msg.id);if(normalizeJobLocation(job).location)return {updated:false};const data=normalizeJobLocation(await inject(msg.tabId,readPage,['metadata',{expectedTitle:job.title}]));if(canonical(data.url)!==job.id||!data.location)return {updated:false};await mutate(s=>{const j=s.jobs.find(j=>j.id===job.id);if(j&&!normalizeJobLocation(j).location){applySourceMetadata(j,{location:data.location,facts:data.facts});j.updated=new Date().toISOString();}});return {updated:true};}case 'codex-connection':{await mutate(s=>{s.codexDisconnected=!msg.enabled;});if(msg.enabled)scheduleQueue();else await chrome.alarms?.clear('process-jobs');return {ok:true};}case 'letter-pdf':{const j=getJob(msg.id);if(!j.letter?.trim())throw Error('Add a cover letter first.');return remote('pdf',{body:letterText(j.letter),title:j.title,company:j.company,document:j.letter_meta?.document||candidateIdentity(state)});}case 'letter-choice':return chooseLetter(msg);case 'companion-login':return signInCompanion();case 'bulk-status':return bulkStatus(msg.ids,msg.status);case 'undo-status':return undoStatus(msg.token);case 'automation':{await mutate(s=>{s.autoProcess=!!msg.enabled;s.forceDrain=false;if(s.autoProcess)s.processAfter=queueDeadline(s);});if(!msg.enabled)await chrome.alarms?.clear('process-jobs');else scheduleQueue();return {ok:true};}case 'stop-collect':return stopCollect(msg.id);case 'state':return {...state,jobs:state.jobs.map(normalizeJobLocation),companion:{status:companionState.status,error:companionState.error},preparingBatch:startingBatch,collecting,collectRun:collectRun?{id:collectRun.id,stopping:collectRun.stopping,phase:collectRun.phase}:null,journalCopy,testMode:config?.mode==='test',helperConfigured:config?.mode!=='test'&&!!config};case 'collect':return collect(msg);case 'process':{if(msg.id)return runBatch(true,msg.id);await mutate(s=>{for(const j of unprocessedJobs(s))enqueue(j);s.forceDrain=true;s.queueError='';});return runBatch(true);}case 'retry-all':{await mutate(s=>{for(const j of s.jobs)if((!msg.ids||msg.ids.includes(j.id))&&!j.archived_at&&j.method!=='demo'&&j.status==='new'&&!j.assessment&&j.processing!=='processing'){resetReadRetry(j);j.processing='pending';j.processingError='';j.processingErrorCode='';j.queued_at=new Date().toISOString();}s.autoProcess=true;s.forceDrain=true;s.queueError='';s.processAfter=Date.now();});scheduleQueue();return {ok:true};}case 'retry':{await mutate(s=>{const j=s.jobs.find(j=>j.id===msg.id);if(!j)throw Error('Job not found.');if(j.processing==='processing')throw Error('This job is already being reviewed.');j.processing='pending';j.processingErrorCode='';j.processingError='';j.queued_at=new Date().toISOString();s.processAfter=queueDeadline(s);});scheduleQueue();return {ok:true};}case 'add':{const url=String(msg.url||'').trim(),description=String(msg.description||'').trim();if(!url&&!description)throw Error('Add a link or description.');if(url)canonical(url);const r=await mutate(s=>{const r=mergeJob(s,{id:url?undefined:'manual:'+crypto.randomUUID(),url,title:msg.title||(url?s.jobs.find(j=>j.id===canonical(url))?.title||new URL(url).hostname:description.split('\n').find(line=>line.trim())?.slice(0,160)||'Manual job'),company:msg.company||'',description,method:'manual'});if(!r.job.assessment){r.job.processing='pending';r.job.processingError='';r.job.queued_at=new Date().toISOString();s.processAfter=queueDeadline(s);}return r;});scheduleQueue();return r;}case 'read-job':return normalizeJobLocation(await inject(msg.tabId,readPage,['job']));case 'capture':return capture(msg);case 'assist':return assist(msg);case 'helper':{const health=await remote('health');syncJournal();scheduleQueue();return health;}case 'migrate':{const snapshot=await remote('export');return mutate(s=>{const r=importSnapshot(s,snapshot);s.legacyImported=true;return r;});}case 'update':{const result=await mutate(s=>{const j=s.jobs.find(j=>j.id===msg.id);if(!j)throw Error('Job not found.');if('status' in msg.values){msg.values.status=workflowStatus(msg.values.status);if(!['new','applied','interview','rejected','withdrawn','offer'].includes(msg.values.status))throw Error('Invalid status.');if(msg.values.status!==j.status)j.status_history=[...(j.status_history||[]),{from:j.status,to:msg.values.status,at:new Date().toISOString()}];}if('saved' in msg.values){msg.values.saved=!!msg.values.saved;if(msg.values.saved!==!!j.saved)j.status_history=[...(j.status_history||[]),{field:'saved',from:!!j.saved,to:msg.values.saved,at:new Date().toISOString()}];}if(msg.values.description)rememberDescription(j,msg.values.description,j.url);for(const k of ['status','saved','applied_at','letter','prepared','notes'])if(k in msg.values)j[k]=msg.values[k];if(msg.values.status==='applied'&&!j.applied_at)j.applied_at=new Date().toISOString();if(msg.values.description?.length>=100&&j.processing==='needs_description'){j.processing='pending';j.processingErrorCode='';j.processingError='';j.queued_at=new Date().toISOString();s.processAfter=queueDeadline(s);}j.updated=new Date().toISOString();return j;});scheduleQueue();return result;}case 'settings':{const result=await mutate(s=>{if('profile' in msg.values&&String(msg.values.profile).slice(0,40000)!==s.profile)s.profile_revision=(s.profile_revision||0)+1;if('profile_files' in msg.values){if(!Array.isArray(msg.values.profile_files)||msg.values.profile_files.some(f=>typeof f.name!=='string'||typeof f.text!=='string')||msg.values.profile_files.reduce((n,f)=>n+f.text.length+f.name.length,0)>40000)throw Error('Invalid profile files.');s.profile_files=msg.values.profile_files.map(f=>({name:f.name.slice(0,255),text:f.text}));}if('profile_context' in msg.values)s.profile_context=String(msg.values.profile_context).slice(0,40000);if('autoProcess' in msg.values)s.autoProcess=!!msg.values.autoProcess;for(const k of ['profile','roles','exclude','letter_style'])if(k in msg.values)s[k]=String(msg.values[k]).slice(0,k==='profile'?40000:8000);return {ok:true};});scheduleQueue();return result;}case 'export':return msg.format==='csv'?exportCsv(state.jobs):JSON.stringify(journalSnapshot(state),null,2);case 'import':{let value;if(msg.format==='csv')value=csvRows(msg.content);else if(msg.format==='json')value=JSON.parse(msg.content);else value=msg.content.split('\n').flatMap(line=>{const url=line.match(/https?:\/\/[^\s\]|)<>]+/)?.[0];return url?[{url,title:line.split('|')[2]?.trim()||'',status:'seen'}]:[];});const result=await mutate(s=>{const r=importSnapshot(s,value);for(const j of s.jobs)if(j.processing==='processing'&&!s.tasks.some(t=>['queued','running'].includes(t.state)&&(t.job_id===j.id||t.job_ids?.includes(j.id))))j.processing='pending';if(pendingJobs(s).length)s.processAfter=queueDeadline(s);return r;});scheduleQueue();return result;}default:throw Error('Unknown action.');}}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{if(sender.id!==chrome.runtime.id||msg.type==='changed'||msg.target==='offscreen')return;handle(msg).then(value=>reply({value}),e=>reply({error:e.message}));return true;});
chrome.alarms.create('companion-reconnect',{periodInMinutes:1});
ready.then(()=>{poll();scheduleQueue();}).catch(console.error);
