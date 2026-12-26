'use strict';
/* 第五轮：自绘标题栏 + 全屏贴合复核 */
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
  await send('Page.reload', { ignoreCache: true });
  await new Promise((r) => setTimeout(r, 2600));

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

  const root = process.env.TEST_ROOT || path.join(process.env.TEMP || '.', 'limg-test');

  console.log('prep', JSON.stringify(await ev(`
    const res = await A.api.setConfig({ root: ${JSON.stringify(root)}, recursive: true, language: 'en',
      ui: { margin: { top: 0, right: 0, bottom: 0, left: 0 } } });
    state.cfg = res.config; A.applyLanguage(); A.applyStageMargin(state.cfg.ui.margin);
    await A.startScan();
    for (let i = 0; i < 300 && state.scanning; i++) await sleep(100);
    await sleep(600);
    const p = state.all.find((i) => /big_0/.test(i.name)) || state.all[0];
    if (p) { A.selectByPath(p.path, false); await sleep(900); }
    A.showPanels(); await sleep(500);
    const img = document.getElementById('pvImg');
    return { total: state.all.length, lang: window.I18N.getLang(), mode: state.preview.mode,
      scale: +state.preview.scale.toFixed(3), imgW: Math.round(img.getBoundingClientRect().width),
      imgH: Math.round(img.getBoundingClientRect().height), stageW: document.getElementById('stage').clientWidth,
      stageH: document.getElementById('stage').clientHeight, winW: innerWidth, winH: innerHeight };
  `)));
  await shot('r5-1-titlebar-dark.png');

  // 全屏：图片应贴屏幕左右边
  console.log('fs', JSON.stringify(await ev(`
    await A.toggleWindowFullscreen(); await sleep(1200); A.showPanels(); await sleep(600);
    const img = document.getElementById('pvImg'); const r = img.getBoundingClientRect();
    return { full: state.fullscreen, left: Math.round(r.left), right: Math.round(innerWidth - r.right),
      top: Math.round(r.top), bottom: Math.round(innerHeight - r.bottom), winW: innerWidth, winH: innerHeight };
  `)));
  await shot('r5-2-fullscreen-fit.png');

  // 退出全屏回窗口态
  console.log('back', JSON.stringify(await ev(`
    await A.exitWindowFullscreen(); await sleep(1200); A.showPanels(); await sleep(500);
    const img = document.getElementById('pvImg'); const r = img.getBoundingClientRect();
    return { full: state.fullscreen, left: Math.round(r.left), right: Math.round(innerWidth - r.right),
      top: Math.round(r.top), bottom: Math.round(innerHeight - r.bottom), winW: innerWidth, winH: innerHeight };
  `)));
  await shot('r5-3-window-fit.png');

  // 亮色主题下的标题栏
  console.log('light', JSON.stringify(await ev(`
    const r = await A.api.setConfig({ theme: 'light' }); state.cfg = r.config; A.applyTheme('light'); A.applyAppearance();
    A.showPanels(); await sleep(600); return 1;
  `)));
  await shot('r5-4-titlebar-light.png');

  await ev(`const r = await A.api.setConfig({ theme: 'dark' }); state.cfg = r.config; A.applyTheme('dark'); A.applyAppearance(); A.showPanels(); await sleep(400); return 1;`);
  ws.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
