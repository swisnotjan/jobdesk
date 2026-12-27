import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,matchesRole,canonical,mergeJob,importSnapshot,csvRows,exportCsv} from '../extension/store.js';
test('role matching is configurable, word-based, and independent of the candidate profession',()=>{
  assert(matchesRole('Senior Product Designer','Product Designer, UX Designer'));
  assert(matchesRole('Senior UX / UI Designer','UX Designer'));
  assert(!matchesRole('Recruitment Specialist','UI'));
  assert(!matchesRole('Junior Software Engineer','Software Engineer','junior, intern'));
  assert(matchesRole('Старший продуктовый дизайнер','продуктовый дизайнер'));
  assert(matchesRole('Backend Software Engineer','software engineer'));
  assert(!matchesRole('Product Marketing Manager','Product Designer'));
  assert(!matchesRole('Product Designer',''));
});
test('duplicates, repost aliases, application dates and letter edits survive repeated collection',()=>{
  const s=freshState(),first=mergeJob(s,{url:'https://www.linkedin.com/jobs/view/senior-designer-123/?trk=x',title:'Senior Designer',status:'applied',applied_at:'2026-10-20',description:'Full description',letter:'Reviewed letter'}).job;
  const same=mergeJob(s,{url:'https://linkedin.com/jobs/view/123/?trackingId=x',title:'Full-time'});
  assert.equal(same.added,false);assert.equal(s.jobs.length,1);assert.equal(first.title,'Senior Designer');assert.equal(first.status,'applied');assert.equal(first.applied_at,'2026-10-20');assert.equal(first.letter,'Reviewed letter');assert.equal(first.aliases.length,2);
  assert.equal(canonical('https://spb.hh.ru/vacancy/12?from=search'),'hh:12');
  assert.notEqual(canonical('https://example.com/job?id=1'),canonical('https://example.com/job?id=2'));
});
test('legacy backup is imported idempotently, remaps aliases and semantic duplicates, and protects current edits',()=>{
  const s=freshState();const legacy={profile:'CV',letter_style:'Style',jobs:[{id:7,url:'https://hh.ru/vacancy/7',status:'applied',assessment:JSON.stringify({verdict:'yes',duplicate_of:8})},{id:8,url:'https://example.com/jobs/8',status:'seen'}],drafts:[{job_id:7,body:'Draft'}],aliases:[{job_id:7,url:'https://careers.example.com/job/7'}]};
  importSnapshot(s,legacy);importSnapshot(s,legacy);assert.equal(s.jobs.length,2);assert.equal(s.jobs[0].assessment.duplicate_of,'https://example.com/jobs/8');assert.equal(s.jobs[0].letter,'Draft');assert.equal(s.profile,'CV');
  mergeJob(s,{url:'https://careers.example.com/job/7',title:'Updated role'});assert.equal(s.jobs.length,2);s.jobs[0].letter='Reviewed';s.profile='Current CV';importSnapshot(s,legacy);assert.equal(s.jobs[0].letter,'Reviewed');assert.equal(s.profile,'Current CV');
});
test('CSV accepts quoted commas and multiline notes; spreadsheet formulas are neutralized',()=>{
  const s=freshState();mergeJob(s,{url:'https://example.com/jobs/1',company:'=IMPORTXML(secret)',title:'Design, Product',status:'applied',applied_at:'2026-10-22'});
  const rows=csvRows(exportCsv(s.jobs));assert.equal(rows[0].title,'Design, Product');assert.equal(rows[0].company,"'=IMPORTXML(secret)");assert.equal(rows[0].status,'applied');
  assert.equal(csvRows('Компания,Вакансия,Ссылка,Статус\nAcme,"Senior, Designer",https://hh.ru/vacancy/1,Отказ\n')[0].status,'rejected');
});
