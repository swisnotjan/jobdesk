import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {reviewParagraph} from '../extension/ui.js';
import {visibleJobs} from '../extension/view.js';
import {reviewParagraphs} from '../extension/presentation.js';
test('only explicit emphasis becomes markup; job HTML stays inert text',()=>{
 const {document}=parseHTML('<html></html>');globalThis.document=document;
 const p=reviewParagraph('Show **the key case**. <img src=x onerror=alert(1)>');
 assert.equal(p.querySelector('strong').textContent,'the key case');assert.equal(p.querySelector('img'),null);assert.ok(p.textContent.includes('<img'));
});
test('free prose and old records both render without fixed section headings',()=>{
 assert.deepEqual(reviewParagraphs({analysis:'One **point**.\n\nAnother.'}),['One **point**.','Another.']);
 assert.deepEqual(reviewParagraphs({summary:'Company',reason:'Fit',risk:'Condition'}),['Company','Fit','Condition']);
 assert.equal(reviewParagraphs({analysis:'A\n\nB\n\nC\n\nD'}).length,4);
});

test('phrase search ignores inline emphasis markers',()=>{const jobs=[{id:'one',status:'new',created:'2026-11-12',assessment:{verdict:'yes',analysis:'A useful **product designer** role.'}}];assert.equal(visibleJobs(jobs,{query:'useful product designer'}).length,1);});

test('emphasizing a whole paragraph never turns every sentence bold',()=>{const {document}=parseHTML('<html></html>');globalThis.document=document;const p=reviewParagraph('**Decisive reason. Supporting explanation stays readable.**');assert.equal(p.querySelector('strong'),null);assert.equal(p.textContent,'Decisive reason. Supporting explanation stays readable.');});

test('single newline paragraphs remain separate',()=>assert.deepEqual(reviewParagraphs({analysis:'One.\nTwo.\nThree.'}),['One.','Two.','Three.']));

test('literal escaped newlines in saved reviews are paragraph boundaries',()=>assert.deepEqual(reviewParagraphs({analysis:String.raw`One.\n\nTwo.\n\nThree.\n\nFour.`}),['One.','Two.','Three.','Four.']));

test('meaningful conditions retain emphasis beyond three words',()=>{const {document}=parseHTML('<html></html>');globalThis.document=document;assert.equal(reviewParagraph('Нужно **три дня в офисе**.').querySelector('strong').textContent,'три дня в офисе');});
