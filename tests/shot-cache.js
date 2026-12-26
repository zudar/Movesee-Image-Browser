'use strict';
/* 截一张"缓存命中"的界面态（便携版/安装版均可，CDP_PORT 指定） */
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.CDP_PORT || 9353);
(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => /index/.test(p.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let s = 0; const p = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && p.has(m.id)) { const q = p.get(m.id); p.delete(m.id); m.error ? q.j(m.error) : q.r(m.result); } };
  const send = (mm, pp) => new Promise((r, j) => { const id = ++s; p.set(id, { r, j }); ws.send(JSON.stringify({ id, method: mm, params: pp })); });
  const ev = async (b) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{const A=window.__app,state=A.state,sleep=(ms)=>new Promise(r=>setTimeout(r,ms));${b}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.setWebLifecycleState', { state: 'active' }).catch(() => {});
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await send('Page.bringToFront').catch(() => {});

  console.log(JSON.stringify(await ev(`
    const r0 = await A.api.getConfig(); state.cfg = r0.config; A.applyLanguage();
    await A.startScan();
    for (let i = 0; i < 60 && state.scanning; i++) await sleep(60);
    await sleep(300);
    const p = state.all.find((i) => /big_01/.test(i.name)) || state.all[0];
    if (p && !state.sel) { A.selectByPath(p.path, false); await sleep(700); }
    A.showPanels(); await sleep(400);
    return { total: state.all.length, toast: document.getElementById('stageToast').textContent, cls: document.getElementById('stageToast').className };
  `)));
  const m = await send('Page.getLayoutMetrics');
  const w = Math.round(m.cssLayoutViewport.clientWidth), h = Math.round(m.cssLayoutViewport.clientHeight);
  const s2 = await send('Page.captureScreenshot', { format: 'png', fromSurface: false, clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: false });
  fs.writeFileSync(path.join(__dirname, 'a4-7-cache-hit.png'), Buffer.from(s2.data, 'base64'));
  console.log('saved a4-7-cache-hit.png', w, h);
  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
