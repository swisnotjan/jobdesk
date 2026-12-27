import {createDemo} from './demo.js';
import {node,icon,button,systemNotice,fileRow,jobChips,jobMarks,matchMark,addedLabel,companyLine,setActionRunner,reviewParagraph} from './ui.js';
import {letterText,jobFacts} from './application.js';
import {jobPresentation,statusNames,stageIcons,notRatedReason,jobWarnings,reviewParagraphs} from './presentation.js';
import {readPage} from './browser.js';
import {formPage,rebindAnswers} from './forms.js';
import {duplicateIndex} from './duplicates.js';
import {visibleJobs,applicationStates} from './view.js';
import {pendingJobs,unprocessedJobs} from './queue.js';
const demo=new URLSearchParams(location.search).has('demo')?createDemo(new URLSearchParams(location.search).get('demo')):null;
const $=id=>document.getElementById(id),extension=!demo&&!!globalThis.chrome?.runtime?.id;
const names=statusNames,PAGE_SIZE=10;
const filterDefaults={scope:'all',savedOnly:false,statusFilter:[],matchFilter:[],period:'all',sort:'newest',searchEverywhere:false};
const filters=structuredClone(filterDefaults);const resetFilters=()=>Object.assign(filters,structuredClone(filterDefaults));const changedFilters=()=>Object.keys(filterDefaults).filter(k=>JSON.stringify(filters[k])!==JSON.stringify(filterDefaults[k]));
let selectionMode=false,selectedJobs=new Set(),selectionOrder=[],pageJobIds=[],bulkBusy=false,togglingProcessing=false,preparingScrape=false,stoppingScrape=false;
let captureDraft=null,state,currentJob=null,view='jobs',page=0,refreshing=false,refreshAgain=false,answerSignature='',letterTimer,letterEditorJob=null,messageTimer,busy=false,settingsReturn='jobs',listScroll=0,profileFiles=[],draftRequests=new Set(),settingsTimer,settingsWriting=Promise.resolve(),helperConnected=false,helperSetup=false,helperSignIn=false;
let detailOrder=[],navigatingJobs=false;
const current=()=>state?.jobs.find(j=>j.id===currentJob);
let letterDirty=false,letterSaving=Promise.resolve(),letterSaveError='',letterPending=new Set(),letterLocalErrors=new Map();
const actionIcons={undoLetter:'undo-2',viewDescription:'file-text',bulkArchive:'archive',collect:'scan-search',openJob:'external-link',copyLetter:'copy',letterPdf:'file-down',fill:'text-cursor-input',markApplied:'check',backup:'hard-drive-download',capture:'file-search',retryJob:'rotate-ccw',saveJob:'bookmark',hideJob:'archive'};
function actionLabel(id,text){if(!$(id))return;$(id).replaceChildren(...(actionIcons[id]?[icon(actionIcons[id])]:[]),node('span',text));}

async function resumeReview(){await api('automation',{enabled:true});await refresh();}
async function retryReview(id=currentJob){await api('review-job',{id});await refresh();}
function coverLetterFilename(job){
 const profile=state.profile_files?.map(f=>f.text).join('\n')||state.profile||'';
 const heading=profile.match(/^#\s+([^\n]+)$/m)?.[1]?.trim();
 const first=profile.split('\n').map(x=>x.trim()).find(Boolean)?.replace(/^#+\s*/, '');
 const candidate=heading||first;
 const name=candidate&&candidate.length<=70&&!/[:@/]|https|instructions|preferences/i.test(candidate)?candidate:'';
 return [name,job?.company,'Cover letter'].filter(Boolean).join(' - ').replace(/[\x00-\x1f/\\:*?"<>|]/g,'').toLocaleLowerCase().replace(/\s+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,170)+'.pdf';
}
function readableError(value){const text=String(value||'Something went wrong.');if(/[а-яё]/i.test(text)){console.warn(text);return 'Could not complete this action. Check the helper connection in Settings, or read the job description from its original page.';}return text;}
function message(text,error=false,action=null){
 const toast=$('message');toast.querySelector('.toastClose')?.remove();systemNotice(toast,readableError(text),error?'error':'success',action);
 toast.classList.add('toast');const close=button('',()=>{toast.hidden=true;},'btn toastClose');close.dataset.variant='ghost';close.dataset.size='icon-xs';close.append(icon('x'));close.setAttribute('aria-label','Dismiss notification');toast.append(close);clearTimeout(messageTimer);
 const dismiss=()=>{messageTimer=setTimeout(()=>{toast.hidden=true;},error?6000:action?6000:3000);};toast.onpointerenter=()=>clearTimeout(messageTimer);toast.onpointerleave=dismiss;toast.onfocusin=()=>clearTimeout(messageTimer);toast.onfocusout=e=>{if(!toast.contains(e.relatedTarget))dismiss();};dismiss();
}
async function guard(fn,b){if(b)b.disabled=true;try{return await fn();}catch(e){message(e.message,true);}finally{if(b){b.disabled=false;if(['fill','prepare','makeLetter','markApplied'].includes(b.id)&&view==='apply')renderDetail();if(['collect','process'].includes(b.id))renderQueue();}}}
function link(text,url){const a=node('a',text);try{if(!/^https?:$/.test(new URL(url).protocol))return a;a.href=url;a.target='_blank';a.rel='noopener noreferrer';}catch{}return a;}
async function api(type,values={}){if(demo)return demo.request(type,values);if(!extension)throw Error('Open the Jobdesk browser extension.');const r=await chrome.runtime.sendMessage({type,...values});if(r?.error)throw Error(readableError(r.error));return r?.value;}
async function update(values,id=currentJob){await api('update',{id,values});await refresh();}
async function activeTab(requestAccess=true){
 if(demo)throw Error('Preview only. No browser pages are read.');
 const query=()=>chrome.tabs.query({active:true,lastFocusedWindow:true});let [tab]=await query();
 if(tab&&!tab.url){
  if(!requestAccess)throw Error('Page access is not available.');
  if(!await chrome.permissions.request({permissions:['tabs']}))throw Error('Allow tab access to read the open page, then try again.');
  [tab]=await query();
 }
 if(!tab||!/^https?:/.test(tab.url||''))throw Error('Open a job or application website in the active browser tab.');return tab;
}
async function permission(tab){try{await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>true});return;}catch{}if(!await chrome.permissions.request({origins:[new URL(tab.url).origin+'/*']}))throw Error('Access to this page was not granted.');}
async function execute(tab,func,args=[]){const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func,args});if(!result)throw Error('This page returned no data. Try reloading it.');return result;}
async function openUrl(url){const tab=await activeTab(false).catch(()=>null);if(tab?.url!==url)await chrome.tabs.create({url});}
function setView(next){
 closeContext();
  if(view==='jobs'&&next!=='jobs')listScroll=$('contentScroll').scrollTop;
  document.querySelectorAll('.more[open]').forEach(m=>m.open=false);view=next;
  $('jobsTop').hidden=next!=='jobs';setFiltersOpen(false);$('settings').hidden=next!=='settings';$('listView').hidden=next!=='jobs';$('detailView').hidden=next!=='apply';
  $('jobsFooter').hidden=next!=='jobs';$('applyFooter').hidden=next!=='apply'||!current();
  $('backButton').hidden=next==='jobs';$('backButton').setAttribute('aria-label',next==='settings'&&settingsReturn==='apply'?'Back to application':'Back to jobs');$('backButton').title=$('backButton').getAttribute('aria-label');
  $('headerTitle').textContent=next==='jobs'?'Jobs':next==='settings'?'Settings':'Application';
  $('settingsButton').hidden=next==='settings';$('detailNavigation').hidden=next!=='apply';
  if(next==='jobs')renderJobs();if(next==='apply')renderDetail();
  $('contentScroll').scrollTo(0,next==='jobs'?listScroll:0);
}
async function ensureDraft(){
  const j=current();if(view!=='apply'||state.codexDisconnected||state.autoProcess===false||!j?.assessment||!j||letterDirty||letterPending.has(j.id)||j.autoLetterError||j.letter_candidate||j.letter?.trim()||!state.profile?.trim()||!helperConnected||!j.description||j.description.length<100||j.processing==='processing'||j.method==='demo')return;
  if(state.tasks.some(t=>t.job_id===j.id&&t.kind==='letter'&&['queued','running'].includes(t.state)))return;
  const key=j.id+'|'+state.profile+'|'+j.description;if(draftRequests.has(key))return;draftRequests.add(key);
  letterPending.add(j.id);renderLetter(j);try{await api('assist',{id:j.id,kind:'letter',automatic:true});await refresh();}catch(e){if(currentJob===j.id)letterLocalErrors.set(j.id,readableError(e.message));}finally{letterPending.delete(j.id);if(view==='apply'&&currentJob===j.id)renderDetail();}
}
async function openDetail(j){const duplicates=duplicateIndex(state.jobs);j=state.jobs.find(x=>x.id===duplicates.representative.get(j.id))||j;if(view==='jobs')detailOrder=filteredJobs().map(x=>x.id);if(!detailOrder.includes(j.id))detailOrder=[j.id];await saveLetter();currentJob=j.id;letterEditorJob=j.id;answerSignature='';if(!demo)await chrome.storage.local.set({currentJob});letterDirty=false;letterSaveError='';$('letterBody').value=letterText(j.letter);$('letterSaved').textContent='';$('description').value=j.description||'';$('notes').value=j.notes||'';$('researchResult').replaceChildren();$('answersPane').open=false;setView('apply');}
function renderJobNavigation(){
 const hidden=duplicateIndex(state.jobs).hidden,existing=new Set(state.jobs.map(j=>j.id));detailOrder=detailOrder.filter(id=>existing.has(id)&&!hidden.has(id));
 const index=detailOrder.indexOf(currentJob);$('detailNavigation').hidden=view!=='apply'||index<0;
 $('detailPosition').textContent=index>=0?`${index+1} / ${detailOrder.length}`:'';
 $('previousJob').disabled=navigatingJobs||index<=0;$('nextJob').disabled=navigatingJobs||index<0||index>=detailOrder.length-1;
 for(const [key,offset]of [['previousJob',-1],['nextJob',1]]){const target=state.jobs.find(j=>j.id===detailOrder[index+offset]);$(key).title=target?.title|| (offset<0?'Previous job':'Next job');}
}
async function navigateJob(offset){if(navigatingJobs)return;const index=detailOrder.indexOf(currentJob),target=state.jobs.find(j=>j.id===detailOrder[index+offset]);if(!target)return;navigatingJobs=true;renderJobNavigation();try{await openDetail(target);const targetPage=Math.floor((index+offset)/PAGE_SIZE);if(page!==targetPage){page=targetPage;listScroll=0;}}finally{navigatingJobs=false;renderJobNavigation();}}

