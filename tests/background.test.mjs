import test from 'node:test';
import assert from 'node:assert/strict';

test('a clean install collects and persists without a helper, opens no tabs and uses no AI endpoint',async()=>{
  let stored,listener;const requests=[],injections=[];
  const db={createObjectStore(){},transaction(){const tx={};tx.objectStore=()=>({get(){const r={};queueMicrotask(()=>{r.result=structuredClone(stored);r.onsuccess();});return r;},put(value){stored=structuredClone(value);queueMicrotask(()=>tx.oncomplete());}});return tx;}};
  globalThis.indexedDB={open(){const r={};queueMicrotask(()=>{r.result=db;r.onupgradeneeded?.();r.onsuccess();});return r;}};
  globalThis.fetch=async url=>{requests.push(url);return {ok:false};};
  globalThis.chrome={alarms:{create(){},onAlarm:{addListener(){}}},sidePanel:{setPanelBehavior:async()=>{}},runtime:{id:'test',getURL:p=>'extension://test/'+p,sendMessage:async()=>{},onMessage:{addListener:fn=>listener=fn}},tabs:{get:async id=>{assert.equal(id,7);return {url:'https://example.com/careers/'};}},scripting:{executeScript:async injection=>{if(!injection.func.name)return [{result:{ok:true}}];injections.push(injection);assert.equal(injection.target.tabId,7);assert.equal(injection.func.name,'collectPage');return [{result:{url:'https://example.com/careers/',items:[{url:'https://example.com/jobs/1',title:'Software Engineer'}],scope:'current-page'}}];}}};
  await import('../extension/background.js');
  const send=msg=>new Promise(resolve=>listener(msg,{id:'test'},resolve));
  let r=await send({type:'state'});assert.equal(r.value.jobs.length,0);assert.equal(r.value.profile,'');assert.equal(r.value.helperConfigured,false);
  r=await send({type:'collect',tabId:7,roles:'Software Engineer'});assert.equal(r.value.added,1);
  r=await send({type:'collect',tabId:7,roles:'Software Engineer'});assert.equal(r.value.added,0);
  r=await send({type:'state'});assert.equal(r.value.jobs.length,1);assert.equal(r.value.tasks.length,0);assert.equal(r.value.jobs[0].title,'Software Engineer');assert.equal(stored.jobs.length,1);
  assert.equal(injections.length,2);assert.deepEqual(requests,['extension://test/local.json']);
  assert.equal(chrome.tabs.create,undefined);
});
