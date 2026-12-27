// Shared UI primitives. No browser APIs, persistence, AI or application state.
import {jobPresentation,stageIcons,notRatedReason} from './presentation.js';
export const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
export function icon(name){const mark=node('span',undefined,'uiIcon vectorIcon');mark.style.maskImage=`url("vendor/lucide/${name}.svg")`;mark.setAttribute('aria-hidden','true');return mark;}
let runAction=async(fn,control)=>{control.disabled=true;try{await fn();}finally{control.disabled=false;}};
export const setActionRunner=runner=>{runAction=runner;};
export function button(text,fn,cls='btn-secondary'){
 const control=node('button',text,cls==='btn-secondary'?'btn secondaryButton':cls==='btn-ghost'?'btn ghostButton':cls);control.type='button';
 if(cls==='btn-secondary')control.dataset.variant='outline';if(cls==='btn-ghost')control.dataset.variant='ghost';control.jobdeskAction=fn;
 control.onclick=()=>{const menu=control.closest('.more');if(menu)menu.open=false;return runAction(control.jobdeskAction,control);};return control;
}
export function systemNotice(target,text,tone='info',action=null){
 const signature=JSON.stringify([text,tone,action?.label]);target.hidden=!text;
 if(target.dataset.noticeKey===signature){const control=target.querySelector('.noticeAction');if(control&&action)control.jobdeskAction=action.run;return;}
 target.dataset.noticeKey=signature;target.classList.add('systemNotice');target.dataset.tone=tone;target.setAttribute('role',tone==='error'?'alert':'status');target.replaceChildren();if(!text)return;
 const content=node('span',text,'noticeText');content.title=text;
 target.append(icon(({warning:'triangle-alert',error:'circle-x',success:'circle-check',working:'loader-circle',info:'info'})[tone]||'info'),content);
 if(action){const control=button(action.label,action.run,'btn noticeAction');control.dataset.variant='ghost';control.dataset.size='sm';target.append(control);}
}
export function fileRow(file,onRemove){
 const row=node('div',undefined,'profileFile');const mark=node('div',undefined,'fileMark');mark.append(icon('file-text'));
 const text=node('div',undefined,'fileInfo'),name=node('span',file.name,'fileName');name.title=file.name;
 const kind=file.name.split('.').length>1?file.name.split('.').pop().toUpperCase():'TEXT';
 text.append(name,node('span',kind+' · '+new Intl.NumberFormat('en-US').format((file.text||'').length)+' characters','fileMeta'));
 const remove=button('',onRemove,'btn fileRemove');remove.dataset.variant='ghost';remove.dataset.size='icon-sm';remove.append(icon('x'));remove.title='Remove file';remove.setAttribute('aria-label','Remove '+file.name);
 row.append(mark,text,remove);return row;
}

export function matchMark(key){
 const level={strong:3,possible:2,low:1}[key];if(!level&&key!=='any')return icon(key==='pending'?'clock':'circle-help');
 const signal=node('span',undefined,'matchSignal');signal.dataset.match=key;signal.setAttribute('aria-hidden','true');for(let i=1;i<=3;i++){const bar=node('i');bar.dataset.active=String(i<=(level||3));signal.append(bar);}return signal;
}
export function makeChip(kind,key,label,glyph,level=0,spinning=false){
 const badge=node('span',undefined,'badge proposalBadge');badge.dataset.variant='outline';badge.dataset.kind=kind;badge.dataset.state=key;badge.setAttribute('aria-label',label);badge.title=label;
 if(level){badge.append(matchMark(key));}else{const mark=icon(glyph);if(spinning)mark.classList.add('isSpinning');badge.append(mark);}badge.append(node('span',label));return badge;
}
export function jobChips(job){
 const p=jobPresentation(job),retrying=job.processing==='pending'&&!!job.read_retry_count,working=p.processing||job.review_requested||retrying;
 const match=working?makeChip('match','processing',p.processing?'Reviewing…':retrying?'Retrying…':'Review queued',p.processing?'loader-circle':'clock',0,p.processing):makeChip('match',p.match,p.matchLabel,p.match==='unrated'?'circle-help':'clock',p.level);
 if(!working&&job.assessment&&job.processingError){match.title='The latest review failed. Your previous match is kept. '+notRatedReason(job);}
 if(!working&&p.match==='unrated'){match.title=notRatedReason(job);match.setAttribute('aria-label','Not reviewed. '+match.title);}return [makeChip('application',p.status,p.label,stageIcons[p.status]),match];
}
export function jobMarks(job,includeArchive=true){const marks=[];for(const [show,glyph,label] of [[job.saved,'bookmark','Saved'],[includeArchive&&job.archived_at,'archive','Archived']])if(show){const mark=icon(glyph);mark.classList.add('savedMark');mark.setAttribute('role','img');mark.setAttribute('aria-label',label);mark.removeAttribute('aria-hidden');mark.title=label;marks.push(mark);}return marks;}
export function addedLabel(value){const date=new Date(value),age=Date.now()-date.getTime();if(!Number.isFinite(age))return '—';if(age<60000)return 'Now';if(age<3600000)return Math.floor(age/60000)+'m';if(age<86400000)return Math.floor(age/3600000)+'h';if(age<7*86400000)return Math.floor(age/86400000)+'d';return new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',...(date.getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{})}).format(date);}
export function companyLine(j){const company=String(j.company||'').replace(/\p{Regional_Indicator}{2}/gu,'').trim(),location=String(j.location||'').trim();return [company,location].filter(Boolean).join(' · ');}

// Inline emphasis only. Everything else, including source HTML, remains literal text.
export function reviewParagraph(text){
 const paragraph=node('p');let cursor=0;const bold=/\*\*([^*\n]+)\*\*/g;
 for(const match of text.matchAll(bold)){const selected=match[1];paragraph.append(document.createTextNode(text.slice(cursor,match.index)),selected.trim().split(/\s+/u).length<=8&&!/[.!?](?:\s|$)/u.test(selected)?node('strong',selected):document.createTextNode(selected));cursor=match.index+match[0].length;}
 paragraph.append(document.createTextNode(text.slice(cursor)));return paragraph;
}
