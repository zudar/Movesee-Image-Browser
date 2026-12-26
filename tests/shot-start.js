const fs=require('fs'),path=require('path');
(async()=>{
const t=await(await fetch('http://127.0.0.1:9333/json/list')).json();
const p=t.find(x=>x.type==='page'&&/index.html/.test(x.url));
const ws=new WebSocket(p.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
let n=0;const m=new Map();ws.onmessage=e=>{const d=JSON.parse(e.data);if(d.id&&m.has(d.id)){const q=m.get(d.id);m.delete(d.id);d.error?q.reject(new Error(JSON.stringify(d.error))):q.resolve(d.result);}};
const send=(k,v)=>new Promise((res,rej)=>{const id=++n;m.set(id,{resolve:res,reject:rej});ws.send(JSON.stringify({id,method:k,params:v}));});
await send('Page.setWebLifecycleState',{state:'active'}).catch(()=>{});
const r=await send('Runtime.evaluate',{expression:'({root: window.__app.state.cfg.root, theme: window.__app.state.cfg.theme, ui: window.__app.state.cfg.ui, thumb: window.__app.state.cfg.thumbSize, hidden: document.getElementById("app").classList.contains("panels-hidden")})',returnByValue:true});
console.log(JSON.stringify(r.result.value));
const s=await send('Page.captureScreenshot',{format:'png'});
fs.writeFileSync(path.join(__dirname,'ui-start.png'),Buffer.from(s.data,'base64'));
ws.close();})();

