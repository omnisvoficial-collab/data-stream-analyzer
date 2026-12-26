// Solo conector: lee la pestaña de IQ y publica datos de mercado en Supabase.
const URL_P="https://mqljvgyzpsxcchghlqnk.supabase.co", PK="sb_publishable_Pt35BRPp_JUlamL4Gg9zwg_Os0tktqW";
let sent=new Map(), busy=false, loading=false, iqTab=null;
const HIST=1e12; // las filas de historial usan asset + HIST

async function request(path,body,token,prefer,wait=5000){
  const headers={apikey:PK,"Content-Type":"application/json"};
  if(token)headers.Authorization="Bearer "+token;
  if(prefer)headers.Prefer=prefer;
  const r=await fetch(URL_P+path,{method:"POST",headers,body:JSON.stringify(body),credentials:"omit",signal:AbortSignal.timeout(wait)});
  const t=await r.text();
  if(!r.ok){const e=Error("Supabase "+r.status);e.status=r.status;throw e}
  return t?JSON.parse(t):null;
}
const getSession=async()=>(await chrome.storage.local.get("session")).session||null;
async function save(t,email){
  await chrome.storage.local.set({session:{access:t.access_token,refresh:t.refresh_token,email,expires:Date.now()+(t.expires_in||3600)*1000}});
}
// La contraseña no se guarda: solo el token de renovación que devuelve Supabase.
async function login(email,password){
  await save(await request("/auth/v1/token?grant_type=password",{email,password}),email);
  sent=new Map();
}
async function accessToken(){
  let s=await getSession();
  if(!s)throw Error("Sin sesión: abre las opciones de la extensión.");
  if(Date.now()>s.expires-60000){
    try{await save(await request("/auth/v1/token?grant_type=refresh_token",{refresh_token:s.refresh}),s.email)}
    catch(e){if(e.status===400||e.status===401)await chrome.storage.local.remove("session");throw e}
    s=await getSession();
  }
  return s.access;
}
async function readIQ(){
  const tabs=await chrome.tabs.query({url:["https://iqoption.com/*","https://*.iqoption.com/*"]});
  for(const tab of tabs){
    try{
      const r=await Promise.race([chrome.tabs.sendMessage(tab.id,{type:"GET_SNAPSHOT_V290"},{frameId:0}),new Promise(f=>setTimeout(f,3000))]);
      if(r?.snapshot?.status?.connected){iqTab=tab.id;return r.snapshot}
    }catch{}
  }
  return null;
}
async function publish(snap){
  const jwt=await accessToken(), now=Date.now();
  let count=0;
  for(const s of snap.list||[]){
    if(s.size!==60||!s.openCandle||now-s.seen>10000)continue;
    count++;
    const series=snap.series?.[s.key]||[], ts=series.at(-1)?.timestamp||0, prev=sent.get(s.asset)||{};
    if(prev.seen===s.seen&&prev.ts===ts&&prev.n===series.length)continue;
    const row={asset:s.asset,name:String(snap.names?.[s.asset]||"Activo "+s.asset).slice(0,120),price:s.price,
      server_time:s.serverTime||null,open_candle:s.openCandle,quotes:(s.quotes||[]).filter(q=>q.seen>=now-15000)};
    if(prev.ts!==ts||prev.n!==series.length){row.candle_ts=ts;row.candles=series.map(c=>[c.timestamp,c.open,c.high,c.low,c.close,c.volume])}
    await request("/rest/v1/oracle_feed?on_conflict=owner,asset",row,jwt,"resolution=merge-duplicates,return=minimal");
    sent.set(s.asset,{seen:s.seen,ts,n:series.length});
  }
  return count;
}
// Descarga una vez (y refresca cada 12 h) hasta 20 días de velas de cada mercado abierto.
async function history(snap){
  if(loading)return;loading=true;
  try{
    const done=(await chrome.storage.local.get("hist2")).hist2||{};
    for(const s of snap.list||[]){
      if(s.size!==60||Date.now()-s.seen>10000||Date.now()-(done[s.asset]?.at||0)<12*3600000)continue;
      const rows=new Map();let to=Math.floor(Date.now()/1000);
      for(let i=0;i<30;i++){
        const r=await chrome.tabs.sendMessage(iqTab,{type:"GET_HISTORY",asset:s.asset,to},{frameId:0});
        const before=rows.size;
        for(const v of r?.rows||[])rows.set(v[0],v);
        if(rows.size===before)break;
        to=Math.floor(Math.min(...rows.keys())/1000)-1;
      }
      // si IQ no respondió, se reintenta en 5 minutos
      if(rows.size<1000){done[s.asset]={at:Date.now()-12*3600000+300000,n:rows.size};await chrome.storage.local.set({hist2:done});continue}
      const candles=[...rows.values()].sort((a,b)=>a[0]-b[0]);
      await request("/rest/v1/oracle_feed?on_conflict=owner,asset",{asset:HIST+s.asset,name:String(snap.names?.[s.asset]||"Activo "+s.asset).slice(0,120),
        quotes:[],candles,candle_ts:candles.at(-1)[0]},await accessToken(),"resolution=merge-duplicates,return=minimal",120000);
      done[s.asset]={at:Date.now(),n:candles.length};await chrome.storage.local.set({hist2:done});
    }
  }catch(e){console.warn("historial",e.message)}
  finally{loading=false}
}
async function status(text,ok){
  await chrome.storage.local.set({status:{text,ok,at:Date.now()}});
  await chrome.action.setBadgeText({text:ok?"ON":"!"});
  await chrome.action.setBadgeBackgroundColor({color:ok?"#1f9d55":"#c0392b"});
}
async function tick(){
  if(busy)return;busy=true;
  try{
    if(!await getSession())return await status("Falta iniciar sesión.",false);
    const snap=await readIQ();
    if(!snap)return await status("Abre o recarga IQ Option.",false);
    const n=await publish(snap);
    history(snap);
    await status(n?`Enviando ${n} mercado(s).`:"IQ abierto, sin velas de 1 min recientes.",n>0);
  }catch(e){await status(e.message,false)}
  finally{busy=false}
}
async function ensureClock(){
  if(!(await chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"]})).length)
    await chrome.offscreen.createDocument({url:"clock.html",reasons:["WORKERS"],justification:"Reloj que mantiene el envío de datos cada segundo."}).catch(()=>{});
}
chrome.runtime.onInstalled.addListener(async()=>{await ensureClock();if(!await getSession())chrome.runtime.openOptionsPage()});
chrome.runtime.onStartup.addListener(ensureClock);
chrome.action.onClicked.addListener(()=>{ensureClock();chrome.runtime.openOptionsPage()});
chrome.runtime.onMessage.addListener((m,s,reply)=>{
  if(s.id!==chrome.runtime.id)return;
  if(m?.type==="TICK"||m?.source==="CANDLE_TICK"){tick();return}
  if(s.url!==chrome.runtime.getURL("options.html"))return;
  if(m?.type==="LOGIN"){login(m.email,m.password).then(async()=>{await ensureClock();reply({ok:true})},e=>reply({error:e.status===400?"Correo o contraseña incorrectos.":e.message}));return true}
  if(m?.type==="LOGOUT"){chrome.storage.local.remove(["session","hist2"]).then(()=>reply({ok:true}));return true}
});
ensureClock();
