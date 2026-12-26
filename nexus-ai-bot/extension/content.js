// Puente de solo lectura: el panel pide cada muestra directamente.
// No depende de setInterval de la pestaña IQ (que puede ser ralentizado).
let requestId=0;
const pending=new Map();
const finish=(id,result)=>{
 const p=pending.get(id);
 if(!p)return;
 pending.delete(id);
 clearTimeout(p.timer);
 p.reply(result);
};
window.addEventListener("message",e=>{
 if(e.source!==window||e.origin!==location.origin||e.data?.type!=="ORACLE_SNAPSHOT_RESULT")return;
 if(!pending.has(e.data.requestId))return;
 const snapshot=e.data.snapshot;
 finish(e.data.requestId,snapshot?.protocol===290?{snapshot,detail:"Lector activo."}:
  {detail:"Respuesta del lector incompatible. Recarga IQ Option."});
});
chrome.runtime.onMessage.addListener((m,s,r)=>{
 if(m?.type!=="GET_SNAPSHOT_V290"||s.id!==chrome.runtime.id)return;
 const id=++requestId;
 const timer=setTimeout(()=>finish(id,{detail:"El gráfico no respondió. Comprueba que IQ Option sigue abierto."}),2500);
 pending.set(id,{reply:r,timer});
 window.postMessage({type:"ORACLE_SNAPSHOT",requestId:id},location.origin);
 return true;
});

// Real feed activity can prompt a snapshot even if page timers are slowed.
let lastFeed=0;
window.addEventListener("message",e=>{
 if(e.source!==window||e.origin!==location.origin||e.data?.source!=="CANDLE_ORACLE"||e.data?.type!=="STATUS")return;
 const now=Date.now();if(now-lastFeed<1100)return;lastFeed=now;
 chrome.runtime.sendMessage({type:"ORACLE_FEED_TICK"}).catch(()=>{});
});

// Historial: un bloque de velas por petición.
const waitingHistory=new Map();
window.addEventListener("message",e=>{
 if(e.source!==window||e.origin!==location.origin||e.data?.type!=="ORACLE_HISTORY_RESULT")return;
 const reply=waitingHistory.get(e.data.requestId);if(!reply)return;
 waitingHistory.delete(e.data.requestId);reply({rows:e.data.rows});
});
chrome.runtime.onMessage.addListener((m,s,r)=>{
 if(m?.type!=="GET_HISTORY"||s.id!==chrome.runtime.id)return;
 const id="h"+(++requestId);waitingHistory.set(id,r);
 setTimeout(()=>{if(waitingHistory.delete(id))r({rows:null})},9000);
 window.postMessage({type:"ORACLE_HISTORY",requestId:id,asset:m.asset,to:m.to},location.origin);
 return true;
});
