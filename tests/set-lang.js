'use strict';
/* 设语言并回读右键菜单状态（打包版） */
const PORT = Number(process.env.CDP_PORT || 9343);
const lang = process.argv[2] || 'zh';
(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => /index/.test(p.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (mm, p) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method: mm, params: p })); });
  const ev = async (b) => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{const A=window.__app;${b}})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text));
    return r.result.value;
  };
  await send('Runtime.enable');
  console.log('set', JSON.stringify(await ev(`const r = await A.api.setConfig({ language: '${lang}' }); A.state.cfg = r.config; A.applyLanguage(); return r.config.language;`)));
  await new Promise((r) => setTimeout(r, 1800));
  console.log('status', JSON.stringify(await ev(`return await A.api.shellStatus();`)));
  ws.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
