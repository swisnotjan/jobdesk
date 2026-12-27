// Normalize source-provided locations only. No geocoding, model or city database.
const clean=value=>String(value||'').replace(/\p{Regional_Indicator}{2}/gu,'').replace(/\s+/g,' ').trim();
const key=value=>clean(value).toLocaleLowerCase();
const remotePattern=/\bremote\b|удал[её]н\p{L}*|дистанцион\p{L}*/giu;
const addressPattern=/(?:^|[^\p{L}])(?:street|strasse|straße|road|avenue|boulevard|lane|suite|floor|building|улиц\p{L}*|ул\.?|проспект\p{L}*|пр-т|переул\p{L}*|бульвар\p{L}*|площадь|дом|д\.|корпус|офис|шоссе|набережн\p{L}*|метро|м\.|район\p{L}*|р-н|микрорайон\p{L}*|мкр\.?|округ\p{L}*|квартал\p{L}*|district|neighbourhood|neighborhood|borough|rue|calle|via)(?=$|[^\p{L}])/iu;
const countryNames=new Intl.DisplayNames(['en'],{type:'region'});
function sourceCountry(value){const text=clean(typeof value==='object'?value?.name:value);if(/^[A-Za-z]{2}$/.test(text)){const code=text.toUpperCase(),name=countryNames.of(code);return name===code?'':name;}return text;}
const safe=value=>{const text=clean(value);return text&&!/\d|https?:|@/.test(text)&&!addressPattern.test(text)&&text.length<=100?text:'';};
const unique=values=>[...new Map(values.filter(Boolean).map(v=>[key(v),v])).values()];
function fromText(value,cityOnly=false){
 const text=clean(value),remote=!!text.match(remotePattern),tokens=text.replace(remotePattern,'').replace(/\b(?:hybrid|on.site)\b/gi,'').replace(/[()]/g,',').split(/[,;|/·\n]+/).map(clean).filter(Boolean),result=[];
 for(const token of tokens){const base=token.replace(/^(?:г\.|город|city of)\s*/iu,''),match=base.match(addressPattern),part=safe(match&&match.index>0?base.slice(0,match.index):base);if(!part)break;result.push(part);if(cityOnly||result.length===3)break;}
 return unique([...result,remote?'Remote':null]).join(', ');
}
export function normalizeJobLocation(job){
 const places=[job.facts?.jobLocation].flat().filter(p=>p?.address&&typeof p.address==='object');
 const remote=!!String(job.location||'').match(remotePattern)||String(job.facts?.jobLocationType||'').toUpperCase()==='TELECOMMUTE';
 const hh=/^https?:\/\/(?:[^/]+\.)?hh\.ru\//i.test(job.url||job.origin_url||'');
 const structured=unique(places.map(p=>unique([hh?(key(p.address.addressLocality)===key(job.company)?'':fromText(p.address.addressLocality,true)):(key(p.address.addressLocality)===key(job.company)?'':safe(p.address.addressLocality)),safe(sourceCountry(p.address.addressCountry))]).join(', ')));
 const organization=key(job.company);const validPlace=value=>key(value)!==organization;
 const sourceLocation=String(job.location||'').split(/[,;|/·\n]+/).map(clean).filter(validPlace).join(', ');
 const location=structured.filter(validPlace).length?unique([...structured.filter(validPlace),remote?'Remote':null]).join(' / '):fromText(sourceLocation,hh)||fromText(job.listed_location,hh);
 const facts=places.length?{...job.facts,jobLocation:places.map(p=>({address:Object.fromEntries(Object.entries(p.address).filter(([k])=>['addressLocality','addressRegion','addressCountry'].includes(k)))}))}:job.facts;
 return {...job,location,location_resolution:structured.length?'source-structured':'source-text',...(facts?{facts}:{})};
}

// Keep a valid list location when a detail reader returns a company label or no location.
export function applySourceMetadata(job,fields={}){
 if(fields.facts)fields={...fields,facts:{...(job.facts||{}),...fields.facts}};
 const previous=normalizeJobLocation(job).location;
 const candidate=normalizeJobLocation({...job,...fields});
 for(const [key,value] of Object.entries(fields))if(key!=='location'&&value!==null&&value!==''&&value!==undefined&&(!(typeof value==='object')||Object.keys(value).length))job[key]=value;
 job.location=candidate.location||previous;Object.assign(job,normalizeJobLocation(job));
}
