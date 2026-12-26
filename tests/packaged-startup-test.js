'use strict';
/* 便携版：写入根目录后重启，验证「打开即出图」 */
const { execSync } = require('child_process');
const PORT = Number(process.env.CDP_PORT || 9353);
const root = process.env.TEST_ROOT || require('path').join(process.env.TEMP || '.', 'limg-test');

async function connect() {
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
  return { ws, ev };
}

(async () => {
  // 第一阶段：写入根目录（不触发扫描）
  let { ws, ev } = await connect();
  console.log('set root', JSON.stringify(await ev(`
    const res = await A.api.setConfig({ root: ${JSON.stringify(root)}, recursive: true, language: 'en' });
    return { root: res.config.root, lang: res.config.language };
  `)));
  ws.close();

  // 重启进程
  execSync('powershell -NoProfile -Command "Get-Process MoveseeImageBrowser -ErrorAction SilentlyContinue | Stop-Process -Force"');
  await new Promise((r) => setTimeout(r, 2500));
  execSync(`powershell -NoProfile -Command "Start-Process -FilePath 'C:\\Users\\zwf\\Doubao\\chats\\2026-12-24\\new-chat-4\\本地看图工具\\dist\\MoveseeImageBrowser-1.0.0-portable.exe' -ArgumentList '--remote-debugging-port=${PORT}'"`);
  await new Promise((r) => setTimeout(r, 9000));

  // 第二阶段：重启后什么都不点
  ({ ws, ev } = await connect());
  console.log('cold start', JSON.stringify(await ev(`
    for (let i = 0; i < 60 && !state.all.length; i++) await sleep(100);
    await sleep(700);
    return {
      lang: window.I18N.getLang(), title: document.title,
      pool: state.all.length, selected: state.preview.item && state.preview.item.name,
      imgVisible: !document.getElementById('pvImg').hidden,
      toast: document.getElementById('stageToast').textContent
    };
  `)));
  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