async function refresh(){if(refreshing){refreshAgain=true;return;}refreshing=true;try{state=await api('state');if(view==='jobs'){renderJobs();if(!$('jobFilters').hidden)renderFilters();}if(view==='apply')renderDetail();renderQueue();}catch(e){message(e.message,true);}finally{refreshing=false;if(refreshAgain){refreshAgain=false;refresh();}}}
function filteredJobs(){return visibleJobs(state.jobs,{query:$('search').value,scope:filters.scope,savedOnly:filters.savedOnly,searchEverywhere:filters.searchEverywhere,status:filters.statusFilter,period:filters.period,sort:filters.sort,match:filters.matchFilter});}
function selectable(job){return !!job.id;}
function exitSelection(){closeContext();selectionMode=false;selectedJobs.clear();selectionOrder=[];renderJobs();}
function toggleSelected(id){if(bulkBusy)return;closeContext();if(selectedJobs.has(id))selectedJobs.delete(id);else selectedJobs.add(id);renderJobs();}
function startSelection(job){if(bulkBusy)return;selectionOrder=filteredJobs().map(j=>j.id);selectionMode=true;selectedJobs.add(job.id);renderJobs();$('jobs').querySelector('input:checked')?.focus();}
let contextMenu=null,contextOwner=null;
function closeContext(){$('bulkStatus')?.setAttribute('aria-expanded','false');contextMenu?.remove();contextMenu=null;contextOwner?.focus({preventScroll:true});contextOwner=null;}
function statusSubmenu(job){
 const wrap=node('details',undefined,'statusSubmenu'),trigger=node('summary',undefined,'menuItem');trigger.setAttribute('aria-label','Change status');trigger.append(icon('list-checks'),node('span','Change status'),icon('chevron-right'));wrap.append(trigger);
 const choices=node('div',undefined,'statusChoices');choices.setAttribute('role','menu');choices.setAttribute('aria-label','Change status');
 for(const [value,label] of Object.entries(statusNames)){const b=button('',()=>changeJobStatuses([job.id],value),'menuItem');b.dataset.stage=value;b.setAttribute('role','menuitemradio');b.setAttribute('aria-checked',String(value===job.status));b.append(icon(stageIcons[value]),node('span',label));if(value===job.status)b.append(icon('check'));choices.append(b);}wrap.append(choices);return wrap;
}
function resetList(){selectionMode=false;selectedJobs.clear();selectionOrder=[];page=0;renderJobs();}
function setFiltersOpen(open){
 if(open){closeContext();renderFilters();}
 $('jobFilters').hidden=!open;$('filterBackdrop').hidden=!open;$('toggleFilters').setAttribute('aria-expanded',String(open));$('toggleFilters').setAttribute('aria-label',open?'Hide filters and sorting':'Show filters and sorting');
}
function renderDescription(text){
 const root=$('sourceDescription');root.replaceChildren();let list=null;
 for(const part of text.split(/\n+/).map(x=>x.trim()).filter(Boolean)){
  if(/^[-•▪*]\s+/.test(part)){if(!list){list=node('ul');root.append(list);}list.append(node('li',part.replace(/^[-•▪*]\s+/,'')));continue;}list=null;
  const heading=part.length<90&&(/[:：]$/.test(part)||/^(about (the role|us|you)|responsibilities|requirements|qualifications|benefits|what (you|we)|о компании|обязанности|требования|условия)/i.test(part));root.append(node(heading?'h3':'p',part));
 }
}
function jobTarget(job){
 const urls=[job.url,...(job.aliases||[]).map(x=>typeof x==='string'?x:x.url)].filter(Boolean);
 for(const raw of urls){try{const u=new URL(raw);if(/(^|\.)linkedin\.com$/.test(u.hostname)){const id=u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/)?.[1]||u.searchParams.get('currentJobId')||String(job.id).match(/(?:linkedin|li):(\d+)/)?.[1];if(id)return 'https://www.linkedin.com/jobs/view/'+id+'/';}else if(/^https?:$/.test(u.protocol))return u.href;}catch{}}
 return job.url||'';
}
function jobPageLabel(job){
 if(demo){$('openJob').replaceChildren(icon('globe'),node('span','Open job page'));return;}
 const control=$('openJob'),label='Open job page',key=jobTarget(job)+'|'+label;if(control.dataset.pageKey===key)return;control.dataset.pageKey=key;control.removeAttribute('title');let url;try{url=new URL(jobTarget(job));if(!/^https?:$/.test(url.protocol))throw Error();}catch{control.replaceChildren(icon('globe'),node('span',label));return;}
 const fallback=icon('globe'),image=node('img',undefined,'siteIcon');image.alt='';image.referrerPolicy='no-referrer';image.src=new URL('/favicon.ico',url.origin).href;image.onerror=()=>image.replaceWith(fallback);control.replaceChildren(image,node('span',label));control.title=url.hostname;
}
function filterCount(key,value){
 const options={query:$('search').value,scope:filters.scope,savedOnly:filters.savedOnly,status:filters.statusFilter,match:filters.matchFilter,period:filters.period,searchEverywhere:false};
 const property={scope:'scope',statusFilter:'status',matchFilter:'match',period:'period',savedOnly:'savedOnly'}[key];
 options[property]=['status','match'].includes(property)?value==='all'?[]:[value]:value;
 return visibleJobs(state?.jobs||[],options).length;
}
function showBulkStatus(){
 if(bulkBusy||!selectedJobs.size)return;const trigger=$('bulkStatus');if(contextOwner===trigger){closeContext();return;}closeContext();
 const jobs=state.jobs.filter(j=>selectedJobs.has(j.id)),ids=jobs.map(j=>j.id);if(!ids.length)return;
 contextOwner=trigger;contextMenu=node('div',undefined,'jobContextMenu statusChoices bulkStatusMenu');contextMenu.setAttribute('role','menu');contextMenu.setAttribute('aria-label',`Change status for ${ids.length} ${ids.length===1?'job':'jobs'}`);
 for(const [value,label]of Object.entries(statusNames)){const same=jobs.every(j=>j.status===value),b=button('',()=>changeJobStatuses(ids,value),'menuItem');b.dataset.stage=value;b.setAttribute('role','menuitemradio');b.setAttribute('aria-checked',String(same));b.disabled=same;b.append(icon(stageIcons[value]),node('span',label));if(same)b.append(icon('check'));contextMenu.append(b);}
 document.body.append(contextMenu);const anchor=trigger.getBoundingClientRect(),box=contextMenu.getBoundingClientRect();contextMenu.style.left=Math.max(8,Math.min(anchor.left,innerWidth-box.width-8))+'px';contextMenu.style.top=Math.max(8,anchor.top-box.height-8)+'px';contextMenu.style.maxHeight=Math.max(80,anchor.top-16)+'px';trigger.setAttribute('aria-expanded','true');contextMenu.querySelector('button:not(:disabled)')?.focus();
}
function renderFilters(expanded=null){
 $('search').placeholder=filters.searchEverywhere?'Search all jobs…':'Search filtered jobs…';$('search').setAttribute('aria-label',filters.searchEverywhere?'Search all jobs':'Search filtered jobs');
 const root=$('jobFilters'),searching=!!$('search').value.trim(),bypassed=searching&&filters.searchEverywhere;
 if(expanded===null)expanded=root.querySelector('.filterGroup[open]')?.dataset.filter;root.replaceChildren();
 const header=node('header');header.append(node('h2','Filters & sort'));const reset=button('Reset',()=>{resetFilters();renderFilters('');resetList();},'btn');reset.dataset.variant='ghost';reset.dataset.size='sm';reset.disabled=!changedFilters().length;header.append(reset);root.append(header);
 if(bypassed)root.append(node('p','Search covers all jobs. Your filters are kept for later.','filterSearchNote'));
 const savedLabel=node('label',undefined,'filterToggle savedOnlyToggle'),savedInput=node('input',undefined,'input');savedInput.type='checkbox';savedInput.setAttribute('role','switch');savedInput.checked=filters.savedOnly;savedInput.disabled=bypassed;savedInput.onchange=()=>{filters.savedOnly=savedInput.checked;resetList();renderFilters();root.querySelector('.savedOnlyToggle input')?.focus();};savedLabel.append(icon('bookmark'),node('span','Saved only'),node('span',String(filterCount('savedOnly',true)),'filterCount'),savedInput);
 const groups=[['scope','View','list',[['all','Unarchived'],['archive','Archived'],['everything','All jobs']]],['statusFilter','Status','list-checks',[['all','Any status'],...Object.entries(statusNames)]],['matchFilter','Match','sparkles',[['all','Any match'],['strong','Strong match'],['possible','Possible match'],['low','Low match'],['pending','Pending'],['unrated','Not reviewed']]],['period','Date added','calendar-days',[['all','Any time'],['today','Today'],['week','Past 7 days'],['month','Past 30 days']]],['sort','Sort by','arrow-down-wide-narrow',[['newest','Newest first'],['oldest','Oldest first'],['match','Best match']]]];
 for(const [key,label,glyph,values] of groups){
  const multi=['statusFilter','matchFilter'].includes(key),selected=multi?filters[key]:[filters[key]],valueText=multi?(selected.length===0?values[0][1]:selected.length===1?values.find(([v])=>v===selected[0])?.[1]:selected.length+' selected'):values.find(([v])=>v===filters[key])?.[1];
  const group=node('details',undefined,'filterGroup');group.dataset.filter=key;group.name='job-filter';group.open=expanded===key;if(key==='sort')group.classList.add('sortGroup');
  const trigger=node('summary',undefined,'filterGroupTrigger');trigger.append(key==='matchFilter'?matchMark('any'):icon(glyph),node('span',label),node('span',valueText,'filterValue'),icon('chevron-right'));group.append(trigger);
  const disabled=bypassed&&key!=='sort';trigger.title=multi?(selected.length?values.filter(([v])=>selected.includes(v)).map(([,text])=>text).join(', '):values[0][1]):valueText;trigger.setAttribute('aria-disabled',String(disabled));if(disabled){group.open=false;trigger.onclick=e=>e.preventDefault();}
  const choices=node('div',undefined,'filterOptions');choices.setAttribute('role',multi?'group':'radiogroup');choices.setAttribute('aria-label',label);
  for(const [value,text]of values){const l=node('label',undefined,'filterOption'),input=node('input');input.type=multi?'checkbox':'radio';input.name='filter-'+key;input.value=value;input.checked=multi?(value==='all'?!selected.length:selected.includes(value)):filters[key]===value;input.disabled=disabled;
   input.onchange=()=>{if(multi){filters[key]=value==='all'?[]:input.checked?[...filters[key],value]:filters[key].filter(v=>v!==value);if(filters[key].length===values.length-1)filters[key]=[];}else filters[key]=value;resetList();renderFilters(multi?key:'');root.querySelector(`[data-filter="${key}"] ${multi?'input[value="'+value+'"]':'summary'}`)?.focus();};
   l.append(input);if(key==='statusFilter'&&value!=='all'){l.dataset.stage=value;l.append(icon(stageIcons[value]));}else if(key==='matchFilter'&&value!=='all')l.append(matchMark(value));else if(key==='scope')l.append(icon({all:'briefcase',archive:'archive',everything:'layers'}[value]));else if(key==='sort')l.append(value==='match'?matchMark('any'):icon({newest:'arrow-down-wide-narrow',oldest:'arrow-up-wide-narrow'}[value]));
   l.append(node('span',text,'filterOptionLabel'));if(key!=='sort'){const count=filterCount(key,value),amount=node('span',String(count),'filterCount');amount.setAttribute('aria-label',`${count} ${count===1?'job':'jobs'}`);l.append(amount);}l.append(icon('check'));choices.append(l);
  }
  group.append(choices);root.append(group);if(key==='scope')root.append(savedLabel);
 }
 const footer=node('footer',undefined,'filterFooter'),label=node('label',undefined,'filterToggle'),toggle=node('input',undefined,'input');toggle.type='checkbox';toggle.setAttribute('role','switch');toggle.checked=filters.searchEverywhere;toggle.onchange=()=>{filters.searchEverywhere=toggle.checked;resetList();renderFilters('');root.querySelector('.filterFooter input')?.focus();};label.append(icon('search'),node('span','Always search all jobs'),toggle);footer.append(label);root.append(footer);
}
function cardMenu(job){
 const menu=node('div',undefined,'jobContextMenu menu');menu.setAttribute('role','menu');menu.tabIndex=-1;
 const action=(label,glyph,run,destructive=false)=>{const b=button('',()=>{closeContext();return run();},'menuItem');b.setAttribute('role','menuitem');b.append(icon(glyph),node('span',label));if(destructive)b.dataset.variant='destructive';menu.append(b);return b;};
 action('Select','square-check',()=>startSelection(job));menu.append(statusSubmenu(job));
 const reviewing=job.processing==='processing',queued=!!job.review_requested,review=action(reviewing?'Reviewing…':queued?'Review queued':'Review job again',reviewing?'loader-circle':queued?'clock':'rotate-ccw',()=>retryReview(job.id));review.disabled=reviewing||queued;review.querySelector('.uiIcon').classList.toggle('isSpinning',reviewing);
 action(job.saved?'Unsave job':'Save job',job.saved?'bookmark-minus':'bookmark',()=>changeJobStatuses([job.id],job.saved?'unsave':'selected'));
 action(job.archived_at?'Restore job':'Archive job',job.archived_at?'archive-restore':'archive',()=>changeJobStatuses([job.id],job.archived_at?'restore':'skipped'),!job.archived_at).classList.add('archiveAction');return menu;
}
function showContext(job,row,x,y){
 closeContext();document.querySelectorAll('.more[open]').forEach(m=>m.open=false);contextOwner=row;contextMenu=cardMenu(job);document.body.append(contextMenu);
 const place=()=>{if(!contextMenu)return;const box=contextMenu.getBoundingClientRect();contextMenu.style.left=Math.max(8,Math.min(x,innerWidth-box.width-8))+'px';contextMenu.style.top=Math.max(8,Math.min(y,innerHeight-box.height-8))+'px';};place();contextMenu.style.maxHeight=Math.max(80,innerHeight-contextMenu.getBoundingClientRect().top-8)+'px';contextMenu.querySelector('button,summary')?.focus();
}
function renderJobs(){
 if(!state)return;const filterCount=changedFilters().length;$('toggleFilters').classList.toggle('hasFilters',filterCount>0);$('toggleFilters').title=filterCount?`Filters and sorting · ${filterCount} changed`:'Filters and sorting';
 let jobs=filteredJobs();const visibleIds=new Set(jobs.map(j=>j.id));for(const id of selectedJobs)if(!visibleIds.has(id)||!selectable(state.jobs.find(j=>j.id===id)||{}))selectedJobs.delete(id);
 if(selectionMode){const order=new Map(selectionOrder.map((id,i)=>[id,i]));jobs.sort((a,b)=>(order.get(a.id)??Infinity)-(order.get(b.id)??Infinity));}
 const pages=Math.max(1,Math.ceil(jobs.length/PAGE_SIZE));page=Math.min(page,pages-1);const displayed=jobs.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);pageJobIds=displayed.filter(selectable).map(j=>j.id);
 $('summary').textContent=`${jobs.length} ${jobs.length===1?'job':'jobs'}`;
 const focusedSelection=selectionMode?document.activeElement?.closest('.job')?.dataset.jobId:null;
 const root=$('jobs');root.replaceChildren();
 for(const job of displayed){
  const row=node('article',undefined,'card job'),head=node('header'),top=node('div',undefined,'cardTop'),meta=node('div',undefined,'cardMeta'),presentation=jobPresentation(job);row.dataset.size='sm';row.dataset.jobId=job.id;row.classList.toggle('isSelected',selectedJobs.has(job.id));
  meta.append(...jobChips(job));const utilities=node('div',undefined,'cardUtilities');utilities.append(...jobMarks(job,false));
  const date=node('time',addedLabel(job.created),'addedAt');if(Number.isFinite(Date.parse(job.created))){date.dateTime=new Date(job.created).toISOString();date.title='Added '+new Date(job.created).toLocaleString();}utilities.append(date);
  if(selectionMode){const check=node('input',undefined,'input cardCheckbox');check.type='checkbox';check.checked=selectedJobs.has(job.id);check.disabled=bulkBusy;check.setAttribute('aria-label','Select '+job.title);check.onchange=()=>toggleSelected(job.id);utilities.append(check);}
  top.append(meta,utilities);
  row.tabIndex=0;row.setAttribute('aria-label',job.title+' · Right-click for actions');
  row.oncontextmenu=e=>{e.preventDefault();if(!selectionMode)showContext(job,row,e.clientX,e.clientY);};
  row.onkeydown=e=>{if(e.target!==row)return;if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){e.preventDefault();const box=row.getBoundingClientRect();showContext(job,row,box.right-16,box.top+16);}else if(e.key==='Enter'){e.preventDefault();guard(()=>openDetail(job));}};
  let press;row.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'&&!selectionMode){press=setTimeout(()=>{press=null;showContext(job,row,e.clientX,e.clientY);},600);}});for(const type of ['pointerup','pointercancel','pointermove'])row.addEventListener(type,()=>clearTimeout(press));
  const heading=node('h2'),title=button(job.title||'Untitled job',()=>selectionMode?(selectable(job)&&toggleSelected(job.id)):openDetail(job),'jobTitle');title.title=job.title||'Untitled job';heading.className='listJobHeading';row.classList.toggle('isArchived',!!job.archived_at);if(job.archived_at){const mark=node('span',undefined,'titleArchive');mark.title='Archived';mark.setAttribute('role','img');mark.setAttribute('aria-label','Archived');mark.append(icon('archive'));title.prepend(mark,document.createTextNode(' '));}heading.append(title);
  head.append(top,heading,node('p',companyLine(job)||(job.url?new URL(job.url).hostname:'Manual job')));row.append(head);
  row.onclick=e=>{if(contextMenu||e.button)return;if(e.target.closest('button,a,input,label,summary,details'))return;if(selectionMode){if(selectable(job)&&!bulkBusy)toggleSelected(job.id);}else guard(()=>openDetail(job));};root.append(row);
 }
 if(!jobs.length){const empty=node('div',undefined,'empty');empty.append(node('h2',$('search').value?'No matching jobs':'No jobs in this view'),node('p',state.jobs.length?'Try a different search or adjust your filters.':'Scrape the current page or add a job manually.'));root.append(empty);}
 if(focusedSelection){const focusedRow=Array.from(root.children).find(row=>row.dataset.jobId===focusedSelection);focusedRow?.querySelector('.cardCheckbox')?.focus({preventScroll:true});}
 $('selectionBar').hidden=!selectionMode;$('collectionActions').hidden=selectionMode;$('selectionCount').textContent=`${selectedJobs.size} selected`;
 const count=pageJobIds.filter(id=>selectedJobs.has(id)).length;$('selectPage').checked=pageJobIds.length>0&&count===pageJobIds.length;$('selectPage').indeterminate=count>0&&count<pageJobIds.length;$('selectPage').disabled=bulkBusy||!pageJobIds.length;$('selectPage').title=`Select ${pageJobIds.length} eligible jobs on this page`;
 $('bulkStatus').disabled=bulkBusy||!selectedJobs.size;$('bulkSave').disabled=bulkBusy||!selectedJobs.size;$('bulkArchive').disabled=bulkBusy||!selectedJobs.size;$('exitSelection').disabled=bulkBusy;
 const pager=$('pagination');pager.replaceChildren();pager.hidden=pages<=1;
 if(pages>1){
  const go=index=>{page=index;document.querySelectorAll('.more[open]').forEach(m=>m.open=false);renderJobs();$('contentScroll').scrollTo(0,0);};
  const previous=button('',()=>go(page-1),'btn');previous.dataset.variant='ghost';previous.dataset.size='icon-sm';previous.append(icon('chevron-left'));previous.setAttribute('aria-label','Previous page');previous.disabled=page===0;pager.append(previous);
  const indexes=(pages<=5?Array.from({length:pages},(_,i)=>i):[0,...(page<2?[1,2]:[]),page-1,page,page+1,pages-1]).filter(i=>i>=0&&i<pages).sort((a,b)=>a-b).filter((v,i,a)=>!i||v!==a[i-1]);let last=-1;
  for(const index of indexes){if(last>=0&&index-last>1){const ellipsis=node('span','…','pageEllipsis');ellipsis.setAttribute('aria-hidden','true');pager.append(ellipsis);}const number=button(String(index+1),()=>go(index),'btn');number.dataset.variant=index===page?'outline':'ghost';number.dataset.size='icon-sm';number.setAttribute('aria-label',`Page ${index+1}`);if(index===page)number.setAttribute('aria-current','page');pager.append(number);last=index;}
  const next=button('',()=>go(page+1),'btn');next.dataset.variant='ghost';next.dataset.size='icon-sm';next.append(icon('chevron-right'));next.setAttribute('aria-label','Next page');next.disabled=page===pages-1;pager.append(next);
 }
}
async function changeJobStatuses(ids,status){
 if(bulkBusy)return;closeContext();document.querySelectorAll('.more[open]').forEach(m=>m.open=false);bulkBusy=true;renderJobs();
 try{const result=await api('bulk-status',{ids,status});selectedJobs.clear();selectionMode=false;selectionOrder=[];await refresh();
  if(result.count)message(`${result.count} ${result.count===1?'job':'jobs'} ${status==='skipped'?'archived':status==='selected'?'saved':status==='unsave'?'unsaved':status==='restore'?'restored':'updated'}.`,false,{label:'Undo',run:async()=>{const restored=await api('undo-status',{token:result.token});await refresh();message(`${restored.count} restored${restored.skipped?' · newer changes kept':''}.`);}});else message('No eligible jobs changed.');
 }finally{bulkBusy=false;renderJobs();}
}

