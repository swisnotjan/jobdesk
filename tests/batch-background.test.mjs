import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState} from '../extension/store.js';

test('the worker persists an 8-job timer, submits ten in one task, and keeps a failed helper queue retryable',async()=>{
  let stored={...freshState(),legacyImported:true,profile:'CV',processAfter:Date.now()+60000,jobs:Array.from({length:8},(_,i)=>({id:'https://example.com/jobs/'+i,url:'https://example.com/jobs/'+i,title:'Engineer',status:'new',processing:'pending'}))},listener,alarm,alarmListener,fail=false;
  const requests=[];let sentJobs=[],tid=0;
  const db={transaction(){const tx={};tx.objectStore=()=>({get(){const r={};queueMicrotask(()=>{r.result=structuredClone(stored);r.onsuccess();});return r;},put(v){stored=structuredClone(v);queueMicrotask(()=>tx.oncomplete());}});return tx;}};
  globalThis.indexedDB={open(){const r={};queueMicrotask(()=>{r.result=db;r.onsuccess();});return r;}};
  const nativePort=()=>{let receive;return {onMessage:{addListener:fn=>receive=fn},onDisconnect:{addListener:()=>{}},disconnect(){},postMessage(){queueMicrotask(()=>receive({value:{base:'http://helper',token:'test',health:{authenticated:true}}}));}};};
  globalThis.chrome={sidePanel:{setPanelBehavior:async()=>{}},alarms:{create:(name,opts)=>alarm={name,...opts},onAlarm:{addListener:fn=>alarmListener=fn}},runtime:{id:'batch-test',connectNative:nativePort,getURL:p=>'extension://batch/'+p,sendMessage:async()=>{},getPlatformInfo:async()=>{},onMessage:{addListener:fn=>listener=fn}},tabs:{get:async()=>({url:'https://example.com/careers/'})},scripting:{executeScript:async()=>[{result:{url:'https://example.com/careers/',items:[8,9].map(i=>({url:'https://example.com/jobs/'+i,title:'Engineer'})),scope:'current-page'}}]}};
  globalThis.fetch=async(url,opts)=>{
    if(url.startsWith('extension://'))return {ok:true,json:async()=>({base:'http://helper',token:'test'})};
    requests.push({url,body:opts?.body&&JSON.parse(opts.body)});
    if(url.endsWith('/assist')){if(fail)throw Error('offline');sentJobs=JSON.parse(opts.body).jobs;return {ok:true,json:async()=>({task:++tid})};}
    return {ok:true,json:async()=>({state:'done',result:JSON.stringify({jobs:sentJobs.map(j=>({id:j.id,description:'Read description',assessment:{verdict:'yes',summary:'Work',reason:'Fit',risk:'',duplicate_of:null}}))})})};
  };
  await import('../extension/background.js?batch-integration');
  const send=msg=>new Promise(resolve=>listener(msg,{id:'batch-test'},resolve));
  await send({type:'state'});await new Promise(r=>setTimeout(r,10));
  assert.equal(requests.length,0);assert.equal(alarm.name,'process-jobs');assert.ok(alarm.when>Date.now());assert.equal(typeof alarmListener,'function');
  await send({type:'collect',tabId:7,roles:'Engineer'});
  for(let i=0;i<100&&stored.jobs.filter(j=>j.assessment).length!==10;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(requests.filter(r=>r.url.endsWith('/assist')).length,1);assert.equal(sentJobs.length,10);assert.equal(stored.jobs.filter(j=>j.assessment).length,10);assert.equal(stored.tasks[0].state,'done');
  for(let i=10;i<22;i++)await send({type:'add',url:'https://example.com/jobs/'+i,title:'Engineer'});
  await send({type:'process'});
  for(let i=0;i<200&&stored.jobs.filter(j=>j.assessment).length!==22;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(stored.jobs.filter(j=>j.assessment).length,22);assert.equal(requests.filter(r=>r.url.endsWith('/assist')).length,3);
  fail=true;await send({type:'add',url:'https://example.com/jobs/extra',title:'Engineer'});const r=await send({type:'process'});
  assert.ok(r.error);assert.equal(stored.jobs.at(-1).processing,'failed');assert.ok(stored.queueError);assert.equal(stored.forceDrain,false);
});
