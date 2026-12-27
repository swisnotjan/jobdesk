// Injected only into the tab chosen by the user. No model, fetch, private APIs,
// pagination, new tabs, form controls, or cross-origin iframe access.
export async function collectPage(options={}){
  try{
  const started=Date.now(),startUrl=location.href,roots=[document],seenRoots=new Set(roots);
  const controls=globalThis.__jobdeskScrapes??=new Map(),stops=globalThis.__jobdeskScrapeStops??=new Set(),controller=new AbortController();if(options.runId)controls.set(options.runId,controller);if(stops.has(options.runId))controller.abort();
  const check=()=>{if(controller.signal.aborted)throw new DOMException('Scraping stopped.','AbortError');};
  const sleep=ms=>new Promise((resolve,reject)=>{check();const abort=()=>{clearTimeout(timer);reject(new DOMException('Scraping stopped.','AbortError'));};const timer=setTimeout(()=>{controller.signal.removeEventListener('abort',abort);resolve();},ms);controller.signal.addEventListener('abort',abort,{once:true});});
  const normal=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}+#]+/gu,' ').trim();
  const linkedIn=/(^|\.)linkedin\.com$/.test(location.hostname),hh=/(^|\.)hh\.ru$/.test(location.hostname),hirehi=/(^|\.)hirehi\.ru$/.test(location.hostname);
  const pageKey=value=>{const u=new URL(value);u.searchParams.delete('currentJobId');u.hash='';u.searchParams.sort();return u.href;};
  const samePage=()=>pageKey(location.href)===pageKey(startUrl);
  const careerContext=/jobs|careers|vacanc|open roles|open positions|ваканс|работ[аы]/i.test(location.pathname+' '+document.title+' '+document.querySelector('h1')?.innerText);
  const query=selector=>roots.flatMap(r=>Array.from(r.querySelectorAll(selector)));
  let discoveredAt=0;function discover(){if(Date.now()-discoveredAt<1000)return;discoveredAt=Date.now();for(let i=0;i<roots.length;i++)for(const e of roots[i].querySelectorAll('*')){let shadow=e.shadowRoot;if(!shadow&&e.namespaceURI==='http://www.w3.org/1999/xhtml'){try{shadow=globalThis.chrome?.dom?.openOrClosedShadowRoot?.(e);}catch{}}if(shadow&&!seenRoots.has(shadow)){seenRoots.add(shadow);roots.push(shadow);}if(e.tagName==='IFRAME'){try{const d=e.contentDocument;if(d&&!seenRoots.has(d)){seenRoots.add(d);roots.push(d);}}catch{}}}}
  const visible=e=>!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
  const clean=t=>String(t||'').trim().replace(/\s+/g,' ').replace(/^Selected,?\s*/i,'').replace(/\s*\(Verified job\)/ig,'').replace(/\s*(with verification|с подтверждением).*$/i,'').slice(0,300);
  const generic=t=>!t||t.length<3||/^(full.time|part.time|apply|apply now|easy apply|save|view job|view (?:all )?(?:jobs|openings|positions)|show all|all jobs|jobs|careers|learn more|подробнее|откликнуться|сохранить|все вакансии|verified job|promoted|рекламируемая вакансия)(?:\s*[→›»])?$/i.test(t);
  const urlOf=(raw,base=location.href)=>{try{const u=new URL(raw,base);if(!/^https?:$/.test(u.protocol)||u.username||u.password)return null;u.hash='';return u.href;}catch{return null;}};
  const linkedJobURL=raw=>{const url=urlOf(raw);if(!url)return null;const u=new URL(url);if(!/(^|\.)linkedin\.com$/.test(u.hostname))return null;const id=u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/)?.[1]||(/^\/jobs\/(?:search|search-results)\/?$/.test(u.pathname)&&u.searchParams.get('currentJobId'));return /^\d+$/.test(id||'')?'https://www.linkedin.com/jobs/view/'+id+'/':null;};
  const linkedLinks='a[href*="/jobs/view/"],a[href*="currentJobId="]';
  const linkedCards='[data-job-id],[data-occludable-job-id],.jobs-search-results__list-item,.scaffold-layout__list-item,.job-card-container,[componentkey^="job-card-component-ref-"],[data-entity-urn*="jobPosting"],[data-href*="/jobs/view/"],[data-url*="/jobs/view/"],[data-chameleon-result-urn*="jobPosting"]';
  // Read one visual label, not its duplicate screen-reader label or icon captions.
  const labelText=node=>{
    if(!node)return '';
    const visual=node.querySelector('[aria-hidden="true"]');
    if(visual?.textContent?.trim())return clean(visual.textContent);
    const copy=node.cloneNode(true);copy.querySelectorAll('button,svg,[role=img],.visually-hidden,.sr-only,.screen-reader-text').forEach(e=>e.remove());
    return clean(copy.textContent);
  };
  const dismissedTitle=card=>{const label=card.querySelector('button[aria-label^="Dismiss "],[role=button][aria-label^="Dismiss "]')?.getAttribute('aria-label')||'';return clean(label.match(/^Dismiss (.+) job$/i)?.[1]);};
  const keyOf=url=>{const u=new URL(url);if(/(^|\.)linkedin\.com$/.test(u.hostname)){const id=u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d+)/)?.[1]||u.searchParams.get('currentJobId');if(id)return 'linkedin:'+id;}if(/(^|\.)hh\.ru$/.test(u.hostname)){const id=u.pathname.match(/\/vacancy\/(\d+)/)?.[1];if(id)return 'hh:'+id;}for(const k of [...u.searchParams.keys()])if(/^utm_|^(trk|trackingId|refId)$/i.test(k))u.searchParams.delete(k);u.searchParams.sort();return u.href.replace(/\/$/,'');};
  const items=new Map(),unresolved=new Map();let originalSelection=null;let recognized=0,blocked=false;
  function add(item){if(generic(item.title))return;const url=linkedIn?linkedJobURL(item.url):urlOf(item.url);if(!url)return;const target=new URL(url);if(hh&&!/\/vacancy\/\d+(?:[/?]|$)/.test(target.pathname))return;const key=keyOf(url),old=items.get(key);if(!old||!!item.description&&!old.description)items.set(key,{...item,url,title:clean(item.title),description:(item.description||'').slice(0,200000),description_truncated:(item.description||'').length>200000});else for(const field of ['company','location'])if(!old[field]&&item[field])old[field]=item[field];}
  function readHireHi(){
    if(!hirehi)return;
    for(const card of query('a.job-card[href]')){
      if(!visible(card))continue;
      const title=labelText(card.querySelector('.job-title'));
      const company=labelText(card.querySelector('.job-company-name-text,.job-company-name'));
      const place=labelText(card.querySelector('.job-location,.job-country'));
      const format=labelText(card.querySelector('.job-format'));
      recognized++;add({url:card.href,title,company,location:[place,format].filter(Boolean).join(' · '),published_at:card.querySelector('[data-date]')?.getAttribute('data-date')||null,method:'HireHi job card'});
    }
    const title=document.querySelector('h1.vacancy-title,h1.va-h1');
    if(title){
      const props=[...document.querySelectorAll('.va-prop')];
      const value=label=>labelText(props.find(p=>labelText(p.querySelector('dt')).toLowerCase()===label)?.querySelector('dd'));
      recognized++;add({url:startUrl,title:labelText(title),company:labelText(document.querySelector('.vacancy-company-name-text,.va-company-name')),location:[value('город')||value('страна'),value('формат')].filter(Boolean).join(' · '),method:'HireHi job page'});
    }
  }
  function jsonJobs(value,base,out){
    if(!value||typeof value!=='object')return;
    if(Array.isArray(value)){for(const v of value)jsonJobs(v,base,out);return;}
    if([value['@type']].flat().some(t=>String(t).split('/').pop()==='JobPosting'))out.push({value,base});
    for(const k of ['@graph','itemListElement','item','mainEntity','mainEntityOfPage'])if(value[k]&&typeof value[k]==='object')jsonJobs(value[k],base,out);
  }
  function closestCard(a){
    const explicit=a.closest('li,article,[role=listitem],[data-job-id],[data-qa="vacancy-serp__vacancy"]');if(explicit)return explicit;
    let e=a.parentElement;
    for(let depth=0;e&&depth<6;depth++,e=e.parentElement){
      if((e.innerText||'').length>5000)break;
      if(e.querySelector('a[href*="/employer/"],a[href*="linkedin.com/company/"]'))return e;
      if(/(?:vacancy|job|position|opening)[-_]/i.test(String(e.className)+' '+e.getAttribute('data-qa'))&&e.querySelectorAll('a[href*="/vacancy/"],a[href*="/jobs/view/"]').length<=2)return e;
    }
    return a.parentElement;
  }
  function cardInfo(card){const lines=(card.innerText||'').split('\n').map(clean).filter(Boolean);const heading=card.querySelector('h1,h2,h3,h4,[data-qa="serp-item__title"],.job-card-list__title,[itemprop=title]');const title=clean(heading?.innerText||card.querySelector('a[href*="/jobs/view/"]')?.innerText||lines[0]);const company=card.querySelector('[itemprop="hiringOrganization"],.artdeco-entity-lockup__subtitle,.job-card-container__primary-description,[data-qa="vacancy-serp__vacancy-employer"],a[href*="/employer/"],a[href*="linkedin.com/company/"]')?.innerText?.trim()||lines[1]||'';return {title,company:normal(company).startsWith(normal(title))&&/[·|]/.test(company)?clean(company.split(/[·|]/).slice(1).join(' · ')):clean(company),location:clean(card.querySelector('[itemprop=jobLocation],.job-card-container__metadata-item,[data-qa="vacancy-serp__vacancy-address"]')?.innerText||lines[2]||'')};}
  function linkedInfo(card){
    const paragraphs=[...card.querySelectorAll('p')].map(labelText).filter(Boolean);
    const titleNode=card.querySelector('.job-card-list__title--link,.job-card-list__title,.job-card-container__link,[itemprop=title],h3,h2,h4');
    const title=dismissedTitle(card)||labelText(titleNode)||paragraphs[0]||labelText(card.querySelector('a[href*="/jobs/view/"]'));
    const companyNode=card.querySelector('.artdeco-entity-lockup__subtitle,.job-card-container__primary-description,.base-search-card__subtitle,a[href*="/company/"]');
    const placeNode=card.querySelector('.job-card-container__metadata-item,.job-search-card__location,[itemprop=jobLocation]');
    // SDUI cards expose three paragraphs: role, company, location. Read textContent
    // because content-visibility can hide off-screen innerText while keeping the data.
    let company=labelText(companyNode),place=labelText(placeNode);
    if(paragraphs.length>=3){
      if(!company)company=paragraphs[1];if(!place)place=paragraphs[2];
      const combined=paragraphs[1];if(combined.includes('·')){const [org,...parts]=combined.split('·');company=company||clean(org);if(!placeNode){company=clean(org);place=clean(parts.join(' · '));}}
    }else if(paragraphs[1]?.includes('·')){const [org,...parts]=paragraphs[1].split('·');company=company||clean(org);place=place||clean(parts.join(' · '));}
    return {title,company,location:place};
  }
  function fromAttributes(card){
    if(linkedIn){const own=linkedJobURL(card.getAttribute('href'));if(own)return own;for(const a of card.querySelectorAll(linkedLinks)){const url=linkedJobURL(a.href);if(url)return url;}}
    for(const a of card.querySelectorAll('a[href*="/jobs/view/"],a[href*="/vacancy/"]')){const url=urlOf(a.href);if(url)return url;}
    for(const e of [card,...card.querySelectorAll('[data-href],[data-url],[data-job-id],[data-occludable-job-id],[data-entity-urn],[data-view-tracking-scope],[data-chameleon-result-urn],[componentkey]')])for(const attr of e.attributes){const value=attr.value;if(/^(data-href|data-url)$/.test(attr.name)&&/\/jobs\/view\/(?:[^/]*-)?\d+/.test(value))return urlOf(value);let m=value.match(/(?:job-card-component-ref-|JobCardFrameworkImpl\w*State_)(\d{6,})/);if(!m)m=value.match(/(?:fsd_jobPosting|jobPosting|jobPostingId)[^0-9]{0,20}(\d{6,})/);if(!m&&/^(?:data-)?(?:job-id|occludable-job-id)$/.test(attr.name))m=value.match(/^(\d{6,})$/);if(m&&linkedIn)return 'https://www.linkedin.com/jobs/view/'+m[1]+'/';}
    return null;
  }
  function boardCard(element){
    let card=element;
    for(let i=0;card&&i<9;card=card.parentElement,i++){
      if(card===document.body)break;
      const links=[...card.querySelectorAll(hh?'a[href*="/vacancy/"]':'a[href*="/jobs/view/"]')],ids=new Set(links.map(a=>a.href.match(hh?/\/vacancy\/(\d+)/:/\/jobs\/view\/(?:[^/]*-)?(\d+)/)?.[1]).filter(Boolean));
      if(ids.size>1)break;
      if(card.matches('[data-qa="vacancy-serp__vacancy"],.vacancy-serp-item,article,li,[role=listitem],[data-job-id],[data-occludable-job-id]'))return card;
      if(ids.size===1&&card.querySelector(hh?'[data-qa="vacancy-serp__vacancy-employer"],a[href*="/employer/"]':'.artdeco-entity-lockup__subtitle,.job-card-container__primary-description,a[href*="/company/"]'))return card;
    }
    return closestCard(element);
  }
  function readBoards(){
    if(hh){for(const a of query('a[href*="/vacancy/"]')){
      if(!/\/vacancy\/\d+(?:[/?]|$)/.test(new URL(a.href).pathname))continue;
      let card=boardCard(a);const ids=new Set([...card.querySelectorAll('a[href*="/vacancy/"]')].map(link=>link.href.match(/\/vacancy\/(\d+)/)?.[1]).filter(Boolean));if(ids.size>1)card=a.parentElement;const titleLink=card.querySelector('a[data-qa="serp-item__title"],a[data-qa="vacancy-serp__vacancy-title"],h2 a[href*="/vacancy/"],h3 a[href*="/vacancy/"]')||a;
      const title=clean(titleLink.innerText||titleLink.getAttribute('title')||titleLink.getAttribute('aria-label'));
      const company=clean(card.querySelector('[data-qa="vacancy-serp__vacancy-employer"],a[data-qa="vacancy-serp__vacancy-employer-text"],a[href*="/employer/"]')?.innerText);
      const address=card.querySelector('[data-qa="vacancy-serp__vacancy-address"],[data-qa="vacancy-serp__vacancy-address-text"],[itemprop="addressLocality"]');
      const city=clean(address?.getAttribute('content')||address?.innerText||'').split(/[,·\n]/)[0].trim();
      recognized++;add({url:a.href,title,company,location:city,method:'hh vacancy card'});
    }return;}
    if(!linkedIn)return;
    const cards=new Set(query(linkedCards).map(e=>e.closest('[role=button][componentkey^="job-card-component-ref-"]')||e));
    const knownCards=[...cards];
    for(const a of query(linkedLinks))if(linkedJobURL(a.href)&&(!a.href.includes('currentJobId=')||a.querySelectorAll('p').length>=2)){
      const owner=knownCards.find(card=>card===a||card.contains(a));
      // A stale selected detail panel may show a job outside this results page.
      if(knownCards.length&&!owner)continue;
      cards.add(owner||(a.querySelectorAll('p').length>=2?a:boardCard(a)));
    }
    // Some new layouts expose a same-document card button rather than a link.
    for(const dismiss of query('button[aria-label],[role=button][aria-label]'))if(/^(?:Dismiss .+ job|Скрыть .+ ваканси|Закрыть .+ ваканси)/i.test(dismiss.getAttribute('aria-label')||'')){
      let card=dismiss.parentElement;while(card&&card!==document.body&&!card.matches('[role=button],li,article,[data-job-id],[data-occludable-job-id]'))card=card.parentElement;
      if(card&&card!==document.body)cards.add(card);
    }
    for(const card of [...cards].sort((a,b)=>a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1)){
      if(card.querySelectorAll('button[aria-label^="Dismiss "]').length>1)continue;
      const item=linkedInfo(card);if(generic(item.title))continue;recognized++;
      const url=fromAttributes(card);if(url)add({...item,url,method:'LinkedIn job card'});
      else{const key=item.title+'\n'+item.company+'\n'+item.location,previous=unresolved.get(key);if(!previous?.resolved)unresolved.set(key,{...item,card});}
    }
  }
  function read(){
    check();discover();
    const structured=[];
    for(const r of roots)for(const el of r.querySelectorAll('script[type="application/ld+json"]')){try{jsonJobs(JSON.parse(el.textContent),r.URL||startUrl,structured);}catch{}}
    for(const {value,base}of structured){
      recognized++;const url=value.url||(structured.length===1&&!/\/search[/?]/i.test(startUrl)?base:null);if(!url)continue;
      const d=new DOMParser().parseFromString(value.description||'','text/html');
      const place=[value.jobLocation].flat().filter(Boolean).map(p=>{const a=p.address||{};return [a.addressLocality,a.addressRegion,typeof a.addressCountry==='string'?a.addressCountry:a.addressCountry?.name].filter(Boolean).join(', ');}).join(' / ');
      add({url,title:value.title,company:value.hiringOrganization?.name||'',location:place,description:d.body.textContent||'',published_at:value.datePosted||null,expires_at:value.validThrough||null,facts:Object.fromEntries(['jobLocationType','applicantLocationRequirements','employmentType','baseSalary','identifier','skills','jobLocation'].filter(k=>value[k]!=null).map(k=>[k,value[k]])),method:'JobPosting'});
    }
    for(const card of query('[itemscope][itemtype$="/JobPosting"]')){recognized++;const value=p=>card.querySelector('[itemprop="'+p+'"]')?.getAttribute('content')||card.querySelector('[itemprop="'+p+'"]')?.textContent||'';add({url:card.querySelector('[itemprop=url]')?.href||startUrl,title:value('title'),company:value('hiringOrganization'),location:value('jobLocation'),description:value('description'),method:'microdata'});}
    readBoards();readHireHi();
    if(linkedIn||hh||hirehi)return;
    for(const a of query('a[href],[data-href],[data-url],[data-job-url]')){
      if(!visible(a)||a.closest('header,footer,nav,[role=navigation]'))continue;
      const url=urlOf(a.getAttribute('href')||a.getAttribute('data-job-url')||a.getAttribute('data-href')||a.getAttribute('data-url'));if(!url||url===startUrl.split('#')[0]||/\/(?:employer|compan(?:y|ies)|organizations?|recruiters?)\//i.test(new URL(url).pathname))continue;
      const known=/linkedin\.com\/jobs\/view\/|hh\.ru\/vacancy\/\d+|(?:boards|job-boards)\.greenhouse\.io\/[^/]+\/jobs\/|jobs\.(?:eu\.)?lever\.co\/[^/]+\/|jobs\.ashbyhq\.com\/[^/]+\/[^/?]+|jobs\.smartrecruiters\.com\/[^/]+\/\d|\.myworkdayjobs\.com\/.*\/job\/|apply\.workable\.com\/[^/]+\/j\/|\.teamtailor\.com\/jobs\/\d|\.jobs\.personio\.[^/]+\/job\/\d/i.test(url);
      const repeated=closestCard(a),heading=a.querySelector('h2,h3,h4,strong,[data-qa="serp-item__title"]');
      let title=clean(heading?.innerText||a.getAttribute('aria-label')||a.innerText);
      if(generic(title)&&known)title=clean(repeated?.querySelector('h2,h3,h4,[itemprop=title]')?.innerText);
      if(generic(title))continue;
      const looksJob=known||/\/(jobs?|careers?|vacanc(?:y|ies)|positions?|openings?|stellen|recruitment)(\/|[?#-])/i.test(url)||/[?&](job|gh_jid|position|vacancy)(Id|_id)?=/i.test(url);
      if(!looksJob&&(!careerContext||!a.closest('li,article,[role=listitem]')||repeated.querySelectorAll('a[href]').length>5))continue;
      recognized++;const context=repeated?cardInfo(repeated):{};add({url,title,company:context.company||'',location:context.location||'',method:known?'board DOM':'DOM'});
    }
  }
  const positions=new Map();let steps=0,limited=false,stopped=false;
  async function resolveVisible(){
    if(!linkedIn)return;
    for(const item of unresolved.values()){
      check();if(item.resolved||item.failed||!item.card.isConnected)continue;
      if(Date.now()-started>90000){limited=true;break;}
      if(normal(linkedInfo(item.card).title)!==normal(item.title))continue;
      const target=item.card.closest('[role=button],button')||item.card.querySelector('[role=button][tabindex],button[aria-label^="Select"],button[aria-label^="Выбрать"]');
      if(!target||target.closest('a[href]')||/apply|submit|save|dismiss|отклик|сохран|скрыть/i.test(target.getAttribute('aria-label')||''))continue;
      const before=new URL(location.href).searchParams.get('currentJobId'),wasSelected=target.getAttribute('aria-selected')==='true'||item.card.matches('.jobs-search-results__list-item--active')||/^Selected[, ]|^Выбран/i.test(target.getAttribute('aria-label')||'');target.click();let id=null;
      for(let i=0;i<35;i++){
        await sleep(100);if(!samePage()){blocked=true;break;}
        const candidate=new URL(location.href).searchParams.get('currentJobId');
        const detail=query('.job-details-jobs-unified-top-card__job-title,.jobs-unified-top-card__job-title,h1').map(e=>normal(e.innerText));
        const title=normal(item.title),matches=detail.some(t=>t===title||t.length>=12&&title.startsWith(t))||normal(document.title).includes(title);
        if(candidate&&/^\d+$/.test(candidate)&&matches&&(candidate!==before||wasSelected)){id=candidate;break;}
      }
      if(id){item.resolved=true;add({...item,card:undefined,url:'https://www.linkedin.com/jobs/view/'+id+'/',method:'LinkedIn selected card'});}else item.failed=true;
      if(blocked)break;
    }
  }
  try{
    await sleep(0);discover();
    originalSelection=query('[aria-selected="true"],[aria-current="true"],button,[role=button]').find(e=>/^Selected[, ]/i.test(e.getAttribute('aria-label')||e.innerText||'')||e.getAttribute('aria-selected')==='true'&&!!fromAttributes(e));
    const candidates=query('main,[role=main],section,ul,[role=list],div').filter(e=>visible(e)&&e.clientHeight>150&&e.scrollHeight>e.clientHeight+50&&/(auto|scroll)/.test(getComputedStyle(e).overflowY));
    const jobSelector=linkedIn?linkedCards+',a[href*="/jobs/view/"],[role=button]:has(button[aria-label^="Dismiss "])':hh?'a[href*="/vacancy/"]':null;
    let relevant=jobSelector?candidates.filter(e=>e.querySelector(jobSelector)):candidates;
    if(linkedIn){const resultViews=relevant.filter(e=>e.querySelector(linkedCards+',button[aria-label^="Dismiss "]'));if(resultViews.length)relevant=resultViews;}
    // Prefer the actual result viewport over its page/layout ancestors.
    const nested=relevant.filter(e=>!relevant.some(other=>other!==e&&e.contains(other)));
    const scrolls=[...nested];if(!scrolls.length||!linkedIn)scrolls.push(document.scrollingElement);
    for(const scroller of [...new Set(scrolls)].filter(Boolean).slice(0,6)){
      positions.set(scroller,{top:scroller.scrollTop,left:scroller.scrollLeft});scroller.scrollTop=0;await sleep(300);read();await resolveVisible();let stable=0;
      for(let i=0;i<160;i++){
        check();if(!samePage()){blocked=true;break;}if(Date.now()-started>90000){limited=true;break;}
        const before=scroller.scrollTop,size=items.size;scroller.scrollTop+=Math.max(250,scroller.clientHeight*.65);await sleep(300);read();await resolveVisible();steps++;
        if(scroller.scrollTop===before&&items.size===size){await sleep(700);read();await resolveVisible();stable=items.size===size?stable+1:0;}else stable=0;if(stable>=3)break;
      }
      if(scroller.scrollTop+scroller.clientHeight<scroller.scrollHeight-3)limited=true;if(blocked)break;
    }
    await resolveVisible();
  }catch(e){if(e.name==='AbortError')stopped=true;else throw e;}finally{
    if(originalSelection?.isConnected&&samePage()&&location.href!==startUrl){originalSelection.click();await new Promise(r=>setTimeout(r,100));}
    for(const [el,pos]of positions){el.scrollTop=pos.top;el.scrollLeft=pos.left;}
  }
  const noLinks=[...unresolved.values()].filter(j=>!j.resolved&&!Array.from(items.values()).some(x=>x.title===j.title&&x.company===j.company&&x.location===j.location)).length;
  return {url:startUrl,title:document.title,items:[...items.values()].map(({card,...j})=>j),recognized,limited,unresolved:noLinks,steps,scope:'current-page',elapsed:Date.now()-started,blocked,stopped};
  }catch(e){return {error:'Не удалось прочитать страницу: '+(e.message||String(e))};}
}