function renderQueue(){
 if(!state)return;
 const active=state.preparingBatch||state.tasks.find(t=>t.kind==='batch'&&['queued','running'].includes(t.state)),enabled=state.autoProcess!==false,hint=$('queueHint');
 const needsContext=!state.profile?.trim(),needsCLI=!helperConnected;const setup=[];if(needsContext)setup.push('Add context');if(needsCLI)setup.push('Connect Codex');$('settingsButton').classList.toggle('needsSetup',setup.length>0);$('settingsButton').title=setup.length?'Settings · '+setup.join(' · '):'Settings';$('settingsButton').setAttribute('aria-label',$('settingsButton').title);
 systemNotice($('contextHelp'),needsContext?'Add your CV or instructions to enable reviews.':'','warning',{label:'Add files',run:()=>$('profileFiles').click()});systemNotice($('cliHelp'),needsCLI?'Connect Codex to review jobs and prepare applications.':'','warning');
 const jobs=state.jobs.filter(j=>!j.archived_at&&j.method!=='demo'&&j.status==='new'),pending=jobs.filter(j=>j.processing==='pending'||!j.processing&&!j.assessment).length,failed=jobs.filter(j=>!j.assessment&&['failed','needs_description'].includes(j.processing)).length;
 let label,glyph,tip,action='toggle';
 if(!enabled){const manual=active&&(state.tasks.some(t=>t.manualReview&&['queued','running'].includes(t.state))||state.jobs.some(j=>j.review_requested));label=manual?'Reviewing job…':active?'Pausing review…':'Auto-review paused';glyph=manual?'loader-circle':'pause';tip=manual?'Your requested review is running. Automatic review remains paused.':active?'The current batch will finish. Click to resume automatic review.':'Click to resume automatic review.';}
 else if(needsContext){label='Add context';glyph='file-plus';action='settings';tip='Add your CV or instructions in Settings to enable job reviews.';}
 else if(needsCLI){label=state.codexDisconnected?'Connect Codex':helperSetup?'Set up Jobdesk':helperSignIn?'Sign in to Codex':'Connecting…';glyph=state.codexDisconnected?'plug':helperSetup?'download':helperSignIn?'log-in':'loader-circle';action='connect';tip=helperSetup?'Install the companion once. It starts automatically after setup.':helperSignIn?'Sign in once to use your Codex subscription.':'The companion reconnects automatically.';}
 else if(active||pending){label=!active&&jobs.some(j=>j.processing==='pending'&&j.read_retry_count)?'Retrying jobs…':'Reviewing jobs…';glyph=active?'loader-circle':'clock';tip=active?'Reading descriptions and reviewing jobs in the background. Click to pause after this batch.':'Jobs are queued for automatic review. Click to pause.';}
 else if(failed||state.queueError){label=failed?`Retry ${failed} ${failed===1?'job':'jobs'}`:'Retry review';glyph='rotate-ccw';action='retry';tip='Some jobs could not be reviewed. Click to retry only unreviewed jobs. Hover over Not reviewed for the reason.';}
 else{label=jobs.length?'Jobs reviewed':'Auto-review on';glyph='circle-check';tip='New jobs will be reviewed automatically. Click to pause.';}
 // A queue connection error must not masquerade as active work.
 if(enabled&&!needsContext&&!needsCLI&&!active&&state.queueError){label='Retry review';glyph='rotate-ccw';action='retry';tip=readableError(state.queueError)+' Click to retry.';}
 hint.hidden=false;hint.replaceChildren(icon(glyph),node('span',label));hint.querySelector('.uiIcon').classList.toggle('isSpinning',!!active&&glyph==='loader-circle');
 hint.disabled=togglingProcessing;hint.dataset.action=action;hint.dataset.enabled=enabled;hint.setAttribute('aria-label',label);hint.removeAttribute('aria-pressed');hint.title=tip;
 const scraping=busy||state.collecting,stopping=stoppingScrape||state.collectRun?.stopping,saving=state.collectRun?.phase==='saving';
 actionIcons.collect=preparingScrape||stopping||saving?'loader-circle':scraping?'square':'scan-search';
 actionLabel('collect',preparingScrape?'Preparing…':saving?'Saving jobs…':stopping?'Stopping…':scraping?'Stop scraping':'Scrape current page');
 $('collect').querySelector('.uiIcon')?.classList.toggle('isSpinning',preparingScrape||stopping||saving);$('collect').disabled=preparingScrape||!!stopping||saving;
 if(scraping)$('collect').dataset.variant='outline';else delete $('collect').dataset.variant;
 $('collect').title=scraping?'Stop reading this page and keep jobs already found.':'Collect matching jobs from the current page.';
 
}
async function toggleProcessing(){if(togglingProcessing)return;const action=$('queueHint').dataset.action;if(action==='settings'){showSettings();return;}togglingProcessing=true;renderQueue();try{if(action==='connect')await companionAction();else if(action==='retry')await api('retry-all');else await api('automation',{enabled:state.autoProcess===false});await refresh();}finally{togglingProcessing=false;renderQueue();}}

