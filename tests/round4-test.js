'use strict';
/* 第四轮四项需求验证：默认英文 / ESC 退全屏 / 拖入图片 / 上下左右边距 */
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.CDP_PORT || 9333);

(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => /index/.test(p.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (mm, p) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); pend.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method: mm, params: p })); });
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

  const root = process.env.TEST_ROOT || path.join(process.env.TEMP || '.', 'limg-test');

  /* 1) 默认英文：非法语言值 → en；界面文案走英文 */
  console.log('lang', JSON.stringify(await ev(`
    const a = (await A.api.setConfig({ language: 'zz' })).config.language;
    const r = await A.api.getConfig(); state.cfg = r.config; A.applyLanguage();
    const s = (await A.api.setConfig({ language: 'en' })).config;
    state.cfg = s; A.applyLanguage();
    return { normalize: a, now: A.api && window.I18N.getLang(), btnFull: document.getElementById('btnFull').textContent,
             leftScope: document.getElementById('leftScopeLabel').textContent,
             t: window.I18N.t('set.marginTitle') };
  `)));

  /* 2) 扫描 + 边距 */
  console.log('prep', JSON.stringify(await ev(`
    const res = await A.api.setConfig({ root: ${JSON.stringify(root)}, recursive: true, language: 'en' });
    state.cfg = res.config; A.applyLanguage();
    await A.startScan();
    for (let i = 0; i < 300 && state.scanning; i++) await sleep(100);
    await sleep(600);
    const p = state.all.find((i) => /big_01/.test(i.name)) || state.all[0];
    if (p) { A.selectByPath(p.path, false); await sleep(900); }
    A.showPanels(); await sleep(400);
    return { total: state.all.length, lang: window.I18N.getLang() };
  `)));
  await shot('r4-1-english-default.png');

  /* 3) 设置页：显示边距输入 */
  await ev(`document.getElementById('btnSettings').click(); await sleep(600);
    document.getElementById('settingsMask').querySelector('.modal-body').scrollTop = 9999;
    await sleep(400); return 1;`);
  await shot('r4-2-settings-margin.png');
  await ev(`document.getElementById('btnCloseSettings').click(); await sleep(300); return 1;`);

  /* 4) 边距生效：设 60/80/40/120 后量 padding 与图片盒 */
  console.log('margin', JSON.stringify(await ev(`
    const res = await A.api.setConfig({ ui: { margin: { top: 60, right: 80, bottom: 40, left: 120 } } });
    state.cfg = res.config;
    A.applyStageMargin(state.cfg.ui.margin);
    A.autoFit(); await sleep(500);
    const st = document.getElementById('stage');
    const cs = getComputedStyle(st);
    const img = document.getElementById('pvImg').getBoundingClientRect();
    const box = st.getBoundingClientRect();
    A.showPanels(); await sleep(300);
    return {
      padding: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft],
      leftGap: Math.round(img.left - box.left),
      rightGap: Math.round(box.right - img.right),
      topGap: Math.round(img.top - box.top),
      bottomGap: Math.round(box.bottom - img.bottom),
      scale: +state.preview.scale.toFixed(4)
    };
  `)));
  await shot('r4-3-margin-applied.png');

  /* 5) 拖入：真实路径 → 临时图片池 */
  console.log('drop', JSON.stringify(await ev(`
    const p1 = ${JSON.stringify(path.join(root, 'sub'))};
    const files = [state.all[0].path, state.all[1].path];
    await A.handleDroppedPaths(files);
    await sleep(900);
    return { pool: state.all.length, dropPool: state.dropPool, scopeLabel: document.getElementById('leftScopeLabel').textContent,
             sel: state.preview.item && state.preview.item.name, folders: null };
  `)));

  /* 6) 拖放提示浮层（合成 dragenter） */
  await ev(`const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.png', { type: 'image/png' }));
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
    await sleep(400);
    return { overlay: !document.getElementById('dropOverlay').classList.contains('hidden') };`).then((r) => console.log('overlay', JSON.stringify(r)));
  await shot('r4-4-drop-overlay.png');
  await ev(`const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.png', { type: 'image/png' }));
    window.dispatchEvent(new DragEvent('dragleave', { dataTransfer: dt, bubbles: true }));
    await sleep(300); return 1;`);

  /* 7) ESC 退全屏 */
  console.log('esc', JSON.stringify(await ev(`
    await A.toggleWindowFullscreen();
    await sleep(1200);
    const before = (await A.api.windowState()).fullscreen;
    const labelBefore = document.getElementById('btnFull').textContent;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(1400);
    const after = (await A.api.windowState()).fullscreen;
    return { before, after, labelBefore, labelAfter: document.getElementById('btnFull').textContent, size: [window.innerWidth, window.innerHeight] };
  `)));

  /* 8) 复位边距为 0，保持配置干净 */
  console.log('reset', JSON.stringify(await ev(`
    const res = await A.api.setConfig({ ui: { margin: { top: 0, right: 0, bottom: 0, left: 0 } }, language: 'en' });
    state.cfg = res.config; A.applyStageMargin(state.cfg.ui.margin); A.applyLanguage();
    return { lang: state.cfg.language, margin: state.cfg.ui.margin };
  `)));

  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
