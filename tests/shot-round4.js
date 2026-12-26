'use strict';
/* 第四轮视觉复核：英文界面 / 设置页边距 / 拖放提示 / 边距生效 */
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
  await new Promise((r) => setTimeout(r, 2500));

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
    await sleep(700);
    const p = state.all.find((i) => /big_01/.test(i.name)) || state.all[0];
    if (p) { A.selectByPath(p.path, false); await sleep(1000); }
    A.showPanels(); await sleep(400);
    return { total: state.all.length, lang: window.I18N.getLang() };
  `)));
  await shot('r4-1-english-default.png');

  await ev(`document.getElementById('btnSettings').click(); await sleep(700);
    document.getElementById('settingsMask').querySelector('.modal-body').scrollTop = 9999;
    await sleep(400); return 1;`);
  await shot('r4-2-settings-margin.png');

  // 在设置页里直接改边距，验证即时预览
  console.log('live', JSON.stringify(await ev(`
    const set = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('setPadT', 56); set('setPadB', 40); set('setPadL', 96); set('setPadR', 96);
    await sleep(600);
    const cs = getComputedStyle(document.getElementById('stage'));
    return { padding: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft], scale: +state.preview.scale.toFixed(4) };
  `)));
  await ev(`document.getElementById('btnSetCancel').click(); await sleep(500);
    const cs = getComputedStyle(document.getElementById('stage'));
    return { afterCancel: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft] };`).then((r) => console.log('cancel', JSON.stringify(r)));

  // 保存边距，出图
  await ev(`document.getElementById('btnSettings').click(); await sleep(600);
    const set = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('setPadT', 56); set('setPadB', 40); set('setPadL', 96); set('setPadR', 96);
    await sleep(200); document.getElementById('btnSetSave').click(); await sleep(900);
    A.showPanels(); await sleep(300); return 1;`);
  await shot('r4-5-margin-saved.png');

  // 拖放提示浮层
  await ev(`const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.png', { type: 'image/png' }));
    window.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
    await sleep(450); return 1;`);
  await shot('r4-4-drop-overlay.png');
  await ev(`const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.png', { type: 'image/png' }));
    window.dispatchEvent(new DragEvent('dragleave', { dataTransfer: dt, bubbles: true })); await sleep(300); return 1;`);

  // 拖入真实文件 → 临时池
  console.log('drop', JSON.stringify(await ev(`
    await A.handleDroppedPaths([state.all[0].path, state.all[1].path, state.all[2].path]);
    await sleep(1100); A.showPanels(); await sleep(400);
    return { pool: state.all.length, dropPool: state.dropPool, scope: document.getElementById('leftScopeLabel').textContent };
  `)));
  await shot('r4-6-drop-pool.png');

  // 复位
  console.log('reset', JSON.stringify(await ev(`
    const res = await A.api.setConfig({ ui: { margin: { top: 0, right: 0, bottom: 0, left: 0 } }, language: 'en' });
    state.cfg = res.config; A.applyStageMargin(state.cfg.ui.margin);
    await A.startScan();
    for (let i = 0; i < 200 && state.scanning; i++) await sleep(100);
    A.showPanels(); await sleep(300);
    return { dropPool: state.dropPool, total: state.all.length };
  `)));
  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