function renderDetail(){const j=current();$('applyEmpty').hidden=!!j;$('applyContent').hidden=!j;$('applyFooter').hidden=!j;if(!j)return;renderJobNavigation();
  const presentation=jobPresentation(j);actionIcons.hideJob=j.archived_at?'archive-restore':'archive';$('hideJob').dataset.variant=j.archived_at?'default':'destructive';actionLabel('hideJob',j.archived_at?'Restore job':'Archive job');$('currentTitle').textContent=j.title||'Untitled job';$('currentMeta').textContent=companyLine(j);$('detailChips').replaceChildren(...jobChips(j),...jobMarks(j));$('openJob').disabled=!j.url&&!j.prepared?.page_url;actionIcons.saveJob=j.saved?'bookmark-minus':'bookmark';actionLabel('saveJob',j.saved?'Unsave job':'Save job');$('markApplied').disabled=applicationStates.includes(j.status);actionLabel('markApplied',applicationStates.includes(j.status)?'Submitted':'I submitted');jobPageLabel(j);
  const actions=$('saveJob').parentElement;if(!actions.querySelector('.statusSubmenu[open]')){actions.querySelector('.statusSubmenu')?.remove();actions.insertBefore(statusSubmenu(j),$('saveJob'));}
  $('retryJob').disabled=j.processing==='processing'||!!j.review_requested;actionIcons.retryJob=j.processing==='processing'?'loader-circle':j.review_requested?'clock':'rotate-ccw';actionLabel('retryJob',j.processing==='processing'?'Reviewing…':j.review_requested?'Review queued':'Review job again');$('retryJob').querySelector('.uiIcon').classList.toggle('isSpinning',j.processing==='processing');
  const warning=jobWarnings(j);systemNotice($('jobWarnings'),warning?.text||'',warning?.tone||'warning');
  const a=j.assessment;$('jobSummary').replaceChildren();$('jobSummary').hidden=true;systemNotice($('summaryNotice'),reviewParagraphs(a).length||j.processingError||j.processing==='processing'?'':state.autoProcess===false?'Auto-review is paused.':'A summary and match will appear after this job is reviewed.','info',state.autoProcess===false?{label:'Resume',run:resumeReview}:null);
  const facts=$('detailFacts');facts.replaceChildren();for(const [label,value]of jobFacts(j))facts.append(node('dt',label),node('dd',value));facts.hidden=!facts.childElementCount;
  const root=$('assessment');root.replaceChildren();
  root.append(...reviewParagraphs(a).map(reviewParagraph));

  $('viewDescription').disabled=!j.description;renderDescription(j.description||'');$('sourceTitle').textContent=j.title||'Untitled job';$('sourceMeta').textContent=companyLine(j);
  $('processingError').hidden=!j.processingError;systemNotice($('processingError'),j.processingError?notRatedReason(j):'','error',{label:'Retry',run:()=>retryReview()});
  const tasks=state.tasks.filter(t=>(t.job_id===j.id||t.job_ids?.includes(j.id))&&['queued','running'].includes(t.state));systemNotice($('taskStatus'),tasks.filter(t=>!['letter','batch','assess'].includes(t.kind)).map(t=>({assess:'Reviewing job…',batch:'Reviewing job…',answers:'Preparing answers…',research:'Checking sources…'}[t.kind]||'')).join(' '),'working');
  $('prepare').disabled=tasks.some(t=>t.kind==='answers');$('fill').disabled=filling||tasks.some(t=>t.kind==='answers');actionLabel('fill',filling?'Filling fields…':tasks.some(t=>t.kind==='answers')?'Preparing answers…':'Fill fields');
  renderLetter(j,tasks);
  ensureDraft();
  const signature=JSON.stringify(j.prepared);if(signature!==answerSignature&&!$('answers').contains(document.activeElement)){answerSignature=signature;renderAnswers();}
  const research=state.tasks.find(t=>t.job_id===j.id&&t.kind==='research'&&t.state==='done');if(research){$('researchResult').replaceChildren(node('p',research.result.answer));for(const source of research.result.sources||[])$('researchResult').append(link(source.title,source.url));}
}
async function collect(){
 if(stoppingScrape||preparingScrape)return;
 if(busy||state.collecting){stoppingScrape=true;renderQueue();try{await api('stop-collect',{id:state.collectRun?.id});await refresh();}finally{stoppingScrape=false;renderQueue();}return;}
 preparingScrape=true;renderQueue();let tab;
 try{tab=await activeTab();await permission(tab);}finally{preparingScrape=false;renderQueue();}

 busy=true;renderQueue();try{const r=await api('collect',{tabId:tab.id});message(r.stopped?`Scraping stopped · ${r.added} new jobs saved.`:`${r.added} new jobs · ${r.matched} jobs found${r.limited?' · Partial page: scroll further and scrape again.':''}`);if(!r.stopped&&(r.unresolved||r.blocked))message('Some cards could not be read. Only confirmed links were saved.',true);page=0;setView('jobs');await refresh();}finally{busy=false;await refresh();renderQueue();}
}
async function readCurrent(){
 const tab=await activeTab();await permission(tab);const id=currentJob;const data=await api('read-job',{tabId:tab.id});
 if(currentJob!==id)return;captureDraft={id,data};$('captureTitle').value=data.title||'';$('captureCompany').value=data.company||current()?.company||'';$('captureLocation').value=data.location||'';$('captureDescription').value=data.description||'';
 $('captureSource').href=data.url;$('captureSource').textContent=data.url;$('captureDialog').showModal();$('captureTitle').focus();
}
async function commitCapture(){
 if(!captureDraft)return;const {id,data}=captureDraft;
 await saveLetter();await api('capture',{id,data:{...data,title:$('captureTitle').value,company:$('captureCompany').value,location:$('captureLocation').value,description:$('captureDescription').value,facts:{...data.facts,jobLocation:undefined}}});
 $('captureDialog').close();captureDraft=null;answerSignature='';await refresh();if(currentJob===id)$('description').value=current().description||'';message('Job updated. Status and cover letter kept.');
}

