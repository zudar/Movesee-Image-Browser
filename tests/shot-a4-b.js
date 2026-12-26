'use strict';
/* 用 fromSurface:false 抓帧（窗口被遮挡时也稳定），并强制前台 */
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

  const m = await send('Page.getLayoutMetrics');
  const w = Math.round(m.cssLayoutViewport.clientWidth);
  const h = Math.round(m.cssLayoutViewport.clientHeight);
  const shot = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png', fromSurface: false, clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: false });
    fs.writeFileSync(path.join(__dirname, name), Buffer.from(s.data, 'base64'));
    console.log('saved', name);
  };

  const root = process.env.TEST_ROOT || path.join(process.env.TEMP || '.', 'limg-test');
  console.log('prep', JSON.stringify(await ev(`
    const res = await A.api.setConfig({ root: ${JSON.stringify(root)}, recursive: true, language: 'zh' });
    state.cfg = res.config; A.applyLanguage();
    await A.startScan();
    for (let i = 0; i < 300 && state.scanning; i++) await sleep(100);
    await sleep(800);
    const p = state.all.find((i) => /big_01/.test(i.name)) || state.all[0];
    if (p) { A.selectByPath(p.path, false); await sleep(900); }
    A.showPanels(); await sleep(500);
    return { total: state.all.length, cls: document.getElementById('app').className, full: document.getElementById('btnFull').textContent };
  `)));
  await shot('a4-2-panels.png');

  await ev(`A.hidePanels(); await sleep(500); return 1;`);
  await shot('a4-1-immersive.png');

  await ev(`A.showPanels(); await sleep(300); document.getElementById('btnSettings').click(); await sleep(700); return 1;`);
  await shot('a4-3-settings.png');
  await ev(`document.getElementById('btnCloseSettings').click(); await sleep(300); return 1;`);

  await ev(`await A.api.setConfig({ language: 'en' }); const r = await A.api.getConfig(); state.cfg = r.config; A.applyLanguage(); A.showPanels(); await sleep(500); return 1;`);
  await shot('a4-4-english.png');

  await ev(`await A.api.setConfig({ language: 'zh' }); const r = await A.api.getConfig(); state.cfg = r.config; A.applyLanguage(); A.showPanels(); await sleep(400); return 1;`);
  await shot('a4-5-zh-panels.png');

  // 全屏态：点按钮后截图（面板展开，按钮显示"退出全屏"）
  const fsInfo = await ev(`
    const btn = document.getElementById('btnFull');
    btn.click(); await sleep(1500);
    A.showPanels(); await sleep(400);
    const s = await A.api.windowState();
    return { fullscreen: s.fullscreen, label: btn.textContent, w: window.innerWidth, h: window.innerHeight };
  `);
  console.log('fullscreen', JSON.stringify(fsInfo));
  const m2 = await send('Page.getLayoutMetrics');
  const s2 = await send('Page.captureScreenshot', { format: 'png', fromSurface: false, clip: { x: 0, y: 0, width: Math.round(m2.cssLayoutViewport.clientWidth), height: Math.round(m2.cssLayoutViewport.clientHeight), scale: 1 }, captureBeyondViewport: false });
  fs.writeFileSync(path.join(__dirname, 'a4-6-fullscreen.png'), Buffer.from(s2.data, 'base64'));
  console.log('saved a4-6-fullscreen.png');

  await ev(`const b = document.getElementById('btnFull'); b.click(); await sleep(1000); return 1;`);
  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
