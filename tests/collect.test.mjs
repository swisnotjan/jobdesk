import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {cleanJobTitle,mergeJob} from '../extension/store.js';
const source=(await readFile(new URL('../extension/collect.js',import.meta.url),'utf8')).replace('export async function','async function');
const card=(id,title,company='Example',place='Berlin (Remote)')=>`<div role="button" componentkey="job-card-component-ref-${id}"><div componentkey="job-card-component-ref-${id}"><p><span class="visually-hidden">Selected, ${title} (Verified job)</span><span aria-hidden="true">${title}</span></p><p>${company}</p><p>${place}</p><button aria-label="Dismiss ${title.replaceAll('"','&quot;')} job">×</button><p>Viewed · Easy Apply</p></div></div>`;
async function collect(html,url='https://www.linkedin.com/jobs/search-results/?keywords=Design',setup=()=>{},options={}){
 const {document,window}=parseHTML(`<html><head><title>Jobs</title></head><body>${html}</body></html>`);
 for(const a of document.querySelectorAll('a[href]'))a.href=new URL(a.getAttribute('href'),url).href;
 Object.defineProperty(window.HTMLElement.prototype,'getClientRects',{value:()=>[{}],configurable:true});
 const scrolling={clientHeight:700,scrollHeight:700,scrollLeft:0};Object.defineProperty(scrolling,'scrollTop',{get:()=>0,set:()=>{}});document.scrollingElement=scrolling;
 setup(document,window);
 const ctx=vm.createContext({document,location:new URL(url),Node:window.Node,DOMParser:window.DOMParser,AbortController,DOMException,URL,Map,Set,Date,__jobdeskScrapeStops:new Set(options.stop?[options.runId]:[]),getComputedStyle:e=>({visibility:'visible',display:'block',overflowY:e.id==='results'?'auto':'visible'}),setTimeout:fn=>{queueMicrotask(fn);return 0;},clearTimeout:()=>{}});
 return vm.runInContext(source+';collectPage('+JSON.stringify(options)+')',ctx);
}
test('SDUI component IDs: no clicks, no duplicate labels, preserve DOM order',async()=>{
 const result=await collect(card('4480466324','Senior Product Designer','Flash Pack','London (Remote)')+card('4482741796','Product Designer, AI-Native Products (Staff-Level / L6)','Synthesia','London (Hybrid)'));
 assert.equal(result.error,undefined);assert.equal(result.items.length,2);assert.equal(result.unresolved,0);
 assert.deepEqual(Array.from(result.items,j=>j.url),['https://www.linkedin.com/jobs/view/4480466324/','https://www.linkedin.com/jobs/view/4482741796/']);
 assert.equal(result.items[0].title,'Senior Product Designer');assert.equal(result.items[1].company,'Synthesia');assert.equal(result.items[1].location,'London (Hybrid)');
});
test('classic cards: duplicate accessible role and employer logo links',async()=>{
 const r=await collect(`<ul><li class="scaffold-layout__list-item" data-occludable-job-id="4480000001"><a href="/jobs/view/4480000001/" class="job-card-list__title--link"><span aria-hidden="true">UX Designer</span><span class="visually-hidden">UX Designer with verification</span></a><div class="artdeco-entity-lockup__subtitle">Acme</div><span class="job-card-container__metadata-item">Paris, France</span></li></ul>`);
 assert.equal(r.items.length,1);assert.equal(r.items[0].title,'UX Designer');assert.equal(r.items[0].company,'Acme');
});
test('currentJobId navigation is not a vacancy card',async()=>{
 const r=await collect('<a href="/jobs/search-results/?currentJobId=4480000001#">How AI search works</a><a href="/jobs/search-results/?currentJobId=4480000001">Full-time</a>');assert.equal(r.items.length,0);
});
test('hh only vacancy links; employer name never becomes role',async()=>{
 const r=await collect(`<div data-qa="vacancy-serp__vacancy"><a href="/employer/123">Employer</a><h2><a data-qa="serp-item__title" href="/vacancy/123456789">Продуктовый дизайнер</a></h2><span data-qa="vacancy-serp__vacancy-employer">Employer</span><span data-qa="vacancy-serp__vacancy-address">Москва, улица Ленина, 1</span></div>`,'https://hh.ru/search/vacancy');assert.equal(r.items.length,1);assert.equal(r.items[0].title,'Продуктовый дизайнер');assert.equal(r.items[0].location,'Москва');
});
test('safe cleanup and re-scrape retain real history provenance and workflow',()=>{
 assert.equal(cleanJobTitle('Selected, Product Designer (Verified job) Product Designer'),'Product Designer');assert.equal(cleanJobTitle('Product Owner — Content &amp; Conversion'),'Product Owner — Content & Conversion');
 const state={jobs:[{id:'linkedin:4480000001',url:'https://www.linkedin.com/jobs/view/4480000001/',title:'Old noisy title',description:'x'.repeat(200),status:'interview',letter:'Keep',facts:{history_import:{inbox:[{raw:'Keep source'}]}}}]};
 mergeJob(state,{url:'https://www.linkedin.com/jobs/view/4480000001/',title:'UX Designer',company:'Acme',method:'LinkedIn job card',facts:{jobLocationType:'TELECOMMUTE'}});
 assert.equal(state.jobs[0].title,'UX Designer');assert.equal(state.jobs[0].status,'interview');assert.equal(state.jobs[0].letter,'Keep');assert.equal(state.jobs[0].facts.history_import.inbox[0].raw,'Keep source');
});

