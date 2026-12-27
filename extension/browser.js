export async function readPage(mode,options={}) {
  const control=options.runId?globalThis.__jobdeskScrapes?.get(options.runId):null;
  const check=()=>{if(control?.signal.aborted||globalThis.__jobdeskScrapeStops?.has(options.runId))throw new DOMException('Scraping stopped.','AbortError');};
  const pause=ms=>new Promise((resolve,reject)=>{check();const done=()=>{control?.signal.removeEventListener('abort',abort);resolve();},abort=()=>{clearTimeout(timer);reject(new DOMException('Scraping stopped.','AbortError'));};const timer=setTimeout(done,ms);control?.signal.addEventListener('abort',abort,{once:true});});
  const visible=el=>!!(el.getClientRects().length) && getComputedStyle(el).visibility!=='hidden';
  const label=el=>(Array.from(el.labels||[]).map(x=>x.innerText).join(' ') || el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby')||'').split(/\s+/).map(id=>document.getElementById(id)?.innerText||'').join(' ') || el.placeholder || el.name || el.id || '').trim().slice(0,600);
  if (mode==='links') {
    const found=new Map();
    for (const a of document.querySelectorAll('a[href]')) {
      const url=a.href;
      if (!/^https?:/.test(url)) continue;
      if (!(/linkedin\.com\/jobs\/view\//.test(url)||/hh\.ru\/vacancy\/\d+/.test(url)||/(job-boards|boards)\.greenhouse\.io\/[^/]+\/jobs\//.test(url)||/jobs\.(eu\.)?lever\.co\/[^/]+\/[a-z0-9-]{20}/.test(url)||/jobs\.ashbyhq\.com\/[^/]+\/[a-z0-9-]{20}/.test(url))) continue;
      let key=url;const id=url.match(/(?:jobs\/view|vacancy)\/(\d+)/);if(id) key=id[1];
      const title=(a.querySelector('strong,h3,h2')?.innerText||a.getAttribute('aria-label')||a.innerText||'').trim().replace(/\s+/g,' ').replace(/\s*(with verification|с подтверждением).*$/i,'').slice(0,300);
      const meaningful=t=>t.length>3&&!/^(full.time|part.time|apply|easy apply|save|promoted|verified|view job|откликнуться|сохранить|полная занятость|[0-9]+)$/i.test(t);
      if (meaningful(title)&&(!found.has(key)||!meaningful(found.get(key).title))) found.set(key,{url,title});
    }
    return Array.from(found.values());
  }
  if(options.strict){
    const path=location.pathname,text=(document.body.innerText||'').slice(0,12000);
    if(/captcha|challenge|checkpoint/i.test(path)||document.querySelector('iframe[src*="captcha"],#captcha,[data-qa="captcha"]')||/verify you are human|подтвердите.{0,30}(человек|не робот)/i.test(text))return {error_code:'access_blocked',error:'The site requires a verification check.'};
    if(/\/(login|signin|authwall)(?:[/?]|$)/i.test(path))return {error_code:'sign_in',error:'This page requires sign-in.'};
  }
  const aboutHeading=()=>Array.from(document.querySelectorAll('h1,h2,h3,h4,[role=heading],p,span')).find(e=>visible(e)&&/^(About the job|Об этой вакансии|О вакансии)$/i.test(e.innerText.trim()));
  const descriptionSelector='.jobs-description__content,.show-more-less-html__markup,[data-qa="vacancy-description"],[itemprop="description"],#job-description,.job-description,[data-testid="job-description"]';
  const boardPage=/(^|\.)(linkedin\.com|hh\.ru)$/.test(location.hostname);
  const originalScroll={x:scrollX,y:scrollY};
  try{check();
  if(mode!=='metadata'&&boardPage&&!document.querySelector(descriptionSelector)&&!aboutHeading()){
    for(let i=0;i<10;i++){
      window.scrollBy(0,Math.max(600,innerHeight*.85));
      await pause(300);
      if(aboutHeading()||document.querySelector(descriptionSelector))break;
    }
  }
  if (mode!=='metadata' && boardPage && !document.querySelector(descriptionSelector)&&!aboutHeading()) {
    const until=Date.now()+15000;while(Date.now()<until&&!document.querySelector(descriptionSelector)&&!aboutHeading())await pause(200);
  }
  const jobs=[];
  function walk(value){if(!value||typeof value!=='object')return;if(Array.isArray(value)){value.forEach(walk);return;}if([value['@type']].flat().some(t=>String(t).split('/').pop()==='JobPosting'))jobs.push(value);for(const key of ['@graph','mainEntity','itemListElement','item'])if(value[key])walk(value[key]);}
  for(const el of document.querySelectorAll('script[type="application/ld+json"]')){try{walk(JSON.parse(el.textContent));}catch{}}
  const selectedId=new URL(location.href).searchParams.get('currentJobId')||location.pathname.match(/\/(?:vacancy|jobs\/view)\/(?:[^/]*-)?(\d+)/)?.[1];
  const job=jobs.find(j=>selectedId&&String(j.url||j.identifier?.value||'').includes(selectedId))||(jobs.length===1?jobs[0]:null);
  const toText=html=>{const d=new DOMParser().parseFromString(html||'','text/html');return d.body.textContent||'';};
  const heading=aboutHeading();
  let semanticDescription='';
  if(heading){
    let container=heading.parentElement;
    for(let i=0;i<7&&container;i++,container=container.parentElement){
      const text=container.innerText?.trim()||'';
      if(text.length>400){semanticDescription=text.split(/About the company|О компании/i)[0];break;}
    }
  }
  const descriptionNode=document.querySelector(descriptionSelector);
  const description=job?.description?toText(job.description):descriptionNode?.innerText||semanticDescription||(document.querySelector('article,main,[role="main"]')||document.body).innerText;
  const titleParts=document.title.split(/\s*\|\s*/),linkedIn=/(^|\.)linkedin\.com$/.test(location.hostname),hh=/(^|\.)hh\.ru$/.test(location.hostname),hirehi=/(^|\.)hirehi\.ru$/.test(location.hostname);
  const titleNode=document.querySelector(linkedIn?'.job-details-jobs-unified-top-card__job-title,.jobs-unified-top-card__job-title,main h1,[role="main"] h1':hh?'[data-qa="vacancy-title"],h1':hirehi?'h1.vacancy-title,h1.va-h1,h1':'h1,[itemprop="title"]');
  const companyNode=(hirehi?document.querySelector('.vacancy-company-name-text,.va-company-name'):null)||document.querySelector('.job-details-jobs-unified-top-card__company-name,.topcard__org-name-link,[data-qa="vacancy-company-name"],[itemprop="hiringOrganization"]')||(linkedIn?document.querySelector('main a[href*="/company/"],[role="main"] a[href*="/company/"],a[href*="/company/"]'):null);
  const company=job?.hiringOrganization?.name||companyNode?.innerText?.trim()||'';
  const sourceTitle=job?.title||(linkedIn?(titleNode?.querySelector('[aria-hidden="true"]')?.textContent||titleNode?.innerText||titleParts[0].replace(/^\(\d+\)\s*/,'')||options.expectedTitle):titleNode?.innerText)||titleParts[0]||document.title;
  const structuredLocation=[job?.jobLocation].flat().filter(Boolean).map(p=>{const a=p.address||{};return [a.addressLocality,typeof a.addressCountry==='string'?a.addressCountry:a.addressCountry?.name].filter(Boolean).join(', ');}).join(' / ');
  const addressNode=document.querySelector(hh?'[data-qa="vacancy-view-location"],[data-qa="vacancy-address"],[data-qa="vacancy-view-raw-address"],[data-qa="vacancy-view-location-text"],[itemprop="addressLocality"]':linkedIn?'.job-details-jobs-unified-top-card__primary-description-container .tvm__text,.jobs-unified-top-card__bullet,[itemprop="addressLocality"]':'[itemprop="addressLocality"],[itemprop="jobLocation"]');
  const rawLocation=structuredLocation||[...document.querySelectorAll(hh?'[data-qa="vacancy-view-location"],[data-qa="vacancy-address"],[itemprop="addressLocality"]':linkedIn?'.job-details-jobs-unified-top-card__primary-description-container .tvm__text,.jobs-unified-top-card__bullet,[itemprop="addressLocality"]':'[itemprop="addressLocality"],[itemprop="jobLocation"]')].map(el=>el.getAttribute('content')||el.innerText||'').map(v=>v.trim()).find(v=>v&&v.toLocaleLowerCase()!==company.toLocaleLowerCase()&&v!==titleNode?.innerText?.trim())||addressNode?.getAttribute('content')||addressNode?.innerText||'';
  // LinkedIn's current layout is not tied to legacy top-card class names.
  let linkedLocation='';
  if(linkedIn){
    const cleanText=value=>String(value||'').replace(/\s+/g,' ').trim();
    const expectedTitle=cleanText(sourceTitle);
    let scope=null;
    for(let parent=companyNode?.parentElement,depth=0;parent&&depth<9;parent=parent.parentElement,depth++){
      const text=parent.innerText||'';if(text.length>4500)break;
      if(cleanText(text).includes(expectedTitle)&&text.includes('·'))scope=parent;
    }
    if(scope){
      const lines=(scope.innerText||'').split('\n').map(cleanText).filter(Boolean);
      for(const line of lines){
        if(!line.includes('·'))continue;let place=line.split('·')[0].trim();
        if(place.startsWith(expectedTitle))place=place.slice(expectedTitle.length).trim();
        if(!place||place.toLocaleLowerCase()===company.toLocaleLowerCase()||/\d|applicant|followers|ago|apply|responses|promoted|notification/i.test(place)||place.length>100)continue;
        linkedLocation=place;break;
      }
      const workMode=lines.find(line=>/^(Remote|Hybrid|On-site)$/i.test(line));
      if(workMode)linkedLocation=[linkedLocation,workMode].filter(Boolean).join(', ');
    }
  }
  const titleWords=value=>String(value||'').toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[];
  const expected=titleWords(options.expectedTitle),actual=titleWords(titleNode?.innerText),overlap=expected.filter(w=>actual.includes(w)).length;
  const genericConfirmed=!!titleNode&&String(description||'').length>=400&&expected.length>0&&overlap/expected.length>=.5; 
  if(mode==='metadata')return {url:location.href,title:sourceTitle,company,location:linkedLocation||rawLocation,facts:job?{jobLocation:job.jobLocation,jobLocationType:job.jobLocationType}:{}};
  if(options.strict&&!job?.description&&!descriptionNode&&!semanticDescription&&(!genericConfirmed||boardPage))return {error_code:'description_missing',error:'The full job description could not be found.'};
  check();return {url:location.href,title:sourceTitle,company,description:String(description||'').slice(0,200000),description_truncated:String(description||'').length>200000,published_at:job?.datePosted||null,expires_at:job?.validThrough||null,location:linkedLocation||rawLocation,facts:job?Object.fromEntries(['jobLocationType','applicantLocationRequirements','employmentType','baseSalary','identifier','skills','jobLocation'].filter(k=>job[k]!=null).map(k=>[k,job[k]])):{},verified:!!(job?.description||descriptionNode||semanticDescription.length>400||!boardPage),diagnostics:{heading:!!heading,chars:String(description||'').length,structured:!!job}};
  }finally{if(mode!=='metadata')window.scrollTo(originalScroll.x,originalScroll.y);}
}
