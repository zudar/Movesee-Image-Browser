'use strict';
/* 主题截图：逐个主题切一遍并抓帧，另加一张"低透明度 + 强磨砂"演示 */
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.CDP_PORT || 9333);
(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => /index/.test(p.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let s = 0; const p = new Map(); const errs = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && p.has(m.id)) { const q = p.get(m.id); p.delete(m.id); m.error ? q.j(m.error) : q.r(m.result); return; } if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); };
  const send = (mm, pp) => new Promise((r, j) => { const id = ++s; p.set(id, { r, j }); ws.send(JSON.stringify({ id, method: mm, params: pp })); });
  const ev = async (b) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{const A=window.__app,state=A.state,sleep=(ms)=>new Promise(r=>setTimeout(r,ms));${b}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text)); return r.result.value; };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.setWebLifecycleState', { state: 'active' }).catch(() => {});
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await send('Page.bringToFront').catch(() => {});

  const shot = async (name) => {
    const m = await send('Page.getLayoutMetrics');
    const w = Math.round(m.cssLayoutViewport.clientWidth), h = Math.round(m.cssLayoutViewport.clientHeight);
    const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: false, clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: false });
    fs.writeFileSync(path.join(__dirname, name), Buffer.from(r.data, 'base64'));
    console.log('saved', name, w + 'x' + h);
  };

  const root = process.env.TEST_ROOT || path.join(process.env.TEMP || '.', 'limg-test');
  console.log('prep', JSON.stringify(await ev(`
    const r0 = await A.api.getConfig(); state.cfg = r0.config; A.applyLanguage();
    if (!state.all.length) { const r = await A.api.setConfig({ root: ${JSON.stringify(root)}, recursive: true }); state.cfg = r.config; await A.startScan(); for (let i=0;i<80&&state.scanning;i++) await sleep(80); }
    const p = state.all.find(i => /big_01/.test(i.name)) || state.all[0];
    if (p && !state.sel) { A.selectByPath(p.path, false); await sleep(800); }
    A.showPanels(); await sleep(400);
    return { total: state.all.length, theme: document.documentElement.dataset.theme };
  `)));

  const themes = [['dark', 'a4-theme-dark.png'], ['light', 'a4-theme-light.png'], ['night', 'a4-theme-night.png'], ['graphite', 'a4-theme-graphite.png'], ['moss', 'a4-theme-moss.png'], ['violet', 'a4-theme-violet.png']];
  for (const [key, file] of themes) {
    await ev(`
      state.cfg = (await A.api.setConfig({ theme: '${key}' })).config;
      state.lookPreview = null; A.applyTheme('${key}'); A.applyAppearance(); A.applyPreviewBg();
      A.showPanels(); await sleep(350);
      return 1;
    `);
    await shot(file);
  }

  // 低不透明度 + 强磨砂（证明透明度可调）
  await ev(`
    const r = await A.api.setConfig({ theme: 'dark', appearance: { panelAlpha: 0.55, blur: 34, ctlAlpha: 0.16, radius: 22 } });
    state.cfg = r.config; A.applyTheme('dark'); A.applyAppearance(); A.showPanels(); await sleep(400); return 1;
  `);
  await shot('a4-theme-frost55.png');

  // 设置页（含主题下拉 + 4 个滑杆）
  await ev(`
    const r = await A.api.setConfig({ appearance: { panelAlpha: null, blur: null, ctlAlpha: null, radius: null } });
    state.cfg = r.config; A.applyTheme('dark'); A.applyAppearance();
    document.getElementById('btnSettings').click(); await sleep(700); return 1;
  `);
  await shot('a4-settings-look.png');
  await ev(`document.getElementById('btnCloseSettings').click(); await sleep(200); return 1;`);

  // 英文设置页（主题名/滑杆文案）
  await ev(`
    const r = await A.api.setConfig({ language: 'en' }); state.cfg = r.config; A.applyLanguage();
    document.getElementById('btnSettings').click(); await sleep(600); return 1;
  `);
  await shot('a4-settings-look-en.png');
  await ev(`document.getElementById('btnCloseSettings').click(); const r2 = await A.api.setConfig({ language: 'zh' }); state.cfg = r2.config; A.applyLanguage(); return 1;`);

  console.log('errors', errs.length ? JSON.stringify(errs) : 'none');
  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
