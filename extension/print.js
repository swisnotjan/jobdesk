import {letterText} from './application.js';
const response=await chrome.runtime.sendMessage({type:'state'}),id=new URL(location.href).searchParams.get('id'),job=response.value?.jobs.find(j=>j.id===id);
document.getElementById('letter').textContent=letterText(job?.letter)||response.error||'Cover letter not found.';
document.getElementById('print').onclick=()=>window.print();
