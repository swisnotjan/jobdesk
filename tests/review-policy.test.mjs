import test from 'node:test';
import assert from 'node:assert/strict';
import {duplicateIndex} from '../extension/duplicates.js';
import {visibleJobs} from '../extension/view.js';
import {jobPresentation,jobWarnings} from '../extension/presentation.js';
import {pendingJobs} from '../extension/queue.js';
const job=(id,extras={})=>({id,title:'Product Designer',company:'Acme',status:'new',created:'2026-10-20',url:'https://example.test/jobs/'+id,...extras});
test('confirmed barriers force low match and a red verdict banner',()=>{
 for(const kind of ['eligibility','seniority']){const j=job('a',{assessment:{verdict:'yes',headline:'A specific hiring barrier',constraints:[{kind,status:'blocked',reason:'Known restriction'}]}});assert.equal(jobPresentation(j).match,'low');assert.equal(jobWarnings(j).tone,'error');}
});
test('banner color follows the overall verdict, not the existence of an unknown',()=>{
 for(const [verdict,tone]of [['yes','success'],['maybe','warning'],['no','error']])assert.equal(jobWarnings(job('a',{assessment:{verdict,headline:'Decision and reason',constraints:[{kind:'eligibility',status:'unknown',reason:'Not stated'}]}})).tone,tone);
 assert.equal(jobWarnings(job('a')),null);
});
test('duplicate links hide in every view and global search, history wins representation',()=>{
 const jobs=[job('original',{status:'rejected',applied_at:'2026-10-19',archived_at:'2026-10-21'}),job('repost',{saved:true,assessment:{duplicate_of:'original'}})];
 assert.deepEqual([...duplicateIndex(jobs).hidden],['repost']);assert.equal(visibleJobs(jobs).length,0);assert.equal(visibleJobs(jobs,{scope:'archive'}).length,1);assert.equal(visibleJobs(jobs,{scope:'everything',query:'repost',searchEverywhere:true})[0].id,'original');assert.equal(visibleJobs(jobs,{scope:'everything',savedOnly:true}).length,1);
});
test('duplicate cycles resolve to one stable record; missing references do not hide jobs',()=>{
 const jobs=[job('b',{assessment:{duplicate_of:'a'}}),job('a',{assessment:{duplicate_of:'b'}}),job('c',{assessment:{duplicate_of:'missing'}})];assert.deepEqual(visibleJobs(jobs).map(j=>j.id),['a','c']);
});
test('similar titles and employer alone do not hide distinct roles',()=>{assert.equal(visibleJobs([job('a'),job('b',{location:'Berlin'})]).length,2);});
test('source aliases deduplicate without an AI request; records remain untouched',()=>{
 const jobs=[job('a'),job('b',{aliases:['https://example.test/jobs/a?utm_source=x']})],before=structuredClone(jobs);assert.equal(visibleJobs(jobs).length,1);assert.deepEqual(jobs,before);
});
test('known duplicates cannot enter the automatic review queue',()=>{const jobs=[job('a',{status:'applied'}),job('b',{processing:'pending',assessment:{duplicate_of:'a'}})];assert.equal(pendingJobs({jobs}).length,0);});
test('the detail traversal order can span pages and uses current filters/sort',()=>{
 const jobs=Array.from({length:13},(_,i)=>job(String(i).padStart(2,'0'),{created:'2026-10-'+String(i+1).padStart(2,'0'),assessment:{verdict:i%2?'no':'yes'}}));const ids=visibleJobs(jobs,{match:['strong'],sort:'oldest'}).map(j=>j.id);assert.deepEqual(ids,['00','02','04','06','08','10','12']);
});

test('navigation and company pages are not duplicate identity evidence',()=>{const jobs=[job('a',{aliases:['https://linkedin.com/jobs/','https://example.test/careers']}),job('b',{aliases:['https://linkedin.com/jobs/','https://example.test/careers']})];assert.equal(visibleJobs(jobs).length,2);});
