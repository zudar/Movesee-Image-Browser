'use strict';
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
  console.log('result', JSON.stringify(await ev(`return await A.api.setTitleBar({ color: '#0a1120', symbolColor: '#cfdcf5' });`)));
  console.log('light', JSON.stringify(await ev(`return await A.api.setTitleBar({ color: '#eef3fa', symbolColor: '#1b2432' });`)));
  console.log('vars', JSON.stringify(await ev(`const cs = getComputedStyle(document.documentElement);
    return { tb: cs.getPropertyValue('--titlebar-tint').trim(), theme: document.documentElement.getAttribute('data-theme') };`)));
  ws.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