async function requestAI(kind,extra={}){const id=currentJob;await saveLetter();const result=await api('assist',{id,kind,...extra});if(result.cached)message('Job review is up to date.');await refresh();}
async function prepareAnswers(tab=null,data=null){tab=tab||await activeTab();await permission(tab);data=data||await execute(tab,formPage,['read']);if(!data.fields.length)throw Error('0 filled · No supported fields found. Open the application form first.');await saveLetter();const task=await api('assist',{id:currentJob,kind:'answers',tabId:tab.id,page_url:data.url,fields:data.fields,manual:data.manual});await refresh();return task;}

function renderAnswers(){const j=current(),p=j?.prepared,root=$('answers');root.replaceChildren();$('answerCount').textContent=p?`· ${p.answers.length}`:'';if(!p)return;const ready=node('details');ready.append(node('summary',`Ready to review · ${p.answers.filter(a=>!a.needs_input).length}`));
  for(const a of p.answers){const f=p.fields.find(f=>f.id===a.field_id);if(!f)continue;const row=node('div',undefined,'answer'),label=node('label',f.label||'Form field');label.htmlFor='answer-'+a.field_id;row.append(label);if(a.needs_input)row.append(node('p',a.explanation||'Your answer is needed.','risk'));const text=node('textarea',undefined,'textarea');text.id=label.htmlFor;text.rows=Math.min(6,Math.max(2,Math.ceil(a.answer.length/55)));text.value=a.answer;text.oninput=()=>{a.answer=text.value;a.needs_input=false;};text.onblur=()=>guard(()=>api('update',{id:j.id,values:{prepared:p}}));row.append(text,button('Copy',()=>navigator.clipboard.writeText(text.value),'btn-ghost'));(a.needs_input?root:ready).append(row);}
  root.append(ready);if(p.manual)root.append(node('p',`Files and special fields: ${p.manual}. Complete these on the website.`,'muted'));
}
let filling=false;
async function fill(){
 if(filling)return;filling=true;const id=currentJob;
 try{
 await saveLetter();await refresh();let j=current(),p=j?.prepared;const tab=await activeTab();await permission(tab);
 const data=await execute(tab,formPage,['read']);
 if(!data.fields.length)throw Error('0 filled · No supported fields found. Open the application form first.');
 const rebound=p&&p.page_url===data.url&&p.letterBase===(j.letter||'')&&p.profile_revision===(state.profile_revision||0)?rebindAnswers(p,data.fields):null;
 if(rebound){p={...rebound,tabId:tab.id,manual:data.manual};}
 else{
  const task=await prepareAnswers(tab,data);message('Preparing and filling fields…');const deadline=Date.now()+240000;
  while(true){const snapshot=await api('state'),t=snapshot.tasks.find(x=>x.id===task.id&&x.job_id===id);if(!t||t.state==='failed')throw Error(t?.error||'Could not prepare answers. Try again.');if(t.state==='done'){p=snapshot.jobs.find(x=>x.id===id)?.prepared;break;}if(Date.now()>deadline)throw Error('Answers are still preparing. Click Fill fields again when ready.');if(currentJob!==id)throw Error('Filling cancelled: a different job was opened.');await new Promise(resolve=>setTimeout(resolve,1000));}
 }
 const active=await activeTab();if(currentJob!==id||active.id!==tab.id||active.url!==p?.page_url)throw Error('0 filled · The page changed. Open the application form and try again.');
 const latest=await api('state');if(p.letterBase!==(latest.jobs.find(x=>x.id===id)?.letter||'')||p.profile_revision!==(latest.profile_revision||0))throw Error('0 filled · Context changed. Click Fill fields again.');
 const live=await execute(tab,formPage,['read']);p=rebindAnswers(p,live.fields);if(!p)throw Error('0 filled · The form changed. Click Fill fields again.');p.manual=live.manual;
 const result=await execute(tab,formPage,['fill',p]);if(result.error)throw Error(result.error);
 const manual=p.manual||0,reasons=Object.entries(result.reasons||{}).map(([reason,count])=>`${count} ${reason}`);if(manual)reasons.push(`${manual} require manual input`);
 message(`${result.filled} filled · ${result.skipped+manual} not filled${reasons.length?' — '+reasons.join(', '):''}. Check before submitting.`);
 }finally{filling=false;await refresh();}
}

