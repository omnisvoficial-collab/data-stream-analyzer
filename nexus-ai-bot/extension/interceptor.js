function createCollector(ws, onChange = ()=>{}) {
  const streams=new Map(),pending=[],marketNames=new Map();
  let stopped=false, frames=0, unmatched=0;
  const requests=new Map(); let requested=null;
  const waiting=new Map(); let template=null, seq=0;
  const originalSend=ws.send;
  ws.send=function(data){
    const result=originalSend.apply(this,arguments);
    if(typeof data==='string' && data.length<10000){try{
      const d=JSON.parse(data), b=d.msg?.body;
      if(d.name==='sendMessage' && d.msg?.name==='get-candles' && safeId(b?.active_id) && sizes.has(b.size) && d.request_id!=null){
        template=d;
        requests.set(String(d.request_id),{asset:b.active_id,size:b.size});
        requested={asset:b.active_id,size:b.size,at:Date.now()}; onChange();
        if(requests.size>500)requests.delete(requests.keys().next().value);
      }
    }catch{}}
    return result;
  };
  const key=(a,s)=>a+":"+s;
  const sizes=new Set([60,120,300,900,1800,3600]);
  function normalizeIQ(x) {
    if(!x||typeof x!=="object")return null;
    const {id,from,to,open,close,max,min}=x, volume=x.volume;
    if(![id,from,to].every(Number.isSafeInteger)||id<0||from<1||!sizes.has(to-from)||
       ![open,close,max,min].every(Number.isFinite)||min<=0||max<Math.max(open,close)||min>Math.min(open,close)||from*1000>Date.now()+120000)return null;
    return {id,from,to,open,high:max,low:min,close,volume:Number.isFinite(volume)&&volume>=0?volume:null,timestamp:from*1000};
  }
  const same=(a,b)=>a.id===b.id&&a.from===b.from&&a.to===b.to&&a.open===b.open;
  const safeId=x=>Number.isSafeInteger(x)&&x>0;
  function get(a,s) {
    const k=key(a,s);
    if(!streams.has(k)){if(streams.size>=40)return null;streams.set(k,{key:k,asset:a,size:s,live:new Map(),history:new Map(),seen:0,latest:null,serverTime:0,quotes:[]});}
    return streams.get(k);
  }
  function trim(m,n=1200){if(m.size>n){for(const t of [...m.keys()].sort((a,b)=>a-b).slice(0,m.size-n))m.delete(t)}}
  function merge(batch,st) {
    const closeBefore=st.latest?.from??0;
    for(const c of batch.rows) {
      const existing=st.history.get(c.from);
      if(existing&&!same(c,existing))continue; // No combinar identidades distintas.
      // Solo el historial anterior a la vela viva más reciente está cerrado.
      if(c.to<=closeBefore){st.history.set(c.from,c);}
      else if(c.from===closeBefore){/* La vela abierta se mantiene como referencia, no historial. */}
    }
    trim(st.history);
  }
  function reconcile(){
    // Vincula por identidad exacta de una vela compartida con la serie ya verificada.
    // Una fecha o una duración coincidente por sí sola jamás basta.
    let changed=true;
    while(changed){changed=false;
      for(let i=pending.length-1;i>=0;i--){
        const b=pending[i],candidates=[];
        for(const st of streams.values()){
          if(st.size!==b.size||!st.latest)continue;
          if(b.asset!=null&&b.asset!==st.asset)continue;
          const overlap=b.rows.some(c=>[st.live.get(c.from),st.history.get(c.from)].some(o=>o&&same(c,o)));
          if(overlap)candidates.push(st);
        }
        if(candidates.length===1){merge(b,candidates[0]);pending.splice(i,1);changed=true;}
      }
    }
    unmatched=pending.length;
  }
  // Conservar OTC solo cuando aparece en metadatos explícitos del instrumento.
  function marketLabel(v){
    const raw=String(v?.description||v?.active_name||v?.name||v?.ticker||'').replace(/^front\./i,'').trim();
    if(!raw)return '';
    const otc=[v.description,v.name,v.active_name,v.ticker,v.provider].some(x=>typeof x==='string'&&/(?:^|[^a-z])otc(?:$|[^a-z])/i.test(x))||v.is_otc===true||v.otc===true;
    let name=raw.replace(/(?:[\s_-]*\(?OTC\)?)$/i,'').trim();
    const pair=name.match(/^([A-Z]{3})[\/_-]?([A-Z]{3})$/);
    const currencies=new Set(['USD','EUR','GBP','JPY','AUD','CAD','CHF','NZD','BRL','MXN','ZAR','NOK','SEK','TRY','PLN','SGD','HKD','INR','CNY','THB','KRW','IDR','PHP','CLP','COP','ARS','RUB','ILS','AED','SAR','DKK','CZK','HUF','RON']);
    if(pair&&currencies.has(pair[1])&&currencies.has(pair[2]))name=pair[1]+'/'+pair[2];
    return name+(otc?' (OTC)':'');
  }
  function handle(e){
    if(stopped||typeof e.data!=="string"||e.data.length>5_000_000)return;
    let d;try{d=JSON.parse(e.data)}catch{return}
    const mine=waiting.get(String(d.request_id));
    if(mine){
      if(d.name!=='candles'||!Array.isArray(d.msg?.candles))return;
      waiting.delete(String(d.request_id));
      mine(d.msg.candles.slice(0,1100).map(normalizeIQ).filter(c=>c&&c.to-c.from===60&&c.to*1000<=Date.now()).map(c=>[c.timestamp,c.open,c.high,c.low,c.close,c.volume]));
      return;
    }
    if(d.name==='initialization-data'){
      const found=new Map(), conflicts=new Set();
      for(const mode of ['turbo','binary','blitz']){
        const entries=d.msg?.[mode]?.actives;
        if(!entries||typeof entries!=='object')continue;
        for(const [key,v] of Object.entries(entries)){
          if(!safeId(v?.id)||String(v.id)!==key)continue;
          const name=marketLabel(v);
          if(!name||name.length>100||/[<>\x00-\x1f]/.test(name))continue;
          const prior=found.get(v.id);
          if(prior&&prior!==name&&prior.replace(/ \(OTC\)$/,'')!==name.replace(/ \(OTC\)$/,''))conflicts.add(v.id);
          found.set(v.id,prior&&/ \(OTC\)$/.test(prior)?prior:name);
        }
      }
      for(const [id,name] of found)if(!conflicts.has(id))marketNames.set(id,name);else marketNames.delete(id);
      onChange();return;
    }
    // Only use explicit instrument metadata, never infer a name from price.
    const remember=v=>{if(!v||typeof v!=="object")return;const id=v.active_id??v.id;const name=marketLabel(v);if(safeId(id)&&typeof name==="string"&&/^[A-Za-z0-9][A-Za-z0-9 /()._-]{1,69}$/.test(name)){if(!marketNames.has(id)||(/\(OTC\)$/.test(name)&&! /\(OTC\)$/.test(marketNames.get(id))))marketNames.set(id,name);}};
    if(["candle-generated","candles-generated"].includes(d.name) && d.msg?.active_name)remember(d.msg);
    if(["active","active-info","actives","instruments"].includes(d.name)){const m=d.msg;const rows=Array.isArray(m)?m:Array.isArray(m?.actives)?m.actives:Array.isArray(m?.instruments)?m.instruments:[m];rows.forEach(remember);onChange();}
    if(d.name==='candles-generated' && d.msg?.candles){
      for(const [size,c] of Object.entries(d.msg.candles)){
        if(sizes.has(Number(size)))handle({data:JSON.stringify({name:'candle-generated',msg:{...c,active_id:d.msg.active_id,size:Number(size),at:d.msg.at}})});
      }
      return;
    }
    if(d.name==="candle-generated"){
      const v=d.msg,c=normalizeIQ(v);
      if(!c||!safeId(v.active_id)||v.size!==c.to-c.from)return;
      const st=get(v.active_id,v.size);if(!st)return;
      const t=Number(v.at)/1e6; // IQ Option expresa "at" en nanosegundos en el mensaje observado.
      const eventTime=Number.isFinite(t)&&t>=c.from*1000&&t<=c.to*1000+2000?t:0;
      if(st.latest&&c.from<st.latest.from)return; // No reemplazar una vela más nueva.
      if(st.latest&&c.from===st.latest.from){
      if(!same(st.latest,c))return;
      if(st.latest.close===c.close &&
         st.latest.high===c.high &&
         st.latest.low===c.low &&
         st.latest.volume===c.volume &&
         (!eventTime || eventTime<=st.serverTime))return;
    }
      if(st.latest&&c.from===st.latest.from&&eventTime&&st.serverTime&&eventTime<st.serverTime)return;
      if(st.latest&&c.from===st.latest.to){
        // Solo guardar la última actualización observada si llegó al final del intervalo.
        // El histórico posterior, si se recibe, prevalece sobre esta lectura.
        if(st.serverTime>=st.latest.to*1000-2000&&!st.history.has(st.latest.from))st.history.set(st.latest.from,{...st.latest,observed:true});
      }
      st.live.set(c.from,c);trim(st.live,1200);trim(st.history);
      st.latest=c;st.seen=Date.now();st.serverTime=eventTime;
      if(eventTime){const q={at:eventTime,seen:st.seen,price:c.close};const prev=st.quotes.at(-1);if(!prev||q.at>prev.at){st.quotes.push(q);st.quotes=st.quotes.filter(x=>x.seen>=st.seen-90000).slice(-1200);}}
      frames++;reconcile();onChange();
    } else if(d.name==="candles"&&Array.isArray(d.msg?.candles)){
      if(d.msg.candles.length>2000)return;
      const rows=d.msg.candles.map(normalizeIQ);
      if(!rows.length||rows.some(c=>!c)||rows.some(c=>c.to-c.from!==rows[0].to-rows[0].from))return;
      const dedup=new Map();
      for(const c of rows){if(dedup.has(c.from))return;dedup.set(c.from,c)}
      const req=requests.get(String(d.request_id));
      requests.delete(String(d.request_id));
      const explicit=d.msg.active_id, asset=safeId(explicit)?explicit:null;
      if(req && req.size===rows[0].to-rows[0].from && (asset===null||asset===req.asset)){
        const st=get(req.asset,req.size);
        if(st){for(const c of rows){if(c.to*1000<=Date.now()-2000){const old=st.history.get(c.from);if(!old||same(old,c))st.history.set(c.from,c);}}trim(st.history);}
        frames++;reconcile();onChange();return;
      }
      pending.push({size:rows[0].to-rows[0].from,asset,rows:[...dedup.values()]});
      if(pending.length>50)pending.shift();
      frames++;reconcile();onChange();
    }
  }
  function list(){return [...streams.values()].map(s=>({key:s.key,asset:s.asset,size:s.size,seen:s.seen,count:series(s.asset,s.size).length,openCandle:s.latest?{...s.latest}:null,price:s.latest?.close,asOf:s.latest?.from*1000,serverTime:s.serverTime,quotes:s.quotes}));}
  function series(asset,size){
    const s=streams.get(key(asset,size));if(!s||!s.latest)return [];
    const ordered=[...s.history.values()].filter(c=>c.to<=s.latest.from).sort((a,b)=>a.from-b.from);
    // Usar exclusivamente el tramo consecutivo que termina justo antes de la vela abierta.
    const result=[];let expected=s.latest.from;
    for(let i=ordered.length-1;i>=0;i--){const c=ordered[i];if(c.to!==expected)break;result.unshift({...c});expected=c.from}
    return result.slice(-600);
  }
  // Pide a IQ velas de 1 min ya guardadas (solo lectura; misma petición que hace el gráfico).
  function history(asset,to){
    return new Promise(done=>{
      if(stopped||ws.readyState!==1||!safeId(asset)||!safeId(to))return done(null);
      const id="co-h-"+Date.now()+"-"+(++seq);
      const msg=template?JSON.parse(JSON.stringify(template)):{name:'sendMessage',msg:{name:'get-candles',version:'2.0',body:{}}};
      msg.request_id=id;
      const body={...msg.msg.body,active_id:asset,size:60,to,count:1000,only_closed:true};
      delete body.from;delete body.from_id;delete body.to_id;
      msg.msg.body=body;
      const timer=setTimeout(()=>{waiting.delete(id);done(null)},8000);
      waiting.set(id,rows=>{clearTimeout(timer);done(rows)});
      originalSend.call(ws,JSON.stringify(msg));
    });
  }
  function stop(){if(stopped)return;stopped=true;ws.removeEventListener("message",handle);ws.removeEventListener("close",close);onChange()}
  function close(){stop()}
  ws.addEventListener("message",handle);ws.addEventListener("close",close);
  return {list,series,history,stop,assetName:id=>marketNames.get(id),candidate:()=>requested,status:()=>({connected:!stopped&&ws.readyState===1,frames,unmatched})};
}


