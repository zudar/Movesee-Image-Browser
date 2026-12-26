'use strict';
/* 交互自测：真实鼠标/键盘事件驱动面板显隐、缩放、拖拽；配置项对显隐与动效的影响 */
const PORT = Number(process.env.CDP_PORT || 9333);

(async () => {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page' && /index\.html/.test(t.url));
  if (!page) throw new Error('未找到页面');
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
    const r = await send('Runtime.evaluate', { expression: `(async () => { const A = window.__app; const state = A.state; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); ${body} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text));
    return r.result.value;
  };
  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', Object.assign({ type, x, y, button: 'none', clickCount: 0 }, extra));
  const key = async (k, code, keyCode) => {
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  };

  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}
  try { await send('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch (e) {}

  const geom = await evaluate(`
    if (!state.all.length) {
      await A.startScan();
      for (let i = 0; i < 200 && state.scanning; i++) await sleep(150);
    }
    if (state.all.length) { A.selectByPath(state.all[0].path, false); await sleep(900); }
    const s = document.getElementById('stage').getBoundingClientRect();
    return { cx: Math.round(s.x + s.width / 2), cy: Math.round(s.y + s.height / 2), w: s.width, h: s.height, item: state.all[0] ? state.all[0].name : null };
  `);

  // 1) 真实鼠标移动唤醒面板
  await evaluate(`A.hidePanels(); await sleep(350); return true;`);
  await mouse('mouseMoved', geom.cx, geom.cy);
  await new Promise((r) => setTimeout(r, 200));
  const byMove = await evaluate(`return { hidden: document.getElementById('app').classList.contains('panels-hidden') };`);

  // 2) 键盘按键唤醒面板
  await evaluate(`A.hidePanels(); await sleep(350); return true;`);
  await key('ArrowRight', 'ArrowRight', 39);
  await new Promise((r) => setTimeout(r, 200));
  const byKey = await evaluate(`return { hidden: document.getElementById('app').classList.contains('panels-hidden'), selected: state.selectedPath ? state.selectedPath.split(/[\\\\/]/).pop() : null };`);

  // 3) 滚轮缩放
  const zoomBefore = await evaluate(`return +state.preview.scale.toFixed(3);`);
  await mouse('mouseWheel', geom.cx, geom.cy, { deltaX: 0, deltaY: -120 });
  await new Promise((r) => setTimeout(r, 300));
  const zoomAfter = await evaluate(`return { scale: +state.preview.scale.toFixed(3), mode: state.preview.mode, hit: document.getElementById('stage').classList.contains('dragging') };`);

  // 4) 拖拽平移
  await mouse('mousePressed', geom.cx, geom.cy, { button: 'left', clickCount: 1 });
  await mouse('mouseMoved', geom.cx + 80, geom.cy + 50, { button: 'left' });
  await mouse('mouseMoved', geom.cx + 160, geom.cy + 100, { button: 'left' });
  await mouse('mouseReleased', geom.cx + 160, geom.cy + 100, { button: 'left', clickCount: 1 });
  await new Promise((r) => setTimeout(r, 250));
  const pan = await evaluate(`return { panX: Math.round(state.preview.panX), panY: Math.round(state.preview.panY) };`);

  // 5) 指针停在面板内不自动收起
  await evaluate(`
    const res = await A.api.setConfig({ ui: Object.assign({}, state.cfg.ui, { autohide: 2000, effect: 'slide' }) });
    state.cfg = res.config; A.applyUiConfig();
    A.showPanels(); await sleep(150);
    return true;
  `);
  await mouse('mouseMoved', 60, 500); // 左栏区域
  await new Promise((r) => setTimeout(r, 2600));
  const inPanel = await evaluate(`return { hidden: document.getElementById('app').classList.contains('panels-hidden'), pointerInPanel: state.ui.pointerInPanel };`);

  // 6) autohide=0 -> 常显
  const alwaysOn = await evaluate(`
    const res = await A.api.setConfig({ ui: Object.assign({}, state.cfg.ui, { autohide: 0 }) });
    state.cfg = res.config; A.applyUiConfig();
    A.showPanels();
    await sleep(3200);
    return { hidden: document.getElementById('app').classList.contains('panels-hidden'), autohide: state.cfg.ui.autohide };
  `);

  // 7) 效果 = fade / none 的样式差异
  const effects = await evaluate(`
    const out = {};
    for (const eff of ['fade', 'none', 'slide']) {
      const res = await A.api.setConfig({ ui: Object.assign({}, state.cfg.ui, { effect: eff, autohide: 2000 }) });
      state.cfg = res.config; A.applyUiConfig();
      A.hidePanels(); await sleep(80);
      const tr = getComputedStyle(document.getElementById('panelTop')).transform;
      const op = getComputedStyle(document.getElementById('panelTop')).opacity;
      const dur = getComputedStyle(document.getElementById('panelTop')).transitionDuration;
      out[eff] = { transform: tr, opacity: op, dur };
    }
    A.showPanels(); await sleep(300);
    const res2 = await A.api.setConfig({ ui: Object.assign({}, state.cfg.ui, { effect: 'slide', autohide: 2000 }) });
    state.cfg = res2.config; A.applyUiConfig();
    return out;
  `);

  console.log(JSON.stringify({ geom, byMove, byKey, zoomBefore, zoomAfter, pan, inPanel, alwaysOn, effects }, null, 2));
  ws.close();
})().catch((e) => { console.error('失败:', e.message); process.exit(1); });
