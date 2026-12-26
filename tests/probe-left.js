'use strict';
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.CDP_PORT || 9333);
(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => /index/.test(p.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (m, p) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
  const ev = async (b) => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{const A=window.__app,state=A.state,sleep=(ms)=>new Promise(r=>setTimeout(r,ms));${b}})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  const info = await ev(`
    A.showPanels(); await sleep(400);
    const list = document.getElementById('leftList');
    return { sbw: list.offsetWidth - list.clientWidth, sh: list.scrollHeight, ch: list.clientHeight, top: list.scrollTop };
  `);
  console.log('left list', JSON.stringify(info));
  await ev(`document.getElementById('leftList').scrollTop = 200; await sleep(300); return true;`);
  const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 40, width: 200, height: 880, scale: 2 }, captureBeyondViewport: false });
  fs.writeFileSync(path.join(__dirname, 'crop-left.png'), Buffer.from(s.data, 'base64'));
  console.log('saved crop-left.png');
  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
