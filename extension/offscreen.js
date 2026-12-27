// Parse downloaded HTML inertly: site scripts never execute in the extension.
export function extract(html,url,expectedTitle){
 const document=new DOMParser().parseFromString(html,'text/html'),postings=[];
 const walk=value=>{if(!value||typeof value!=='object')return;if(Array.isArray(value)){value.forEach(walk);return;}if([value['@type']].flat().some(t=>String(t).split('/').pop()==='JobPosting'))postings.push(value);for(const key of ['@graph','mainEntity','itemListElement','item'])if(value[key])walk(value[key]);};
 for(const script of document.querySelectorAll('script[type="application/ld+json"]'))try{walk(JSON.parse(script.textContent));}catch{}
 const words=value=>String(value||'').toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu)||[],expected=words(expectedTitle),matches=value=>{const actual=words(value);return expected.length&&expected.filter(w=>actual.includes(w)).length/expected.length>=.5;};
 const id=new URL(url).pathname.match(/\/(?:vacancy|jobs\/view)\/(?:[^/]*-)?(\d+)/)?.[1];
 const posting=postings.find(p=>id&&String(p.url||p.identifier?.value||'').includes(id))||postings.find(p=>matches(p.title))||(postings.length===1?postings[0]:null);
 const text=element=>{if(!element)return '';const clone=element.cloneNode(true);clone.querySelectorAll('script,style,nav,header,footer,form,button,aside').forEach(el=>el.remove());for(const el of clone.querySelectorAll('p,li,div,br,h1,h2,h3'))el.prepend('\n');return clone.textContent.replace(/\n[ \t]*/g,'\n').replace(/\n{3,}/g,'\n\n').trim();};
 let description=posting?.description?text(new DOMParser().parseFromString(posting.description,'text/html').body):text(document.querySelector('[data-qa="vacancy-description"],.jobs-description__content,.show-more-less-html__markup,[itemprop="description"],#job-description,.job-description,[data-testid="job-description"]'));
 const heading=document.querySelector('.top-card-layout__title,.topcard__title,h1,[itemprop="title"]')?.textContent?.trim();
 if(!description&&matches(heading)){const main=document.querySelector('main,article,[role="main"]');const candidate=text(main);if(candidate.length>=400&&main&&text(main).length>main.querySelectorAll('a').length*30)description=candidate;}
 if(description.length<100)return null;
 const places=[posting?.jobLocation].flat().filter(Boolean).map(p=>{const a=p.address||{};return [a.addressLocality,typeof a.addressCountry==='string'?a.addressCountry:a.addressCountry?.name].filter(Boolean).join(', ');}).join(' / ');
 return {description:description.slice(0,200000),title:posting?.title||heading||expectedTitle,company:posting?.hiringOrganization?.name||document.querySelector('[data-qa="vacancy-company-name"],.topcard__org-name-link,[itemprop="hiringOrganization"]')?.textContent?.trim()||'',location:places||document.querySelector('.topcard__flavor--bullet')?.textContent?.trim()||'',published_at:posting?.datePosted||null,expires_at:posting?.validThrough||null};
}
if(globalThis.chrome?.runtime)chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||message.target!=='offscreen')return;
 try{reply({value:extract(message.html,message.url,message.title)});}catch{reply({value:null});}
});
