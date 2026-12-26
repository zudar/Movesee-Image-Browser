'use strict';
/* 冷启动检查：不点任何按钮，看是否自动扫描出图 */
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
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await send('Page.bringToFront').catch(() => {});

  console.log(JSON.stringify(await ev(`
    for (let i = 0; i < 60 && !state.all.length; i++) await sleep(100);
    await sleep(600);
    return {
      lang: window.I18N.getLang(),
      title: document.title,
      pool: state.all.length,
      scanning: state.scanning,
      selected: state.preview.item && state.preview.item.name,
      imgVisible: !document.getElementById('pvImg').hidden,
      zoom: document.getElementById('zoomLabel').textContent,
      toast: (document.getElementById('stageToast') || {}).textContent || ''
    };
  `)));
  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

