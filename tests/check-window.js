'use strict';
/* 检查窗口是否可见 / 位置 / 大小（打包版） */
const PORT = Number(process.env.CDP_PORT || 9353);
(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => /index/.test(p.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (mm, p) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method: mm, params: p })); });
  await send('Runtime.enable');
  const win = await send('Browser.getWindowForTarget', { targetId: t.id }).catch((e) => ({ err: String(e) }));
  console.log('window', JSON.stringify(win));
  const r = await send('Runtime.evaluate', {
    expression: `({ vis: document.visibilityState, focus: document.hasFocus(), w: innerWidth, h: innerHeight,
      title: document.title, tb: document.getElementById('titlebar') ? document.getElementById('titlebar').offsetHeight : -1,
      lang: window.I18N && window.I18N.getLang(), total: window.__app ? window.__app.state.all.length : -1,
      cfgRoot: window.__app ? window.__app.state.cfg.root : '' })`,
    returnByValue: true
  });
  console.log('page', JSON.stringify(r.result.value));
  ws.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