test('selected detail panel outside the results must not add a stale vacancy',async()=>{const r=await collect(card('4480000001','UX Designer')+'<aside><h1><a href="/jobs/view/4480000099/">Old selected vacancy</a></h1></aside>');assert.equal(r.items.length,1);assert.equal(r.items[0].url,'https://www.linkedin.com/jobs/view/4480000001/');});

test('virtualized list: collect every viewport in order and restore scroll',async()=>{
 let viewport,position=300;const r=await collect('<div id="results"></div>',undefined,document=>{viewport=document.querySelector('#results');Object.defineProperties(viewport,{clientHeight:{value:300},scrollHeight:{value:1200},scrollLeft:{value:0,writable:true},scrollTop:{get:()=>position,set:value=>{position=Math.min(900,Math.max(0,value));const start=Math.floor(position/150);viewport.innerHTML=[start,start+1].map(i=>card(String(4480000000+i),'Designer '+i)).join('');}}});viewport.scrollTop=300;});
 assert.equal(r.items.length,8);assert.deepEqual(Array.from(r.items,j=>j.title),Array.from({length:8},(_,i)=>'Designer '+i));assert.equal(position,300);assert.equal(r.limited,false);
});
test('cancel before reading returns a stopped result without collecting jobs',async()=>{const r=await collect(card('4480000001','UX Designer'),undefined,()=>{},{runId:'stop-fixture',stop:true});assert.equal(r.stopped,true);assert.equal(r.items.length,0);});

test('HireHi cards use role/company labels, omit company/navigation links, preserve order',async()=>{
 const r=await collect(`<nav><a href="/companies/bjak">Companies</a></nav><a class="job-card" href="/design/mobile-ui-designer-224203"><div class="job-company-name-text">Bjak</div><div class="job-published-date">Today</div><div class="job-title">Mobile UI Designer</div><div class="job-format">удалённо</div></a><a class="job-card" href="/design/product-designer-224204"><div class="job-company-name-text">Other</div><div class="job-title">Product Designer</div></a>`,'https://hirehi.ru/vacancies/design');
 assert.equal(r.items.length,2);assert.equal(r.items[0].title,'Mobile UI Designer');assert.equal(r.items[0].company,'Bjak');assert.equal(r.items[1].company,'Other');
});
test('HireHi current job header supplies missing structured metadata',async()=>{
 const r=await collect(`<header><a class="vacancy-company-name-text" href="/companies/bjak">Bjak</a><h1 class="vacancy-title">Mobile UI Designer</h1><dl><div class="va-prop"><dt>страна</dt><dd>Великобритания</dd></div><div class="va-prop"><dt>формат</dt><dd>удалённо</dd></div></dl></header>`,'https://hirehi.ru/design/mobile-ui-designer-224203');assert.equal(r.items.length,1);assert.equal(r.items[0].title,'Mobile UI Designer');assert.equal(r.items[0].company,'Bjak');assert.equal(r.items[0].location,'Великобритания · удалённо');
});
