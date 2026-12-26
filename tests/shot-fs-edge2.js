'use strict';
/* 全屏：1.78 宽图 + 旋转成竖图 两种极端情况贴边复核 */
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

  const rect = `const r = document.getElementById('pvImg').getBoundingClientRect();
    return { scale: +state.preview.scale.toFixed(3), left: Math.round(r.left), right: Math.round(innerWidth - r.right),
      top: Math.round(r.top), bottom: Math.round(innerHeight - r.bottom), win: innerWidth + 'x' + innerHeight };`;

  await ev(`await A.toggleWindowFullscreen(); await sleep(1300); A.showPanels(); await sleep(400); return state.fullscreen;`);

  console.log('wide178', JSON.stringify(await ev(`
    const it = state.all.find((i) => /big_09/.test(i.name)) || state.all[0];
    A.selectByPath(it.path, false); await sleep(1300); A.showPanels(); await sleep(400);
    ${rect}
  `)));
  await shot('r5-6-fullscreen-wide.png');

  console.log('portrait', JSON.stringify(await ev(`
    A.rotate && A.rotate(90); await sleep(900); A.showPanels(); await sleep(400);
    ${rect}
  `)));
  await shot('r5-7-fullscreen-portrait.png');

  await ev(`A.rotate && A.rotate(-90); await sleep(600); await A.exitWindowFullscreen(); await sleep(900); A.showPanels(); await sleep(300); return 1;`);
  ws.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
