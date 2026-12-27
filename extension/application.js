// Presentation helpers: no model calls and no inference from unstructured descriptions.
export function letterText(value){return String(value||'').replace(/\\r\\n|\\n/g,'\n');}
export function jobFacts(job){
 const facts=job.facts||{},result=[];
 const employment=facts.employmentType||facts.employment?.name;
 if(employment)result.push(['Employment',Array.isArray(employment)?employment.join(' · '):String(employment).replaceAll('_',' ').toLowerCase()]);
 const salary=facts.salary||facts.baseSalary;
 if(salary){const amount=salary.value||salary,from=amount.from??amount.minValue??(typeof amount.value==='number'?amount.value:null),to=amount.to??amount.maxValue,currency=salary.currency||amount.currency||'',period=amount.unitText||salary.unitText||'';const format=n=>new Intl.NumberFormat('en-GB',{maximumFractionDigits:2}).format(n);if(from!=null||to!=null)result.push(['Pay',[(from!=null&&to!=null?format(from)+'–'+format(to):from!=null?'From '+format(from):'Up to '+format(to)),currency,period?'/ '+String(period).toLowerCase():'',salary.gross===true?'before tax':salary.gross===false?'after tax':''].filter(Boolean).join(' ')]);}
 const arrangement=facts.jobLocationType||facts.schedule?.name;
 if(arrangement)result.push(['Work arrangement',String(arrangement).toUpperCase()==='TELECOMMUTE'?'Remote':String(arrangement)]);
 return result;
}

export function candidateIdentity(state){
 const profile=state.profile_files?.map(f=>f.text).join('\n')||state.profile||'';
 const candidate=profile.match(/^#\s+([^\n]+)$/m)?.[1]?.trim()||profile.split('\n').map(x=>x.trim()).find(Boolean)?.replace(/^#+\s*/, '')||'';
 return {name:candidate.length<=70&&!/[:@/]|https|instructions|preferences/i.test(candidate)?candidate:'',contact:profile.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]||'',heading:''};
}
