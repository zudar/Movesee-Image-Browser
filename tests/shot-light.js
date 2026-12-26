'use strict';
/* 亮色主题 + 面板展开截图 */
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
    const r = await send('Runtime.evaluate', { expression: `(async () => { const A = window.__app; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); ${body} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text));
    return r.result.value;
  };
  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}

  await evaluate(`
    const res = await A.api.setConfig({ theme: 'light', previewBg: '' });
    state.cfg.theme = 'light'; state.cfg.previewBg = '';
    A.applyTheme('light'); A.applyPreviewBg();
    A.showPanels(); await sleep(400);
    A.poke({ type: 'mousemove', target: document.body });
    return true;
  `);
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(__dirname, 'shot-light.png'), Buffer.from(s.data, 'base64'));
  console.log('light shot ok');
  ws.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
