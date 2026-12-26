'use strict';
/* 重新采集交付截图：用 clip 限定到页面内容区，避免把窗口阴影/透明边一起拍进去 */
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.CDP_PORT || 9333);

(async () => {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page' && /index\.html/.test(t.url));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
  };
  const send = (method, params) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (body) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { const A = window.__app; const state = A.state; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); ${body} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text));
    return r.result.value;
  };
  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}

  const metrics = await send('Page.getLayoutMetrics');
  const w = Math.round(metrics.cssLayoutViewport.clientWidth);
  const h = Math.round(metrics.cssLayoutViewport.clientHeight);
  console.log('viewport', w, h);

  const shot = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: false });
    fs.writeFileSync(path.join(__dirname, name), Buffer.from(s.data, 'base64'));
    console.log('saved', name);
  };

  // 准备：扫描素材目录并选中一张
  const root = process.env.TEST_ROOT || path.join(process.env.TEMP || '.', 'limg-test');
  await evaluate(`
    const res = await A.api.setConfig({ root: ${JSON.stringify(root)}, recursive: true, theme: 'dark', previewBg: '',
      ui: { autohide: 2000, effect: 'slide', duration: 240, scope: 'currentDir' }, thumbSize: 120 });
    state.cfg = res.config;
    A.applyTheme('dark'); A.applyPreviewBg(); A.applyUiConfig();
    state.cfg.root = ${JSON.stringify(root)};
    document.getElementById('modeRecursive') && document.getElementById('modeRecursive').click();
    await A.startScan();
    for (let i = 0; i < 200 && state.scanning; i++) await sleep(150);
    await sleep(1200);
    const pick = state.all.find((i) => /big_01/.test(i.name)) || state.all[0];
    if (pick) { A.selectByPath(pick.path, false); await sleep(1200); }
    return { total: state.all.length, selected: pick ? pick.name : null };
  `).then((v) => console.log('prepared', JSON.stringify(v)));

  // 1) 沉浸态（无面板）
  await evaluate(`A.hidePanels(); await sleep(420); return true;`);
  await shot('ui-immersive.png');

  // 2) 三浮层展开
  await evaluate(`A.showPanels(); await sleep(400); return true;`);
  await shot('ui-panels.png');

  // 3) 设置弹窗
  await evaluate(`document.getElementById('btnSettings').click(); await sleep(700); return true;`);
  await shot('ui-settings.png');
  await evaluate(`document.getElementById('btnCloseSettings').click(); await sleep(250); return true;`);

  // 4) 全屏轮播
  await evaluate(`A.showPanels(); A.openCarousel(true); await sleep(1600); return true;`);
  await shot('ui-carousel.png');
  await evaluate(`A.closeCarousel(); await sleep(400); return true;`);

  ws.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