function renderLetter(j,tasks=[]){
 const task=tasks.find(t=>t.kind==='letter'),working=!!task||letterPending.has(j.id);
 if(!letterDirty&&letterEditorJob===j.id&&document.activeElement!==$('letterBody'))$('letterBody').value=letterText(j.letter);
 const hasText=!!$('letterBody').value.trim();
 const error=letterSaveError||(!working&&(letterLocalErrors.get(j.id)||j.autoLetterError))||'';
 const status=$('letterSaved');status.replaceChildren();if(working){const spin=icon('loader-circle');spin.classList.add('isSpinning');status.append(spin,node('span',task?.state==='queued'?'Waiting to draft…':j.letter?.trim()?'Revising…':'Drafting…'));}else if(letterSaveError)status.textContent='Not saved';else if(letterDirty)status.textContent='Saving…';status.dataset.state=error?'error':working?'working':'idle';
 let notice='',action='';
 if(letterSaveError){notice='Your text could not be saved. It is still in this editor.';action='save';}
 else if(hasText&&!error){if(j.letter_meta&&(j.letter_meta.profile_revision!==(state.profile_revision||0)||j.letter_meta.description_at!==(j.description_captured_at||''))){notice='Job details or context changed.';action='regenerate';}}
 else if(state.autoProcess===false&&!working){notice='Auto-review is paused.';action='resume';}
 else if(!state.profile?.trim()){notice='Add your CV or instructions to prepare a draft.';action='settings';}
 else if(!helperConnected){notice=helperSetup?'Set up the companion to prepare a draft.':helperSignIn?'Sign in to Codex to prepare a draft.':'Connecting to Codex… You can write manually.';action=helperSetup||helperSignIn?'connect':'';}
 else if(!j.description||j.description.length<100){notice='A full job description is needed to prepare a draft.';action='description';}
 else if(j.processing==='processing'){notice='Waiting for this job to finish its review.';}
 else if(error){notice=readableError(error);action='retry';}
 else if(!j.assessment&&!working){notice='Your draft will be prepared after the job review.';}
 else if(j.letter_meta&&(j.letter_meta.profile_revision!==(state.profile_revision||0)||j.letter_meta.description_at!==(j.description_captured_at||''))){notice='Job details or context changed.';action='regenerate';}
 const recovery={regenerate:['Regenerate',()=>requestLetter('Update the letter for the current job and candidate context. Preserve relevant manual edits.')],save:['Try again',saveLetter],resume:['Resume',resumeReview],retry:[hasText?'Retry rewrite':'Retry',()=>requestLetter(state.tasks.find(t=>t.job_id===currentJob&&t.kind==='letter')?.instruction||'')],settings:['Add context',()=>{showSettings();$('profileContext').focus();}],connect:[helperSignIn?'Sign in':helperSetup?'Set up':'Connect',companionAction],description:['Read page',readCurrent]};
 if(action==='resume'&&!$('summaryNotice').hidden){notice='';action='';}
 const fix=recovery[action];systemNotice($('letterNotice'),notice,error?'error':action&&action!=='resume'?'warning':notice&&hasText?'warning':'info',fix?{label:fix[0],run:fix[1]}:null);
 const candidate=j.letter_candidate;systemNotice($('letterReviewNotice'),candidate?.body&&letterText(candidate.body)!==$('letterBody').value?'A new draft is ready. Your text was kept.':'','info',{label:'Review',run:()=>{ $('letterDraftPreview').textContent=letterText(current().letter_candidate.body);$('letterDraftDialog').showModal();}});
 systemNotice($('letterNotes'),j.letter_meta?.notes?.trim()?'Check before using: '+j.letter_meta.notes:'','warning');
 $('copyLetter').disabled=!$('letterBody').value.trim();$('letterPdf').disabled=!$('letterBody').value.trim();
 $('undoLetter').hidden=!j.letter_previous||letterDirty||j.letter_previous.after!==j.letter;

}
async function requestLetter(instruction=''){
 const j=current();if(!j||letterPending.has(j.id))return;await saveLetter();letterPending.add(j.id);letterLocalErrors.delete(j.id);renderDetail();
 try{await api('assist',{id:j.id,kind:'letter',instruction});await refresh();}catch(error){letterLocalErrors.set(j.id,readableError(error.message));}finally{letterPending.delete(j.id);if(currentJob===j.id)renderDetail();}
}
async function saveLetter(){
 clearTimeout(letterTimer);letterTimer=null;
 const j=current();if(!j||letterEditorJob!==j.id||!letterDirty)return letterSaving;
 const id=j.id,body=$('letterBody').value;
 const action=letterSaving.catch(()=>{}).then(async()=>{try{await api('update',{id,values:{letter:body}});const job=state.jobs.find(x=>x.id===id);if(job)job.letter=body;if(currentJob===id&&$('letterBody').value===body){letterDirty=false;letterSaveError='';$('letterSaved').textContent='';}}catch(error){if(currentJob===id){letterSaveError=readableError(error.message);renderDetail();}throw error;}});letterSaving=action;return action;
}
async function chooseLetter(action){await saveLetter();const j=current();await api('letter-choice',{id:j.id,action,expected:j.letter||''});letterDirty=false;await refresh();$('letterBody').value=letterText(current().letter);renderDetail();}

