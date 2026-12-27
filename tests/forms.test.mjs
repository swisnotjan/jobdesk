import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {webcrypto} from 'node:crypto';
const source=(await readFile(new URL('../extension/forms.js',import.meta.url),'utf8')).replaceAll('export ','');
function fixture(html){
 const {document,window}=parseHTML(`<html><body><form>${html}</form></body></html>`);
 Object.defineProperty(window.HTMLElement.prototype,'getClientRects',{value(){return this.hidden?[]:[{}];},configurable:true});
 Object.defineProperty(window.HTMLInputElement.prototype,'labels',{get(){return [...document.querySelectorAll('label')].filter(l=>l.htmlFor===this.id||l.getAttribute('for')===this.id||l.contains(this));},configurable:true});
 for(const e of document.querySelectorAll('input')){
  e.click=()=>{if(e.type==='radio'){for(const n of document.querySelectorAll('input[type="radio"]'))if(n.name===e.name)n.checked=false;e.checked=true;}else if(e.type==='checkbox')e.checked=!e.checked;};
 }
 for(const b of document.querySelectorAll('button[aria-pressed]'))b.click=()=>{for(const n of b.parentElement.querySelectorAll('button'))n.setAttribute('aria-pressed',String(n===b));};
 const ctx=vm.createContext({document,location:{href:'https://example.test/apply'},crypto:webcrypto,getComputedStyle:()=>({visibility:'visible'}),setTimeout:fn=>{queueMicrotask(fn);},Event:window.Event,KeyboardEvent:window.Event,CSS:{escape:s=>s},HTMLInputElement:window.HTMLInputElement,HTMLTextAreaElement:window.HTMLTextAreaElement,HTMLSelectElement:window.HTMLSelectElement});
 vm.runInContext(source,ctx);
 return {document,run:(mode,p={})=>vm.runInContext(`formPage(${JSON.stringify(mode)},${JSON.stringify(p)})`,ctx),rebind:(p,f)=>vm.runInContext(`rebindAnswers(${JSON.stringify(p)},${JSON.stringify(f)})`,ctx)};
}
const input='<div class="ashby-application-form-field-entry"><label for="name">Name</label><input id="name"></div>';
const salary='<div class="ashby-application-form-field-entry"><label for="salary">Salary Expectations</label><p>Gross annual salary and currency</p><input id="salary" placeholder="Type here..."></div>';
const prepared=(data,answers)=>({page_url:data.url,fields:data.fields,answers:answers.map((answer,i)=>({field_id:data.fields[i].id,answer,needs_input:false}))});
test('question context labels salary correctly, without copying adjacent name question',async()=>{
 const f=fixture(input+salary),r=await f.run('read');assert.equal(r.fields.length,2);assert.equal(r.fields[1].label,'Salary Expectations');assert.match(r.fields[1].context,/Gross annual/);assert.doesNotMatch(r.fields[0].context,/Salary/);
});
test('fills text, preserves manual edits, repeats after clearing',async()=>{
 const f=fixture(input+salary),r=await f.run('read'),p=prepared(r,['Alex','95000 GBP']);assert.equal((await f.run('fill',p)).filled,2);f.document.querySelector('#name').value='My edit';assert.equal((await f.run('fill',p)).reasons['already completed'],1);f.document.querySelector('#name').value='';assert.equal((await f.run('fill',p)).filled,2);
});
test('reload rebinds cached answers to fresh IDs, same URL new step rejects cache',async()=>{
 const f=fixture(input+salary),r=await f.run('read'),p=prepared(r,['Alex','95000 GBP']);const next=fixture(input+salary),live=await next.run('read'),bound=next.rebind(p,live.fields);assert.notEqual(r.fields[0].id,live.fields[0].id);assert.equal((await next.run('fill',bound)).filled,2);const step=await fixture(salary).run('read');assert.equal(f.rebind(p,step.fields),null);
});
test('native radio group and custom yes/no buttons expose choices and fill by option value',async()=>{
 const f=fixture('<fieldset><legend>Notice period</legend><label><input type="radio" name="notice" value="a">Immediately</label><label><input type="radio" name="notice" value="b">One month</label></fieldset><div class="ashby-application-form-field-entry"><label>Working model</label><p>Office 4 days a week?</p><button type="button" aria-pressed="false">Yes</button><button type="button" aria-pressed="false">No</button></div>');const r=await f.run('read');assert.equal(r.fields.length,2);assert.equal(r.fields[0].type,'choice');assert.equal(r.fields[0].options[0].text,'Immediately');const result=await f.run('fill',prepared(r,['0','0']));assert.equal(result.filled,2);assert.equal(f.document.querySelector('input').checked,true);assert.equal(f.document.querySelector('button').getAttribute('aria-pressed'),'true');
});
test('ordinary checkbox fills, consent and passwords stay untouched',async()=>{
 const f=fixture('<div><label><input type="checkbox">Available for travel</label></div><div><label><input type="checkbox">I agree to terms and conditions</label></div><div><label>Password<input type="password"></label></div>');const r=await f.run('read');assert.equal(r.fields.length,1);assert.equal(r.manual,2);assert.equal((await f.run('fill',prepared(r,['true']))).filled,1);assert.ok(!f.document.querySelectorAll('input')[1].checked);
});
test('multichoice selects only supplied values and rejects invalid choices',async()=>{
 const f=fixture('<fieldset><legend>Tools</legend><label><input type="checkbox">Figma</label><label><input type="checkbox">Framer</label></fieldset>');const r=await f.run('read');assert.equal(r.fields[0].type,'multichoice');assert.equal((await f.run('fill',prepared(r,['["0","1"]']))).filled,1);assert.equal((await f.run('fill',prepared(r,['["9"]']))).reasons['no matching option'],1);
});
test('does not treat nonempty uncertain draft as an unfillable field',async()=>{
 const f=fixture(salary),r=await f.run('read'),p=prepared(r,['95000 GBP']);p.answers[0].needs_input=true;assert.equal((await f.run('fill',p)).filled,1);
});
test('a page transition cancels writes',async()=>{
 const f=fixture(input),r=await f.run('read'),p=prepared(r,['Alex']);p.page_url+='?step=2';assert.match((await f.run('fill',p)).error,/page changed/);assert.equal(f.document.querySelector('input').value,'');
});
test('native select uses option values rather than labels',async()=>{
 const f=fixture('<div><label for="level">Level</label><select id="level"><option value="">Choose</option><option value="senior-id">Senior</option></select></div>');
 const e=f.document.querySelector('select'),proto=Object.getPrototypeOf(e);Object.defineProperty(proto,'value',{get(){return this.querySelector('option[selected]')?.value||'';},set(v){for(const o of this.options)o.toggleAttribute('selected',o.value===v);},configurable:true});
 const r=await f.run('read');assert.equal((await f.run('fill',prepared(r,['Senior']))).reasons['no matching option'],1);assert.equal((await f.run('fill',prepared(r,['senior-id']))).filled,1);assert.equal(e.value,'senior-id');
});
test('searchable combobox commits an option, not just its search text',async()=>{
 const f=fixture('<div><label for="city">Current location</label><input id="city" role="combobox" aria-controls="cities"><div id="cities" role="listbox"><div role="option">Russia</div></div></div>');
 const e=f.document.querySelector('input');e.focus=()=>{};e.blur=()=>{};f.document.querySelector('[role="option"]').click=()=>{e.value='Russia';};
 const r=await f.run('read');assert.equal(r.fields[0].type,'combobox');assert.equal((await f.run('fill',prepared(r,['Russia']))).filled,1);assert.equal(e.value,'Russia');
});

test('choice buttons with default submit type remain choice controls, never submit actions',async()=>{
 const f=fixture('<div class="ashby-application-form-field-entry"><label>Working Model</label><button aria-pressed="false">Yes</button><button aria-pressed="false">No</button></div>');for(const b of f.document.querySelectorAll('button'))Object.defineProperty(b,'type',{value:'submit'});const r=await f.run('read');assert.equal(r.fields.length,1);assert.equal(r.fields[0].type,'choice');assert.equal((await f.run('fill',prepared(r,['0']))).filled,1);
});
