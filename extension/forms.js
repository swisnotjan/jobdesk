/* Runs inside the page's isolated world. Never submits or advances a form. */
export async function formPage(mode,payload={}) {
 const preventSubmission=e=>e.preventDefault();document.addEventListener('submit',preventSubmission,true);
 try {
 const text=e=>(e?.innerText||e?.textContent||'').replace(/\s+/g,' ').trim();
 const visible=e=>!!e?.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const usable=e=>!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!e.readOnly;
 const norm=s=>String(s||'').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const delay=ms=>new Promise(r=>setTimeout(r,ms));
 const ownLabel=e=>Array.from(e.labels||[]).map(text).join(' ')||e.getAttribute('aria-label')||(e.getAttribute('aria-labelledby')||'').split(/\s+/).map(id=>text(document.getElementById(id))).join(' ').trim();
 const wrapper=e=>{
  const named=e.closest('fieldset,[role="radiogroup"],.ashby-application-form-field-entry,[class*="fieldEntry"],[class*="FieldEntry"],[data-testid="form-field"],.application-question');
  if(named)return named;
  for(let p=e.parentElement,n=0;p&&n<5;p=p.parentElement,n++)if(p.querySelector('label,legend,[class*="label"],[class*="Label"]')&&p.querySelectorAll('input:not([type="hidden"]),textarea,select,[role="combobox"]').length<12)return p;
  return e.parentElement;
 };
 const question=(e,root)=>{
  const copy=root?.cloneNode(true);
  if(copy){for(const l of copy.querySelectorAll('label'))if(l.querySelector('input[type="radio"],input[type="checkbox"]'))l.remove();for(const x of copy.querySelectorAll('input,textarea,select,button,[role="option"],[role="radio"],[role="checkbox"],svg,script,style'))x.remove();}
  const context=text(copy).slice(0,1200),label=ownLabel(e);
  return {label:label||text(root?.querySelector('legend,label,[class*="label"],[class*="Label"]'))||context||e.name||e.id||'',context,placeholder:e.getAttribute('placeholder')||'',name:e.name||'',autocomplete:e.getAttribute('autocomplete')||''};
 };
 const blocked=q=>/signature|подпис[ьи]|passport|паспорт|credit.?card|банковск|social security|\bssn\b|consent|согласие|privacy policy|terms (?:of|and)|I agree|certify|declar(?:e|ation)/i.test(q);
 const optionText=e=>ownLabel(e)||text(e.closest('label'))||text(e)||e.value||'';
 const nodes=()=>Array.from(document.querySelectorAll('input,textarea,select,[contenteditable="true"],[role="combobox"],[role="radio"],[role="checkbox"],button[aria-pressed]'));
 const assign=(e,id=crypto.randomUUID())=>{e.dataset.jobdeskField=id;return id;};
 const optionNodes=e=>{
  const ids=(e.getAttribute('aria-controls')||e.getAttribute('aria-owns')||'').split(/\s+/).filter(Boolean);
  const scopes=ids.map(id=>document.getElementById(id)).filter(Boolean);
  if(!scopes.length)scopes.push(...document.querySelectorAll('[role="listbox"]'));
  return scopes.flatMap(p=>Array.from(p.querySelectorAll('[role="option"]'))).filter(visible);
 };
 if(mode==='read'){
  const fields=[],seen=new Set();let manual=0;
  for(const e of nodes()){
   if(seen.has(e)||!usable(e))continue;
   const native=e.tagName==='INPUT',role=e.getAttribute('role'),type=e.hasAttribute('aria-pressed')?'button':['combobox','radio','checkbox'].includes(role)?role:e.type||role||e.tagName.toLowerCase();
   if(['hidden','submit','reset','image'].includes(type))continue;
   if(type==='button'&&!e.hasAttribute('aria-pressed'))continue;
   if(!visible(e)&&!(native&&['radio','checkbox'].includes(type)&&visible(e.closest('label'))))continue;
   const root=wrapper(e),q=question(e,root);
   if(['password','file'].includes(type)||blocked(q.label+' '+q.context)){manual++;continue;}
   if(e.getAttribute('role')==='combobox'&&e.querySelector('input'))continue;
   const id=assign(e,e.dataset.jobdeskField||undefined);
   let options=[],value=e.value??(e.isContentEditable?text(e):'');let fieldType=type;
   if(type==='radio'||type==='button'||type==='checkbox'&&root?.querySelectorAll('input[type="checkbox"],[role="checkbox"]').length>1){
    const selector=type==='radio'?'input[type="radio"],[role="radio"]':type==='button'?'button[aria-pressed]':'input[type="checkbox"],[role="checkbox"]';
    let group=Array.from(root.querySelectorAll(selector)).filter(usable);
    if(type==='radio'&&e.name)group=nodes().filter(n=>n.type==='radio'&&n.name===e.name&&n.form===e.form);
    if(!group.length)group=[e];
    options=group.map((n,i)=>{seen.add(n);assign(n,id);n.dataset.jobdeskOption=String(i);return {value:String(i),text:optionText(n)};});
    const selected=group.flatMap((n,i)=>n.checked||n.getAttribute('aria-checked')==='true'||n.getAttribute('aria-pressed')==='true'?[String(i)]:[]);
    fieldType=type==='checkbox'?'multichoice':'choice';value=fieldType==='multichoice'?JSON.stringify(selected):selected[0]||'';
    q.label=text(root.querySelector('legend'))||q.context||q.label;
   }else if(e.tagName==='SELECT')options=Array.from(e.options).filter(o=>!o.disabled&&o.value!=='').map(o=>({value:o.value,text:o.text}));
   else if(type==='checkbox'){value=e.checked||e.getAttribute('aria-checked')==='true'?'true':'false';options=[{value:'true',text:q.label},{value:'false',text:'No'}];}
   else if(type==='combobox'||e.getAttribute('role')==='combobox'||e.getAttribute('aria-autocomplete')){
    fieldType='combobox';
    if(!String(value).trim()){
     e.click();await delay(100);options=optionNodes(e).map(o=>({value:text(o),text:text(o)}));
     e.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));e.blur();
    }
   }
   fields.push({id,...q,type:fieldType,required:e.required||e.getAttribute('aria-required')==='true'||/\*/.test(q.label),value:String(value),options});
  }
  return {url:location.href,title:document.title,fields,manual,version:2};
 }
 if(location.href!==payload.page_url)return {error:'0 filled · The page changed. Click Fill fields again.',filled:0,skipped:0};
 let filled=0,skipped=0;const reasons={},skip=r=>{skipped++;reasons[r]=(reasons[r]||0)+1;};
 const setValue=(e,v)=>{
  if(e.isContentEditable)e.textContent=v;
  else{const proto=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,v);}
  e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));
 };
 for(const a of payload.answers||[]){
  const f=payload.fields?.find(f=>f.id===a.field_id),els=Array.from(document.querySelectorAll(`[data-jobdesk-field="${CSS.escape(a.field_id)}"]`)),e=els[0];
  if(!e||!f||!usable(e)){skip('unavailable');continue;}
  if(blocked(f.label+' '+(f.context||''))||['password','file'].includes(e.type)){skip('require manual input');continue;}
  const answer=String(a.answer??'').trim();if(!answer){skip('need your answer');continue;}
  if(['choice','multichoice'].includes(f.type)){
   let values;try{values=f.type==='multichoice'?JSON.parse(answer):[answer];}catch{skip('no matching option');continue;}
   if(!Array.isArray(values)||values.some(v=>!f.options.some(o=>o.value===String(v)))){skip('no matching option');continue;}
   const selected=els.filter(n=>n.checked||n.getAttribute('aria-checked')==='true'||n.getAttribute('aria-pressed')==='true');
   if(selected.length&&!selected.every(n=>n.dataset.jobdeskWritten==='true')){skip('already completed');continue;}
   for(const n of els){const want=values.includes(n.dataset.jobdeskOption),on=n.checked||n.getAttribute('aria-checked')==='true'||n.getAttribute('aria-pressed')==='true';if(want!==!!on&&(want||f.type==='multichoice'))n.click();if(want)n.dataset.jobdeskWritten='true';}
   const ok=els.every(n=>!!(n.checked||n.getAttribute('aria-checked')==='true'||n.getAttribute('aria-pressed')==='true')===values.includes(n.dataset.jobdeskOption));if(ok)filled++;else skip('not accepted by the form');continue;
  }
  if(f.type==='checkbox'){
   const on=e.checked||e.getAttribute('aria-checked')==='true';if(on&&e.dataset.jobdeskWritten!=='true'){skip('already completed');continue;}
   if(!['true','false'].includes(answer)){skip('no matching option');continue;}
   if(!!on!==(answer==='true'))e.click();e.dataset.jobdeskWritten='true';filled++;continue;
  }
  if(!visible(e)){skip('unavailable');continue;}
  const before=String(e.value??(e.isContentEditable?text(e):''));
  if(before.trim()&&before!==e.dataset.jobdeskWritten){skip('already completed');continue;}
  if(e.tagName==='SELECT'&&!Array.from(e.options).some(o=>o.value===answer&&!o.disabled)){skip('no matching option');continue;}
  if(f.type==='combobox'){
   e.focus();e.click();if(!f.options.length)setValue(e,answer);
   let target;for(let attempt=0;attempt<25&&!target;attempt++){await delay(100);const choices=optionNodes(e);target=choices.find(o=>norm(text(o))===norm(answer));if(!target)target=choices.find(o=>norm(text(o)).startsWith(norm(answer)+' ')||norm(answer).startsWith(norm(text(o))+' '));}
   if(!target){skip('no matching option');e.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));continue;}
   target.click();await delay(60);e.dataset.jobdeskWritten=String(e.value??text(e));filled++;continue;
  }
  setValue(e,answer);e.dispatchEvent(new Event('blur',{bubbles:true}));
  if(String(e.value??(e.isContentEditable?text(e):''))===answer){e.dataset.jobdeskWritten=answer;filled++;}else skip('not accepted by the form');
 }
 return {filled,skipped,reasons};
 }finally{document.removeEventListener('submit',preventSubmission,true);}
}

// Form structure excludes volatile DOM IDs and current values; answers are rebound after reload.
export const formShape=fields=>JSON.stringify((fields||[]).map(({label,context,type,name,required,options})=>({label,context,type,name,required,options})));
export function rebindAnswers(prepared,fields){
 if(formShape(prepared?.fields)!==formShape(fields))return null;
 const ids=new Map(prepared.fields.map((f,i)=>[f.id,fields[i].id]));
 return {...prepared,fields,answers:prepared.answers.map(a=>({...a,field_id:ids.get(a.field_id)})).filter(a=>a.field_id)};
}