async function download(format){const text=await api('export',{format}),blob=new Blob([text],{type:format==='csv'?'text/csv;charset=utf-8':'application/json'}),url=URL.createObjectURL(blob),a=node('a');a.href=url;a.download=format==='csv'?'jobdesk.csv':'jobdesk.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
function renderProfileFiles(){
  const root=$('profileFileList');root.replaceChildren();
  for(const [index,file]of profileFiles.entries()){
    root.append(fileRow(file,()=>{profileFiles.splice(index,1);renderProfileFiles();queueSettingsSave();}));
  }
}
function profileText(files,context){return [...files.map(f=>`## ${f.name}\n${f.text}`),context.trim()].filter(Boolean).join('\n\n');}
function showSettings(){
  $('theme').value=globalThis.jobdeskTheme.get();
  profileFiles=structuredClone(state.profile_files||[]);
  $('profileContext').value=state.profile_context??[state.profile,state.letter_style].filter(Boolean).join('\n\n');$('profileContext').scrollTop=0;
  settingsReturn=view==='apply'?'apply':'jobs';renderProfileFiles();setView('settings');checkHelper();
}
function queueSettingsSave(){clearTimeout(settingsTimer);settingsTimer=setTimeout(()=>guard(saveSettings),450);}
async function saveSettings(){
  clearTimeout(settingsTimer);settingsTimer=null;
  const context=$('profileContext').value,profile=profileText(profileFiles,context);
  if(profile.length>40000){throw Error('Keep files and instructions under 40,000 characters.');}
  const values={profile,profile_files:structuredClone(profileFiles),profile_context:context,letter_style:''};
  settingsWriting=settingsWriting.catch(()=>{}).then(async()=>{await api('settings',{values});await refresh();});
  try{await settingsWriting;}catch(e){throw e;}
}
async function uploadProfileFiles(files=Array.from($('profileFiles').files)){
  const incoming=[];
  try{
    for(const file of files){
      if(file.size>2*1024*1024)throw Error(`${file.name}: choose a text file under 2 MB.`);
      const bytes=new Uint8Array(await file.arrayBuffer());let text;
      const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
      if(encoding==='utf-8'&&bytes.includes(0))throw Error(`${file.name} is not a text file. Export it as plain text.`);
      try{text=new TextDecoder(encoding,{fatal:true}).decode(bytes);}catch{text=new TextDecoder('windows-1251').decode(bytes);}
      if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))throw Error(`${file.name} is not a text file. Export it as plain text.`);
      incoming.push({name:file.name,text});
    }
    const next=profileFiles.filter(f=>!incoming.some(n=>n.name===f.name)).concat(incoming);
    if(profileText(next,$('profileContext').value).length>40000)throw Error('Profile is too long. Keep files and instructions under 40,000 characters.');
    profileFiles=next;renderProfileFiles();queueSettingsSave();
  }finally{$('profileFiles').value='';}
}
async function companionAction(){
 if(state.codexDisconnected){await api('codex-connection',{enabled:true});await refresh();return checkHelper();}
 if(helperSetup){try{await chrome.permissions.request({origins:['https://*/*']});}catch{}const a=node('a');a.href=chrome.runtime.getURL('companion-installer.zip');a.download='Install Jobdesk.zip';a.click();message('Open Install Jobdesk once. The sidebar will connect automatically.');return;}
 if(helperSignIn){await api('companion-login');message('Complete Codex sign-in in the browser. Jobdesk will reconnect automatically.');return;}
 return checkHelper();
}
async function checkHelper(){
 const status=$('helperStatus'),control=$('checkHelper');
 if(state.codexDisconnected){helperConnected=false;helperSetup=false;helperSignIn=false;status.dataset.state='disconnected';$('helperLabel').textContent='Disconnected';$('connectLabel').textContent='Connect';control.hidden=false;control.disabled=false;$('disconnectCodex').hidden=true;renderQueue();return;}
 if(!helperConnected){status.dataset.state='connecting';$('helperLabel').textContent='Connecting…';}control.hidden=helperConnected;control.disabled=true;$('connectLabel').textContent='Connecting…';
 try{const health=await api('helper');helperSignIn=health.authenticated===false;helperSetup=false;helperConnected=!helperSignIn;status.dataset.state=helperSignIn?'setup':'connected';$('helperLabel').textContent=helperSignIn?'Sign-in required':'Connected';$('connectLabel').textContent=helperSignIn?'Sign in':'Connect';control.title=helperSignIn?'Sign in once with your Codex account.':'Codex is connected.';control.hidden=helperConnected;}
 catch(error){helperConnected=false;helperSignIn=false;helperSetup=/Install the Jobdesk companion/.test(error.message);status.dataset.state=helperSetup?'setup':'disconnected';$('helperLabel').textContent=helperSetup?'Setup required':'Disconnected';$('connectLabel').textContent=helperSetup?'Set up':'Connect';control.hidden=false;control.title=readableError(error.message);}
 finally{$('disconnectCodex').hidden=!helperConnected;control.disabled=false;renderQueue();if(view==='apply')renderDetail();}
}

function droppedUrl(data){const text=data.getData('text/uri-list')||data.getData('text/plain');return text.split(/\r?\n/).map(x=>x.trim()).find(x=>/^https?:\/\/\S+$/i.test(x));}
async function addLink(url,description=''){
  let href='';if(url){const parsed=new URL(url);if(!/^https?:$/.test(parsed.protocol))throw Error('Use an HTTP or HTTPS job link.');href=parsed.href;}if(!href&&!description.trim())throw Error('Add a link or description.');
  const r=await api('add',{url:href,description});await refresh();resetFilters();renderFilters();$('search').value='';filters.period='all';page=0;setView('jobs');message(r.added?'Job added.':'Already in your jobs.');
}
function setupDrops(){
  document.addEventListener('pointerdown',e=>{for(const menu of document.querySelectorAll('.more[open]'))if(!menu.contains(e.target))menu.open=false;});
  document.addEventListener('focusin',e=>{for(const menu of document.querySelectorAll('.more[open]'))if(!menu.contains(e.target))menu.open=false;});
  document.addEventListener('keydown',e=>{if(e.defaultPrevented)return;if(e.key==='Escape'&&document.querySelector('.statusSubmenu[open]'))return;if(e.key==='Escape'&&selectionMode&&!document.querySelector('dialog[open],.more[open]')){exitSelection();return;}if(e.key==='Escape')for(const menu of document.querySelectorAll('.more[open]')){menu.open=false;menu.querySelector('summary').focus();e.preventDefault();}});
  for(const menu of document.querySelectorAll('.more'))menu.addEventListener('toggle',()=>{menu.querySelector('summary').setAttribute('aria-expanded',menu.open);if(menu.open){const panel=menu.querySelector('.menu');panel.style.maxHeight=Math.max(80,innerHeight-panel.getBoundingClientRect().top-8)+'px';}});

  $('importButton').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('importFile').click();}};
  document.addEventListener('keydown',e=>{
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key)||e.target.closest('input,textarea,select'))return;
    const menu=e.target.closest('.jobContextMenu,.more[open]');if(!menu)return;
    const items=Array.from(menu.querySelectorAll('button,summary')).filter(x=>!x.disabled&&x.getClientRects().length);if(!items.length)return;
    e.preventDefault();const index=items.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;items[next].focus();
  });
  const drop=$('profileDrop');drop.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('profileFiles').click();}};
  document.addEventListener('dragover',e=>{const types=Array.from(e.dataTransfer.types);if(types.some(t=>['Files','text/uri-list','text/plain'].includes(t))){e.preventDefault();e.dataTransfer.dropEffect='copy';document.body.classList.add('dragging');if(e.target.closest('#profileDrop'))drop.classList.add('dragOver');}});
  document.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('dragging');if(!drop.contains(e.relatedTarget))drop.classList.remove('dragOver');});
  document.addEventListener('drop',e=>{
    document.body.classList.remove('dragging');drop.classList.remove('dragOver');
    const files=Array.from(e.dataTransfer.files),url=droppedUrl(e.dataTransfer);
    if(!files.length&&!url)return;e.preventDefault();
    guard(async()=>{if(files.length){if(view!=='settings')showSettings();await uploadProfileFiles(files);return;}
      if($('addDialog').open){$('addUrl').value=url;$('submitAdd').disabled=false;return;}if(view==='settings')await saveSettings();await addLink(url);
    });
  });
  for(const dialog of [$('addDialog'),$('answersDialog'),$('captureDialog')])dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();});
}