(()=>{const Native=window.WebSocket;let current=null;let session=null;let sockets=0;function report(){const list=current?.list()||[];window.postMessage({source:'CANDLE_ORACLE',type:'STATUS',sockets,candles:current?.status().frames||0,lastUpdate:list.length?new Date(Math.max(...list.map(x=>x.seen))).toISOString():null},location.origin);}window.WebSocket=new Proxy(Native,{construct(t,a,n){const ws=Reflect.construct(t,a,n);if(new URL(ws.url).hostname==='ws.iqoption.com'){ws.addEventListener('open',()=>{sockets++;report()});ws.addEventListener('close',()=>{sockets=Math.max(0,sockets-1);report()});session=(typeof crypto?.randomUUID==="function"?crypto.randomUUID():Date.now()+"-"+Math.random().toString(36).slice(2));current=createCollector(ws,report);}return ws;}});window.addEventListener('message',e=>{if(e.source!==window||e.origin!==location.origin)return;if(e.data?.type==='ORACLE_REQUEST_STATUS')report();if(e.data?.type==='ORACLE_HISTORY'){const id=e.data.requestId;Promise.resolve(current?.history(e.data.asset,e.data.to)??null).then(rows=>window.postMessage({type:'ORACLE_HISTORY_RESULT',requestId:id,rows},location.origin));}if(e.data?.type==='ORACLE_SNAPSHOT'){const list=current?.list()||[];window.postMessage({type:'ORACLE_SNAPSHOT_RESULT',requestId:e.data.requestId,snapshot:{protocol:290,list,session,snapshotAt:Date.now(),candidate:current?.candidate()||null,series:Object.fromEntries(list.map(x=>[x.key,current.series(x.asset,x.size)])),names:Object.fromEntries(list.map(x=>[x.asset,current.assetName(x.asset)||null])),status:current?.status()||{connected:false,frames:0,unmatched:0}}},location.origin);}});report();})();