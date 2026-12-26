setInterval(()=>chrome.runtime.sendMessage({type:"TICK"}).catch(()=>{}),1000);