const locationReads=new Set();
async function restoreOpenPageLocation(){
 if(demo||!state)return;
 try{const tab=await activeTab(false),plain=url=>url.split('?')[0].replace(/\/$/,'');const job=state.jobs.find(j=>!j.location&&plain(jobTarget(j))===plain(tab.url));if(!job||locationReads.has(job.id))return;
 if(!await chrome.permissions.contains({origins:[new URL(tab.url).origin+'/*']}))return;
 locationReads.add(job.id);const result=await api('repair-location',{id:job.id,tabId:tab.id});if(result.updated)await refresh();
 }catch(error){console.debug('Jobdesk metadata read:',error.message);}
}
let feedbackDraft={id:crypto.randomUUID(),text:''},feedbackBusy=false;
async function openFeedback(){
 setFiltersOpen(false);closeContext();
 if(!demo){const saved=(await chrome.storage.local.get('feedbackDraft')).feedbackDraft;if(saved)feedbackDraft=saved;}
 $('feedbackText').value=feedbackDraft.text||'';renderFeedback();$('feedbackDialog').showModal();$('feedbackText').focus();
}
function renderFeedback(){
 $('saveFeedback').disabled=feedbackBusy||!$('feedbackText').value.trim();$('feedbackText').readOnly=feedbackBusy;
 $('saveFeedback').replaceChildren(icon(feedbackBusy?'loader-circle':'plus'),node('span',feedbackBusy?'Saving…':'Save note'));
 $('saveFeedback').querySelector('.uiIcon').classList.toggle('isSpinning',feedbackBusy);
}
async function saveFeedback(){
 if(feedbackBusy||!$('feedbackText').value.trim())return;
 feedbackBusy=true;renderFeedback();systemNotice($('feedbackError'),'');
 try{
  await api('feedback',{id:feedbackDraft.id,text:$('feedbackText').value.trim()});
  if(!demo)await chrome.storage.local.remove('feedbackDraft').catch(()=>{});feedbackDraft={id:crypto.randomUUID(),text:''};
  $('feedbackText').value='';$('feedbackDialog').close();message(demo?'Preview only. No note was saved.':'Note saved for later.');
 }catch(error){systemNotice($('feedbackError'),'Could not save your note. Your draft is kept. '+readableError(error.message),'error');}
 finally{feedbackBusy=false;renderFeedback();}
}
async function init(){if(!extension&&!demo){$('listView').replaceChildren(node('h1','Open Jobdesk in your browser'),node('p','Use the installed browser extension.'));$('jobsFooter').hidden=true;return;}
  document.addEventListener('pointerdown',e=>{if(contextMenu&&!contextMenu.contains(e.target)&&!e.target.closest('#bulkStatus'))closeContext();});
  document.addEventListener('keydown',e=>{const nested=document.querySelector('.statusSubmenu[open]');if(e.key==='Escape'||e.key==='ArrowLeft'){if(nested){nested.open=false;nested.querySelector('summary').focus();e.preventDefault();}else if(e.key==='Escape'&&contextMenu){closeContext();e.preventDefault();}}if(contextMenu&&['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();const controls=[...contextMenu.querySelectorAll('button,summary')].filter(el=>el.getClientRects().length&&!el.disabled);const i=controls.indexOf(document.activeElement);controls[(i+(e.key==='ArrowDown'?1:controls.length-1))%controls.length]?.focus();}});$('contentScroll').addEventListener('scroll',closeContext);window.addEventListener('resize',closeContext);
  currentJob=demo?demo.state.jobs[0]?.id:(await chrome.storage.local.get('currentJob')).currentJob??null;await refresh();
  $('previousJob').onclick=()=>guard(()=>navigateJob(-1));$('nextJob').onclick=()=>guard(()=>navigateJob(1));
  $('backButton').onclick=()=>guard(async()=>{const next=view==='settings'?settingsReturn:'jobs';if(view==='settings')await saveSettings();await saveLetter();setView(next);});$('chooseJob').onclick=()=>setView('jobs');
  $('search').placeholder='Search filtered jobs…';$('search').oninput=()=>{resetList();renderFilters();};renderFilters();
  $('theme').value=globalThis.jobdeskTheme.get();$('theme').onchange=()=>globalThis.jobdeskTheme.set($('theme').value);
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('#jobFilters,#toggleFilters'))setFiltersOpen(false);});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('jobFilters').hidden){setFiltersOpen(false);$('toggleFilters').focus();}});$('toggleFilters').onclick=()=>setFiltersOpen($('jobFilters').hidden);
  $('queueHint').onclick=()=>guard(toggleProcessing);$('exitSelection').onclick=exitSelection;$('selectPage').onchange=()=>{closeContext();if($('selectPage').checked)pageJobIds.forEach(id=>selectedJobs.add(id));else pageJobIds.forEach(id=>selectedJobs.delete(id));renderJobs();};$('bulkStatus').onclick=showBulkStatus;$('bulkSave').onclick=()=>guard(()=>changeJobStatuses([...selectedJobs],'selected'));$('bulkArchive').onclick=()=>guard(()=>changeJobStatuses([...selectedJobs],'skipped'));
  $('disconnectCodex').onclick=()=>guard(async()=>{await api('codex-connection',{enabled:false});await refresh();await checkHelper();message('Codex disconnected from Jobdesk.');},$('disconnectCodex'));
  $('feedbackButton').onclick=()=>guard(openFeedback);
  $('closeFeedback').onclick=()=>$('feedbackDialog').close();
  $('feedbackText').oninput=()=>{feedbackDraft.text=$('feedbackText').value;if(!demo)chrome.storage.local.set({feedbackDraft}).catch(()=>systemNotice($('feedbackError'),'Could not keep this draft. Copy your text before closing.','warning'));renderFeedback();};
  $('feedbackForm').onsubmit=e=>{e.preventDefault();saveFeedback();};
  $('feedbackDialog').addEventListener('click',e=>{if(e.target!==e.currentTarget)return;const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();});
  $('settingsButton').onclick=()=>guard(async()=>{if(view==='settings')return;await saveLetter();showSettings();});
  const actions={collect,openJob:()=>openUrl(jobTarget(current())),capture:readCurrent,retryJob:()=>retryReview(),saveJob:()=>update({saved:!current().saved}),hideJob:()=>changeJobStatuses([currentJob],current().archived_at?'restore':'skipped'),prepare:prepareAnswers,fill,markApplied:async()=>{await saveLetter();await update({status:'applied'});message('Application saved.');},copyLetter:async()=>{await saveLetter();await navigator.clipboard.writeText($('letterBody').value);message('Letter copied.');},letterPdf:async()=>{await saveLetter();if(!$('letterBody').value.trim())throw Error('Add a cover letter first.');const result=await api('letter-pdf',{id:currentJob});const bytes=Uint8Array.from(atob(result.data),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));try{await chrome.downloads.download({url,filename:coverLetterFilename(current()),saveAs:false,conflictAction:'uniquify'});message('PDF downloaded.');}finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}},research:()=>requestAI('research',{question:$('question').value}),saveDescription:async()=>{await update({description:$('description').value,notes:$('notes').value});message('Description and notes saved.');},checkHelper:companionAction,backup:()=>download('json')};
  for(const [id,fn]of Object.entries(actions))$(id).onclick=()=>{if(demo&&['collect','openJob','capture','fill','letterPdf','research','backup'].includes(id)){message('Preview only. Your data is unchanged.');return;}const menu=$(id).closest('.more');if(menu)menu.open=false;guard(fn,id==='collect'?null:$(id));};
  for(const [id]of Object.entries(actionIcons))actionLabel(id,$(id)?.textContent||'');
  $('profileFiles').onchange=()=>guard(()=>uploadProfileFiles());$('profileContext').oninput=queueSettingsSave;$('profileContext').onblur=()=>guard(saveSettings);setupDrops();checkHelper();$('closeAnswers').onclick=()=>$('answersDialog').close();

  $('letterBody').oninput=()=>{letterDirty=true;letterSaveError='';renderLetter(current(),state.tasks.filter(t=>t.job_id===currentJob&&['queued','running'].includes(t.state)));clearTimeout(letterTimer);letterTimer=setTimeout(()=>guard(saveLetter),600);};$('letterBody').onblur=()=>guard(saveLetter);
  $('viewDescription').onclick=()=>{$('sourceDialog').showModal();document.querySelector('.applyToolbar .more').open=false;};$('closeSource').onclick=()=>$('sourceDialog').close();
  $('sourceDialog').addEventListener('click',e=>{if(e.target!==e.currentTarget)return;const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();});
  $('closeLetterDraft').onclick=()=>$('letterDraftDialog').close();$('keepLetter').onclick=()=>guard(async()=>{await chooseLetter('dismiss');$('letterDraftDialog').close();});$('useLetter').onclick=()=>guard(async()=>{await chooseLetter('use');$('letterDraftDialog').close();});$('undoLetter').onclick=()=>guard(()=>chooseLetter('undo'));
  $('letterDraftDialog').addEventListener('click',e=>{if(e.target===$('letterDraftDialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
  $('addCurrentPage').onclick=()=>guard(async()=>{const tab=await activeTab();await permission(tab);const data=await api('read-job',{tabId:tab.id});$('addUrl').value=data.url||tab.url||'';$('addDescription').value=data.description||'';$('submitAdd').disabled=!$('addUrl').value.trim()&&!$('addDescription').value.trim();message('Page details added. Review, then add the job.');},$('addCurrentPage'));
  $('addButton').onclick=()=>guard(async()=>{if(view==='settings')await saveSettings();await saveLetter();$('submitAdd').disabled=!$('addUrl').value.trim()&&!$('addDescription').value.trim();$('addDialog').showModal();$('addUrl').focus();});$('cancelAdd').onclick=()=>{$('addDialog').close();};
  for(const id of ['addUrl','addDescription'])$(id).oninput=()=>{$('submitAdd').disabled=!$('addUrl').value.trim()&&!$('addDescription').value.trim();};
  $('cancelCapture').onclick=()=>$('captureDialog').close();$('captureDialog').addEventListener('close',()=>{captureDraft=null;});$('captureForm').onsubmit=e=>{e.preventDefault();guard(commitCapture,$('confirmCapture'));};
  $('addForm').onsubmit=e=>{e.preventDefault();guard(async()=>{await addLink($('addUrl').value.trim(),$('addDescription').value.trim());$('addDialog').close();$('addForm').reset();},$('submitAdd'));};
  $('importFile').onchange=()=>guard(async()=>{const f=$('importFile').files[0];if(!f)return;const r=await api('import',{content:await f.text(),format:f.name.split('.').pop().toLowerCase()});await refresh();message(`Imported ${r.imported} records · ${r.invalid} unrecognized.`);});
  if(!demo){chrome.runtime.onMessage.addListener(msg=>{if(msg.type==='changed')refresh();});setInterval(renderQueue,1000);setInterval(()=>{if(!helperConnected&&!$('checkHelper').disabled)checkHelper();},15000);}
  if(demo)showDemoScenario();else{restoreOpenPageLocation();chrome.tabs.onActivated.addListener(restoreOpenPageLocation);chrome.tabs.onUpdated.addListener((id,change)=>{if(change.status==='complete')restoreOpenPageLocation();});}
}
function showDemoScenario(){
 const scenario=demo.scenario,j=current();if(scenario==='feedback')openFeedback();
 if(scenario==='settings'){showSettings();return;}
 if(['application','reviewing','paused','review-error','letter-error','outdated-letter','new-draft','description'].includes(scenario)){letterEditorJob=j.id;$('letterBody').value=j.letter||'';setView('apply');}
 if(scenario==='filters')setFiltersOpen(true);
 if(scenario==='selection'){startSelection(state.jobs[0]);toggleSelected(state.jobs[1].id);}
 if(scenario==='menu'){const row=$('jobs').querySelector('.job'),r=row.getBoundingClientRect();showContext(state.jobs[0],row,r.right-16,r.top+24);}
 if(scenario==='add')$('addDialog').showModal();
 if(scenario==='description')$('sourceDialog').showModal();
}
setActionRunner(guard);
init().catch(e=>message(e.message,true));
