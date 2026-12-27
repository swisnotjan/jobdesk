import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser} from 'linkedom';
import {retryReading,resetReadRetry,batchDue,queueDeadline} from '../extension/queue.js';
import {extract} from '../extension/offscreen.js';
globalThis.DOMParser=DOMParser;
const fragment=(title='Product Designer')=>`<h2 class="top-card-layout__title">${title}</h2><a class="topcard__org-name-link">Example</a><span class="topcard__flavor--bullet">Berlin, Germany</span><div class="show-more-less-html__markup"><p>${'Work on a product with research and engineering. '.repeat(8)}</p></div>`;
test('guest fragment uses role, company, location and description without executable content',()=>{
 const r=extract(fragment(),'https://www.linkedin.com/jobs/view/1000001/','Old label');assert.equal(r.title,'Product Designer');assert.equal(r.company,'Example');assert.equal(r.location,'Berlin, Germany');assert.ok(r.description.length>100);
 assert.equal(extract('<h1>Sign in</h1><main>Please sign in</main>','https://www.linkedin.com/jobs/view/1000001/','Designer'),null);
});
test('temporary reading retry is bounded, delayed and never repeats a rated or historical job',()=>{
 const j={status:'new',processing:'needs_description'},s={jobs:[j],tasks:[],processAfter:0};
 assert.equal(retryReading(j,'access_blocked',false,1000),true);assert.equal(j.read_retry_at,16000);assert.equal(queueDeadline(s,1000),16000);assert.equal(batchDue(s,true,1000).length,0);assert.equal(batchDue(s,true,16000).length,1);
 assert.equal(retryReading(j,'load_failed',false,16000),true);assert.equal(j.read_retry_at,61000);assert.equal(retryReading(j,'access_blocked',false,61000),false);
 for(const code of ['sign_in','unavailable','description_missing','reader_unavailable','ai_failed'])assert.equal(retryReading({status:'new'},code),false);
 assert.equal(retryReading({status:'new',assessment:{verdict:'yes'}},'access_blocked'),false);assert.equal(retryReading({status:'applied'},'access_blocked'),false);
 const explicit={status:'interview',archived_at:'2026-10-20'};assert.equal(retryReading(explicit,'load_failed',true,1000),true);assert.equal(explicit.review_requested,true);resetReadRetry(explicit);assert.equal(explicit.read_retry_at,undefined);
});
test('a single request drains automatic read retries; finished jobs are not resubmitted; explicit history review works while paused',async()=>{
 const realNow=Date.now;let now=realNow(),listener,alarmListener,permit=false,serial=0;Date.now=()=>now;
 const url=i=>'https://www.linkedin.com/jobs/view/'+i+'/';
 let stored={jobs:[{id:'linkedin:1000001',url:url(1000001),title:'Designer',status:'new',processing:'processing'},{id:'linkedin:1000002',url:url(1000002),title:'Designer',status:'new',processing:'pending'},{id:'linkedin:1000003',url:url(1000003),title:'Designer',status:'applied',letter:'Keep this letter'},{id:'linkedin:1000004',url:url(1000004),title:'Designer',status:'new',assessment:{verdict:'yes'},processing:'done'}],tasks:[],profile:'Synthetic CV',autoProcess:true,processAfter:now-1};
 const calls=[],tasks=new Map(),alarms=[];
 const db={transaction(){const tx={};tx.objectStore=()=>({get(){const r={};queueMicrotask(()=>{r.result=structuredClone(stored);r.onsuccess();});return r;},put(v){stored=structuredClone(v);queueMicrotask(()=>tx.oncomplete());}});return tx;}};
 globalThis.indexedDB={open(){const r={};queueMicrotask(()=>{r.result=db;r.onsuccess();});return r;}};
 globalThis.chrome={sidePanel:{setPanelBehavior:async()=>{}},permissions:{contains:async()=>true},alarms:{create:(name,opts)=>alarms.push({name,...opts}),clear:async()=>true,onAlarm:{addListener:fn=>alarmListener=fn}},runtime:{id:'retry-test',getURL:p=>'extension://retry/'+p,getContexts:async()=>[{}],getPlatformInfo:async()=>{},sendMessage:async m=>m.target==='offscreen'?{value:extract(m.html,m.url,m.title)}:{},onMessage:{addListener:fn=>listener=fn},connectNative:()=>{let receive;return {onMessage:{addListener:fn=>receive=fn},onDisconnect:{addListener:()=>{}},disconnect(){},postMessage(){queueMicrotask(()=>receive({value:{base:'http://helper',token:'test',health:{authenticated:true}}}));}};}}};
 globalThis.fetch=async(url,opts)=>{
  if(url.startsWith('extension://'))return {ok:false};
  if(url.startsWith('https://'))return {ok:!url.includes('1000002')||permit,text:async()=>fragment()};
  if(url.endsWith('/assist')){const payload=JSON.parse(opts.body);calls.push(payload.jobs.map(j=>j.id));const id=++serial;tasks.set(id,{state:'done',result:JSON.stringify({jobs:payload.jobs.map(j=>j.id==='linkedin:1000002'&&!permit?{id:j.id,error_code:'access_blocked',error:'Temporary block'}:{id:j.id,description:j.description,assessment:{verdict:'yes',summary:'Fit',reason:'Relevant',risk:''}})})});return {ok:true,json:async()=>({task:id})};}
  const id=Number(new URL(url).searchParams.get('id'));return {ok:true,json:async()=>tasks.get(id)};
 };
 const until=async fn=>{for(let i=0;i<500&&!fn();i++)await new Promise(r=>setTimeout(r,10));assert.ok(fn(),'worker reached expected state');};
 try{
  await import('../extension/background.js?review-retry');const send=msg=>new Promise(resolve=>listener(msg,{id:'retry-test'},resolve));await send({type:'state'});
  await until(()=>stored.jobs[0].assessment&&stored.jobs[1].read_retry_count===1);assert.deepEqual(calls,[['linkedin:1000001','linkedin:1000002']]);assert.equal(stored.jobs[1].processing,'pending');assert.equal(stored.jobs[2].processing,undefined);
  alarmListener({name:'process-jobs'});await new Promise(r=>setTimeout(r,20));assert.equal(calls.length,1,'cooldown cannot be bypassed by an alarm');
  permit=true;now+=16000;alarmListener({name:'process-jobs'});await until(()=>stored.jobs[1].assessment);assert.deepEqual(calls[1],['linkedin:1000002']);assert.equal(stored.jobs[1].read_retry_at,undefined);
  await send({type:'automation',enabled:false});await send({type:'review-job',id:'linkedin:1000003'});await until(()=>stored.jobs[2].assessment);assert.equal(stored.jobs[2].status,'applied');assert.equal(stored.jobs[2].letter,'Keep this letter');assert.equal(stored.autoProcess,false);assert.equal(calls.flat().filter(id=>id==='linkedin:1000001').length,1);assert.ok(!calls.flat().includes('linkedin:1000004'));
 }finally{Date.now=realNow;}
});
