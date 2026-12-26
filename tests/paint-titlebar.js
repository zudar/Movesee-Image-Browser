'use strict';
/* 把标题栏及窗口按钮染成醒目色，用于整窗截图核对 */
const PORT = Number(process.env.CDP_PORT || 9333);
const color = process.argv[2] || '#ffffff';
const symbolColor = process.argv[3] || '#ff0000';
(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => /index/.test(p.url));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (mm, p) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method: mm, params: p })); });
  await send('Runtime.enable');
  const r = await send('Runtime.evaluate', {
    expression: `(async()=>{const t=document.getElementById('titlebar');t.style.background='${color}';t.style.backgroundImage='none';
      const res = await window.api.setTitleBar({ color: '${color}', symbolColor: '${symbolColor}' });return res;})()`,
    awaitPromise: true, returnByValue: true
  });
  console.log(JSON.stringify(r.result && r.result.value));
  await new Promise((r2) => setTimeout(r2, 800));
  ws.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
