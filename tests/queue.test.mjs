import test from 'node:test';
import assert from 'node:assert/strict';
import {batchDue,pendingJobs,enqueue} from '../extension/queue.js';
import {visibleJobs} from '../extension/view.js';
const make=n=>({jobs:Array.from({length:n},(_,i)=>({id:String(i),status:'new',processing:'pending'})),tasks:[],processAfter:61000});
test('batches wait for ten or the persisted idle deadline; manual processing bypasses the wait',()=>{
  const state=make(8);assert.equal(batchDue(state,false,1000).length,0);assert.equal(batchDue(state,false,61000).length,8);assert.equal(batchDue(state,true,1000).length,8);
  state.jobs.push(...make(2).jobs);assert.equal(batchDue(state,false,1000).length,10);
  state.jobs.push(...make(4).jobs);assert.equal(batchDue(state,true,1000).length,10);
});
test('active batches are serialized, paused queues stay paused, applied and archived records are excluded',()=>{
  const state=make(10);state.autoProcess=false;assert.equal(batchDue(state,false,99999).length,0);assert.equal(batchDue(state,true,1000).length,10);
  state.tasks=[{kind:'batch',state:'running'}];assert.equal(batchDue(state,true,99999).length,0);
  state.tasks=[];state.jobs[0].status='applied';state.jobs[1].status='skipped';assert.equal(pendingJobs(state).length,8);
  const job={assessment:{verdict:'yes'}};enqueue(job);assert.equal(job.processing,undefined);
  const fresh={};enqueue(fresh);enqueue(fresh);assert.equal(fresh.processing,'pending');
});
test('date filters use date added, application stages remain independent of archive',()=>{
 const now=new Date('2026-10-23T12:00:00'),jobs=[{id:'old',title:'Designer',company:'B',status:'new',created:'2026-09-01',assessment:{verdict:'yes'}},{id:'new',title:'Designer',company:'A',status:'new',created:'2026-10-23T10:00:00'},{id:'applied',title:'Engineer',status:'applied',created:'2026-10-22'},{id:'hidden',title:'Designer',status:'new',archived_at:'2026-10-23',created:'2026-10-23'}];
 assert.deepEqual(visibleJobs(jobs,{period:'today'},now).map(j=>j.id),['new']);assert.deepEqual(visibleJobs(jobs,{status:['applied']},now).map(j=>j.id),['applied']);assert.deepEqual(visibleJobs(jobs,{sort:'match'},now).map(j=>j.id),['old','new','applied']);assert.equal(visibleJobs(jobs,{scope:'everything'},now).length,4);
});
