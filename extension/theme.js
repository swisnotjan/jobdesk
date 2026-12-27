// Apply before styles paint; appearance is a local UI preference, not journal data.
(()=>{
 const isolated=new URLSearchParams(location.search).has('demo'),params=new URLSearchParams(location.search);let previewTheme=params.get('theme')||'system';
 const key='jobdesk.theme',media=matchMedia('(prefers-color-scheme: dark)');
 const get=()=>{const value=isolated?previewTheme:localStorage.getItem(key);return ['light','dark'].includes(value)?value:'system';};
 const apply=()=>{const value=get(),dark=value==='dark'||value==='system'&&media.matches;document.documentElement.classList.toggle('dark',dark);document.documentElement.style.colorScheme=dark?'dark':'light';const select=document.getElementById('theme');if(select)select.value=value;};
 globalThis.jobdeskTheme={get,set(value){if(isolated)previewTheme=value;else localStorage.setItem(key,['light','dark'].includes(value)?value:'system');apply();}};
 media.addEventListener('change',apply);addEventListener('storage',e=>{if(e.key===key)apply();});apply();
})();
