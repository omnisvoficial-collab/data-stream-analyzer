const $=id=>document.getElementById(id);
async function paint(){
  const {session,status,hist2:hist}=await chrome.storage.local.get(["session","status","hist2"]);
  $("form").hidden=!!session;$("out").hidden=!session;
  $("who").textContent=session?"Conectado como "+session.email:"Ingresa tus credenciales una sola vez.";
  if(session&&status){
    const h=Object.values(hist||{});
    $("msg").textContent=status.text+(h.length?` · Historial: ${h.filter(x=>x.n>=1000).length} mercado(s), ${h.reduce((a,x)=>a+x.n,0)} velas.`:"");
  }
}
$("form").onsubmit=async e=>{e.preventDefault();$("msg").textContent="Conectando…";
  const r=await chrome.runtime.sendMessage({type:"LOGIN",email:$("email").value.trim(),password:$("password").value});
  $("password").value="";$("msg").textContent=r?.error||"Conectado.";paint()};
$("out").onclick=async()=>{await chrome.runtime.sendMessage({type:"LOGOUT"});$("msg").textContent="";paint()};
paint();setInterval(paint,1500);
