'use strict';
/* 全屏下宽图 / 竖图的贴边复核 */
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.CDP_PORT || 9333);

(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => /index/.test(p.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (mm, p) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method: mm, params: p })); });
  const ev = async (b) => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{const A=window.__app,state=A.state,sleep=(ms)=>new Promise(r=>setTimeout(r,ms));${b}})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text));
    return r.result.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await send('Page.bringToFront').catch(() => {});

  const shot = async (name) => {
    const m = await send('Page.getLayoutMetrics');
    const s = await send('Page.captureScreenshot', {
      format: 'png', fromSurface: false,
      clip: { x: 0, y: 0, width: Math.round(m.cssLayoutViewport.clientWidth), height: Math.round(m.cssLayoutViewport.clientHeight), scale: 1 },
      captureBeyondViewport: false
    });
    fs.writeFileSync(path.join(__dirname, name), Buffer.from(s.data, 'base64'));
    console.log('saved', name);
  };

  // 找一张最宽的、一张最高的
  console.log('pick', JSON.stringify(await ev(`
    const imgs = state.all.filter((i) => i.w && i.h);
    const wide = imgs.slice().sort((a, b) => (b.w / b.h) - (a.w / a.h))[0];
    const tall = imgs.slice().sort((a, b) => (a.w / a.h) - (b.w / b.h))[0];
    window.__pick = { wide: wide && wide.path, tall: tall && tall.path };
    return { wide: wide && [wide.name, wide.w, wide.h], tall: tall && [tall.name, tall.w, tall.h] };
  `)));

  await ev(`await A.toggleWindowFullscreen(); await sleep(1200); A.showPanels(); await sleep(500); return state.fullscreen;`);
  console.log('wide', JSON.stringify(await ev(`
    A.selectByPath(window.__pick.wide, false); await sleep(1200); A.showPanels(); await sleep(400);
    const r = document.getElementById('pvImg').getBoundingClientRect();
    return { scale: +state.preview.scale.toFixed(3), left: Math.round(r.left), right: Math.round(innerWidth - r.right),
      top: Math.round(r.top), bottom: Math.round(innerHeight - r.bottom) };
  `)));
  await shot('r5-6-fullscreen-wide.png');

  console.log('tall', JSON.stringify(await ev(`
    A.selectByPath(window.__pick.tall, false); await sleep(1200); A.showPanels(); await sleep(400);
    const r = document.getElementById('pvImg').getBoundingClientRect();
    return { scale: +state.preview.scale.toFixed(3), left: Math.round(r.left), right: Math.round(innerWidth - r.right),
      top: Math.round(r.top), bottom: Math.round(innerHeight - r.bottom) };
  `)));
  await shot('r5-7-fullscreen-tall.png');

  await ev(`await A.exitWindowFullscreen(); await sleep(900); A.showPanels(); await sleep(300); return 1;`);
  ws.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
