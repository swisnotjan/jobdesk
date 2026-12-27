const HOST='com.jobdesk.companion';
let connection=null,expires=0;
export const companionState={status:'connecting',error:''};
export async function connectCompanion(force=false){
 if(connection)return connection;
 if(!force&&expires>Date.now()&&companionState.config)return companionState.config;
 companionState.status='connecting';companionState.error='';
 connection=new Promise((resolve,reject)=>{
  let port,done=false;
  const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);port?.disconnect();if(error){companionState.status=/not found|not installed/i.test(error.message)?'not_installed':'disconnected';companionState.error=companionState.status==='not_installed'?'Install the Jobdesk companion once to enable automatic review.':error.message;delete companionState.config;reject(Error(companionState.error));}else{companionState.status='connected';companionState.config=value;expires=Date.now()+30000;resolve(value);}};
  const timer=setTimeout(()=>finish(Error('Companion setup is taking longer than expected. It will reconnect automatically.')),300000);
  try{port=chrome.runtime.connectNative(HOST);port.onMessage.addListener(message=>message.error?finish(Error(message.error)):finish(null,message.value));port.onDisconnect.addListener(()=>{const error=chrome.runtime.lastError;finish(Error(error?.message||'The companion disconnected. Reconnecting automatically.'));});port.postMessage({action:'connect'});}catch(error){finish(error);}
 }).finally(()=>{connection=null;});
 return connection;
}

export function signInCompanion(){return new Promise((resolve,reject)=>{chrome.runtime.sendNativeMessage(HOST,{action:'login'},message=>{const error=chrome.runtime.lastError;if(error||message?.error)reject(Error(error?.message||message.error));else{expires=0;resolve(message.value);}});});}
