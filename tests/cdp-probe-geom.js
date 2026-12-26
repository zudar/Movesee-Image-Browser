'use strict';
/* 一次性探针：查看舞台/图片几何与背景透明度 */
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
    const r = await send('Runtime.evaluate', { expression: `(async () => { const A = window.__app; ${body} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text));
    return r.result.value;
  };
  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}

  const out = await evaluate(`
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    A.hidePanels();
    await sleep(500);
    A.autoFit();
    await sleep(300);
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; };
    const img = document.getElementById('pvImg');
    return {
      win: { innerW: innerWidth, innerH: innerHeight, dpr: devicePixelRatio },
      app: rect(document.getElementById('app')),
      stage: rect(document.getElementById('stage')),
      img: rect(img),
      imgNatural: { w: img.naturalWidth, h: img.naturalHeight },
      scale: +A.state.preview.scale.toFixed(3),
      transform: img.style.transform,
      previewBgVar: getComputedStyle(document.documentElement).getPropertyValue('--preview-bg').trim(),
      stageBg: getComputedStyle(document.getElementById('stage')).backgroundColor,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      appBg: getComputedStyle(document.getElementById('app')).backgroundColor,
      leftW: getComputedStyle(document.documentElement).getPropertyValue('--left-w').trim()
    };
  `);
  console.log(JSON.stringify(out, null, 2));
  ws.close();
})();
