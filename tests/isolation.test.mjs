import test from 'node:test';
import assert from 'node:assert/strict';
test('test workspace opens a separate empty database and cannot reach the personal helper or import history',async()=>{
 let listener;const names=[],requests=[],databases=new Map();
 globalThis.indexedDB={open(name){names.push(name);const r={};queueMicrotask(()=>{let stored=databases.get(name);const db={createObjectStore(){},transaction(){const tx={};tx.objectStore=()=>({get(){const q={};queueMicrotask(()=>{q.result=stored;q.onsuccess();});return q;},put(v){stored=structuredClone(v);databases.set(name,stored);queueMicrotask(()=>tx.oncomplete());}});return tx;}};r.result=db;r.onupgradeneeded?.();r.onsuccess();});return r;}};
 globalThis.fetch=async url=>{requests.push(url);return url.endsWith('/local.json')?{ok:true,json:async()=>({mode:'test',base:'http://personal-helper',token:'private'})}:{ok:false};};
 globalThis.chrome={alarms:{create(){},onAlarm:{addListener(){}}},sidePanel:{setPanelBehavior:async()=>{}},runtime:{id:'test',getURL:p=>'extension://test/'+p,sendMessage:async()=>{},onMessage:{addListener:f=>listener=f}}};
 await import('../extension/background.js');const send=msg=>new Promise(resolve=>listener(msg,{id:'test'},resolve));
 const {value}=await send({type:'state'});assert.equal(value.testMode,true);assert.equal(value.jobs.length,0);assert.equal(value.profile,'');assert.equal(value.helperConfigured,false);assert.deepEqual(names,['jobdesk-test']);
 assert.match((await send({type:'migrate'})).error,/disconnected/);assert.match((await send({type:'helper'})).error,/disconnected/);
 assert.ok(requests.every(url=>url.startsWith('extension://test/')));
});
