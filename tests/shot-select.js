'use strict';
/* 打开设置页的语言下拉弹层，并抓整屏（含原生下拉弹层）验证选项文字可见 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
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

  const SEL = process.env.SEL_ID || 'setLanguage';
  const styleInfo = await ev(`
    document.getElementById('btnSettings').click(); await sleep(700);
    const sel = document.getElementById('${SEL}');
    const opt = sel.options[1];
    const cs = getComputedStyle(opt);
    return { count: sel.options.length, optBg: cs.backgroundColor, optColor: cs.color, label: opt.textContent };
  `);
  console.log('option style', JSON.stringify(styleInfo));

  // 打开下拉弹层（原生弹层只能靠整屏截图验证）：用真实鼠标点击
  const box = await ev(`
    document.getElementById('btnSettings').click(); await sleep(700);
    const r = document.getElementById('${SEL}').getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  `);
  console.log('click at', JSON.stringify(box));
  const click = async () => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  };
  await send('Page.bringToFront').catch(() => {});
  await new Promise((r) => setTimeout(r, 1200));
  await click();                       // 窗口此时已在前台，直接打开下拉
  await new Promise((r) => setTimeout(r, 900));
  const out = path.join(__dirname, 'r4-7-select-open.png');
  const ps = `
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width,$b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.X,$b.Y,0,0,$bmp.Size)
$bmp.Save('${out.replace(/\\/g, '\\\\')}',[System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Output 'ok'`;
  const res = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
  console.log('capture', res.trim(), out);

  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
