'use strict';
/* 右键菜单（系统集成）设置页检查：开发态应隐藏该分区 */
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
  await send('Runtime.enable'); await send('Page.enable');
  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await send('Page.bringToFront').catch(() => {});

  console.log('status', JSON.stringify(await ev(`
    const st = await A.api.shellStatus();
    const p = await A.api.openPending();
    return { st, pending: p };`)));

  console.log('settings', JSON.stringify(await ev(`
    await A.openSettings ? A.openSettings() : document.getElementById('btnSettings').click();
    await sleep(800);
    const sec = document.getElementById('shellSection');
    document.querySelector('#settingsMask .modal-body').scrollTop = 9999;
    await sleep(400);
    return { hidden: sec.classList.contains('hidden'), label: document.getElementById('setShellMenu').checked };`)));

  const m = await send('Page.getLayoutMetrics');
  const shot = await send('Page.captureScreenshot', {
    format: 'png', fromSurface: false,
    clip: { x: 0, y: 0, width: Math.round(m.cssLayoutViewport.clientWidth), height: Math.round(m.cssLayoutViewport.clientHeight), scale: 1 },
    captureBeyondViewport: false
  });
  fs.writeFileSync(path.join(__dirname, process.env.SHOT_NAME || 'r6-dev-settings.png'), Buffer.from(shot.data, 'base64'));
  console.log('saved shot');
  ws.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
