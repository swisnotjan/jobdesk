// Explicit demo mode only: in-memory state, no runtime messaging or persistence.
export const scenarios=['jobs','application','settings','feedback','reviewing','filters','selection','menu','add','description','new-draft','paused','review-error','letter-error','outdated-letter','empty'];
export function createDemo(scenario){
 const stamp=new Date().toISOString(),letter='Hi Northstar team,\n\nI’m interested in the Senior Product Designer role and the opportunity to make complex workflows easier to use.\n\nMy work spans discovery, interaction design and delivery alongside engineers. I’d welcome a conversation about your team’s priorities.\n\nPortfolio: https://example.com\n\nBest,\nAlex';
 const jobs=[['new','yes'],['applied','maybe'],['interview','yes'],['offer','yes'],['rejected','no'],['withdrawn','maybe'],['new',null],['new',null],['new','maybe'],['new','yes'],['new','no'],['new','maybe']].map(([status,verdict],index)=>({id:'demo:'+index,url:'https://example.invalid/jobs/'+index,title:['Senior Product Designer','Product Designer, Mobile','Design Lead','Product Designer','UX Designer','Staff Product Designer'][index%6],company:['Northstar','Outline','Atlas'][index%3],location:['Berlin, Germany · Remote','London, United Kingdom','Remote'][index%3],created:new Date(Date.now()-index*3600000).toISOString(),method:'demo',status,saved:index===0,archived_at:index===8?stamp:null,description:'About the role\nDesign thoughtful products with a small team. Own discovery, interaction design and delivery.\nResponsibilities\n• Partner with engineering.\n• Explore and validate product flows.\nRequirements\n• Experience shipping digital products.\n• Clear communication and strong interaction design.',processing:verdict?'done':index===7?'failed':'pending',processingError:index===7?'Could not read the full job description.':'',processingErrorCode:index===7?'description_missing':'',assessment:verdict?{verdict,policy_version:3,headline:verdict==='yes'?'Worth applying: the product work and working arrangements fit.':verdict==='maybe'?'Relevant work; check where the company can hire.':'Skip: this role requires extensive people-management experience.',analysis:'The team builds **collaboration tools** for small businesses. You would simplify the workflows people use to plan work and make decisions together.\n\nYour end-to-end design experience is relevant. Show a case where you **removed friction from a real workflow** and checked whether the change helped users.',constraints:[]}:null,letter:index===0?letter:'',letter_meta:index===0?{profile_revision:1,description_at:''}:null}));
 const files=[{name:'Alex Morgan — CV.md',text:'# Alex Morgan\nalex@example.com\nPortfolio: https://example.com\nProduct designer with experience in consumer products.'},{name:'Writing preferences and application context.txt',text:'Keep writing concise and specific.'}];
 const state={jobs:scenario==='empty'?[]:jobs,tasks:[],profile:files[0].text,profile_files:files,profile_context:'Prefer remote roles. Keep letters concise and factual.',profile_revision:1,autoProcess:!['paused'].includes(scenario),codexDisconnected:false};
 const first=jobs[0];if(scenario==='reviewing'){first.status='interview';first.processing='processing';state.tasks=[{id:'demo-review',kind:'batch',job_ids:[first.id],state:'running',manualReview:true}];}if(scenario==='paused'){delete first.assessment;first.letter='';first.processing='pending';}
 if(scenario==='review-error'){delete first.assessment;first.processing='failed';first.processingError='Could not load the job description.';first.processingErrorCode='load_failed';first.letter='';}
 if(scenario==='letter-error')first.autoLetterError='Codex could not prepare this draft. Your job review is saved.';
 if(scenario==='outdated-letter')first.letter_meta.profile_revision=0;
 if(scenario==='new-draft')first.letter_candidate={body:letter.replace('I’m interested','I’m applying'),meta:first.letter_meta};
 return {scenario,state,async request(type,value={}){
  if(type==='state')return structuredClone(state);
  if(type==='review-job'){const job=jobs.find(j=>j.id===value.id);job.processing='processing';state.tasks=[{id:'demo-review',kind:'batch',job_ids:[job.id],state:'running',manualReview:true}];return {queued:true};}
  if(type==='feedback')return {saved:true};
  if(type==='helper')return {authenticated:true};
  if(type==='codex-connection'){state.codexDisconnected=!value.enabled;return {ok:true};}
  if(type==='settings'){Object.assign(state,value.values);return {ok:true};}
  if(type==='automation'){state.autoProcess=value.enabled;return {ok:true};}
  if(type==='update'){const job=jobs.find(j=>j.id===value.id);Object.assign(job,value.values);return job;}
  if(type==='bulk-status'){for(const j of jobs.filter(j=>value.ids.includes(j.id))){if(value.status==='skipped')j.archived_at=stamp;else if(value.status==='restore')j.archived_at=null;else if(value.status==='selected')j.saved=true;else if(value.status==='unsave')j.saved=false;else j.status=value.status;}return {count:value.ids.length,token:'demo'};}
  if(type==='assist'||type==='retry'||type==='process'||type==='retry-all')return {cached:true};
  if(type==='letter-choice'){if(value.action==='use')first.letter=first.letter_candidate.body;delete first.letter_candidate;return {ok:true};}
  throw Error('Preview only. This action does not access your data.');
 }};
}
