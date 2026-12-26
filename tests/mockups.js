'use strict';
/* 生成 5 份「差异明显」的界面风格效果图：真实界面注入 CSS 变体后截图 */
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.CDP_PORT || 9333);
const ROOT = process.env.TEST_ROOT || path.join(process.env.TEMP || '.', 'limg-test');

const VARIANTS = [
  {
    id: 'v1',
    name: 'V1 深蓝磨砂玻璃',
    thumb: 128,
    leftW: 132,
    css: `
      .left-list { scrollbar-width: auto; }
      ::-webkit-scrollbar { width: 4px; height: 4px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: rgba(255,255,255,.22); border-radius: 999px; border: 0; }
      ::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,.42); }

      .panel { background: rgba(13,24,46,.66) !important; border: 1px solid rgba(120,160,255,.22) !important;
        border-radius: 16px !important;
        box-shadow: 0 22px 50px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.07) !important;
        backdrop-filter: blur(26px) saturate(1.25); }
      .panel-top { padding: 10px 12px !important; gap: 10px !important; }
      .panel-bottom { padding: 10px 12px !important; }

      .btn { border-radius: 10px; background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.16); }
      .btn:hover { background: rgba(255,255,255,.16); border-color: rgba(255,255,255,.3); }
      .btn.primary { background: linear-gradient(180deg,#5b9bff,#2f6fe4); border-color: #7fb2ff;
        box-shadow: 0 6px 18px rgba(59,130,246,.45); }
      .btn.active { background: rgba(91,155,255,.26); border-color: #7fb2ff; }
      .input, .select, .dir-label, .seg { border-radius: 10px; background: rgba(255,255,255,.07);
        border-color: rgba(255,255,255,.14); }
      .seg-btn.active { background: #3b82f6; }
      .left-item { border-radius: 12px; border-width: 1px; }
      .left-item.selected { border-width: 2px; box-shadow: 0 0 0 4px rgba(91,155,255,.22); }
      .chip { border-radius: 999px; background: rgba(255,255,255,.07); border-color: rgba(255,255,255,.12); }

      .panel { transition: transform .34s cubic-bezier(.22,1,.36,1), opacity .3s ease !important; }
      .app.panels-hidden .panel-top { transform: translateY(-36%) scale(.98); }
      .app.panels-hidden .panel-bottom { transform: translateY(36%) scale(.98); }
      .app.panels-hidden .panel-left { transform: translateX(-24%) scale(.98); }
    `
  },
  {
    id: 'v2',
    name: 'V2 浅色浮岛（亮色面板）',
    thumb: 132,
    leftW: 136,
    css: `
      .left-list { scrollbar-width: auto; }
      ::-webkit-scrollbar { width: 7px; height: 7px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: #b8c4d6; border-radius: 4px; border: 0; }
      ::-webkit-scrollbar-thumb:hover { background: #8d9cb3; }

      .panel { background: rgba(240,244,250,.94) !important; border: 1px solid #ccd6e4 !important;
        border-radius: 14px !important; color: #1b2430 !important;
        box-shadow: 0 20px 46px rgba(0,0,0,.42) !important; backdrop-filter: blur(10px); }
      .panel { --text: #1b2430; --text-dim: #4f5d70; --text-faint: #7d8899; --border: #d3dce8; --bg-elev: #ffffff; --bg-hover: #e8eef6; }
      .panel-top { padding: 10px !important; gap: 8px !important; }
      .panel-bottom { padding: 10px !important; }

      .btn { background: #fff; border-color: #c8d3e2; color: #22303f; border-radius: 8px;
        box-shadow: 0 1px 2px rgba(23,35,52,.06); }
      .btn:hover { background: #eef3fa; border-color: #a9b8cc; }
      .btn.primary { background: #2563eb; border-color: #2563eb; color: #fff; box-shadow: 0 4px 12px rgba(37,99,235,.28); }
      .btn.primary:hover { background: #1d4ed8; }
      .btn.danger { color: #c23b2e; border-color: #eebcb6; background: #fff5f4; }
      .btn.active { background: #dbe8ff; border-color: #2563eb; color: #1746a2; }
      .input, .select, .dir-label { background: #fff; border-color: #c8d3e2; color: #22303f; border-radius: 8px; }
      .seg { background: #fff; border-color: #c8d3e2; border-radius: 8px; }
      .seg-btn { color: #4f5d70; }
      .seg-btn.active { background: #2563eb; color: #fff; }
      .mini-label, .mini-value, .progress-text, .left-head { color: #6b7889; }
      .left-head { border-bottom-color: #dde5ef; }
      .left-item { border-radius: 8px; background: #e6ecf4; }
      .left-item.selected { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37,99,235,.16); }
      .chip { background: #eaf0f8; border-color: #d3dce8; color: #42505f; }
      .file-name { color: #16202c; }
      .btn.icon { color: #33414f; }

      .panel { transition: transform .28s cubic-bezier(.3,.9,.4,1), opacity .2s ease !important; }
      .app.panels-hidden .panel-top { transform: translateY(-100% - 16px) scale(.99); }
    `
  },
  {
    id: 'v3',
    name: 'V3 霓虹胶囊 + 窄栏',
    thumb: 92,
    leftW: 100,
    css: `
      .left-list { scrollbar-width: auto; }
      ::-webkit-scrollbar { width: 4px; height: 4px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: rgba(56,189,248,.6); border-radius: 999px; border: 0; }
      ::-webkit-scrollbar-thumb:hover { background: rgba(125,211,252,.95); }

      .panel-top, .panel-bottom { border-radius: 999px !important; }
      .panel-left { border-radius: 22px !important; }
      .panel { background: rgba(4,9,18,.74) !important; border: 1px solid rgba(56,189,248,.38) !important;
        box-shadow: 0 0 0 1px rgba(56,189,248,.14), 0 16px 44px rgba(0,120,255,.22) !important;
        backdrop-filter: blur(24px) saturate(1.3); }
      .panel-top { padding: 4px 10px !important; gap: 6px !important; }
      .panel-bottom { padding: 8px 14px !important; }

      .btn { border-radius: 999px; background: rgba(56,189,248,.10); border-color: rgba(56,189,248,.35); color: #bfeaff; }
      .btn:hover { background: rgba(56,189,248,.22); border-color: #7dd3fc; color: #eaf9ff; }
      .btn.primary { background: linear-gradient(180deg,#67e8f9,#22a8e0); border-color: #9beefb; color: #04202c;
        box-shadow: 0 0 16px rgba(34,211,238,.5); }
      .btn.primary:hover { filter: brightness(1.08); }
      .btn.active { background: rgba(56,189,248,.28); border-color: #7dd3fc; color: #fff; }
      .btn.danger { color: #ff8d84; border-color: rgba(255,120,110,.45); background: rgba(255,90,80,.1); }
      .btn.icon, .btn.small { border-radius: 999px; }
      .input, .select, .dir-label, .seg { border-radius: 999px; background: rgba(56,189,248,.08);
        border-color: rgba(56,189,248,.3); color: #d9f4ff; }
      .seg-btn { color: #9dd7ee; }
      .seg-btn.active { background: #22a8e0; color: #04202c; }
      .left-item { border-radius: 999px; border-width: 1px; }
      .left-item.selected { border-width: 2px; border-color: #38bdf8; box-shadow: 0 0 14px rgba(56,189,248,.55); }
      .chip { border-radius: 999px; background: rgba(56,189,248,.1); border-color: rgba(56,189,248,.28); color: #b9e6f7; }

      .panel { transition: transform .46s cubic-bezier(.16,1.06,.3,1), opacity .3s ease, filter .3s ease !important; }
      .app.panels-hidden .panel { filter: blur(6px); }
      .panel { filter: blur(0); }
      .app.panels-hidden .panel-left { transform: translateX(calc(-100% - 18px)) scale(.94); }
      .app.panels-hidden .panel-top { transform: translateY(calc(-100% - 18px)) scale(.95); }
      .app.panels-hidden .panel-bottom { transform: translateY(calc(100% + 18px)) scale(.95); }
    `
  },
  {
    id: 'v4',
    name: 'V4 极简无底色 + 宽左栏大图',
    thumb: 160,
    leftW: 178,
    css: `
      .left-list { scrollbar-width: auto; }
      ::-webkit-scrollbar { width: 10px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: transparent; border-radius: 999px; border: 4px solid transparent; background-clip: content-box; }
      .left-list:hover::-webkit-scrollbar-thumb { background: rgba(255,255,255,.28); background-clip: content-box; }
      ::-webkit-scrollbar { width: 10px; height: 10px; }
      ::-webkit-scrollbar-thumb { background: rgba(255,255,255,.05); border-radius: 999px; border: 4px solid transparent; background-clip: content-box; }

      .panel { background: linear-gradient(180deg, rgba(6,8,12,.62), rgba(6,8,12,.30)) !important;
        border: 0 !important; border-radius: 0 !important; box-shadow: none !important;
        backdrop-filter: blur(6px); }
      .panel-top { padding: 6px 10px !important; gap: 6px !important; }
      .panel-bottom { padding: 6px 10px !important; }
      .panel-left { background: linear-gradient(90deg, rgba(6,8,12,.68), rgba(6,8,12,.10)) !important; }
      .left-head { border-bottom: 0 !important; }

      .btn { background: transparent; border: 0; color: #cfd8e3; border-radius: 6px; height: 26px; }
      .btn:hover { background: rgba(255,255,255,.12); color: #fff; }
      .btn.primary { background: rgba(59,130,246,.9); color: #fff; border-radius: 6px; }
      .btn.primary:hover { background: #4c8dfa; }
      .btn.active { background: rgba(255,255,255,.14); color: #fff; }
      .btn.danger { background: transparent; color: #ff8578; }
      .input, .select, .dir-label { background: rgba(255,255,255,.07); border-color: rgba(255,255,255,.1); border-radius: 6px; }
      .seg { background: rgba(255,255,255,.07); border-color: rgba(255,255,255,.1); border-radius: 6px; }
      .seg-btn.active { background: rgba(59,130,246,.85); }
      .left-item { border-radius: 10px; border-width: 0; box-shadow: 0 4px 14px rgba(0,0,0,.45); }
      .left-item.selected { border-width: 2px; border-color: #6aa6ff; }
      .chip { background: transparent; border-color: rgba(255,255,255,.14); border-radius: 999px; }

      .panel { transition: transform .3s cubic-bezier(.2,.85,.3,1), opacity .24s ease, filter .24s ease !important; }
      .app.panels-hidden .panel { filter: blur(10px); opacity: 0; }
      .app.panels-hidden .panel-top { transform: translateY(-22%); }
      .app.panels-hidden .panel-bottom { transform: translateY(22%); }
      .app.panels-hidden .panel-left { transform: translateX(-14%); }
    `
  },
  {
    id: 'v5',
    name: 'V5 方角贴边 + 高密度',
    thumb: 100,
    leftW: 112,
    css: `
      .left-list { scrollbar-width: auto; }
      ::-webkit-scrollbar { width: 8px; height: 8px; }
      ::-webkit-scrollbar-track { background: #0a0e13; }
      ::-webkit-scrollbar-thumb { background: #38455a; border-radius: 0; border: 0; }
      ::-webkit-scrollbar-thumb:hover { background: #556880; }

      .panel-top { top: 0 !important; left: 0 !important; right: 0 !important; border-radius: 0 !important;
        border-left: 0 !important; border-right: 0 !important; border-top: 0 !important;
        padding: 4px 8px !important; gap: 6px !important; }
      .panel-bottom { bottom: 0 !important; left: 0 !important; right: 0 !important; border-radius: 0 !important;
        border-left: 0 !important; border-right: 0 !important; border-bottom: 0 !important;
        padding: 5px 8px !important; gap: 4px !important; }
      .panel-left { left: 0 !important; border-radius: 0 !important; border-left: 0 !important; }
      .panel { background: rgba(10,14,19,.97) !important; border: 1px solid #2b3542 !important;
        box-shadow: 0 8px 24px rgba(0,0,0,.5) !important; backdrop-filter: none; }
      .panel-top { border-bottom: 2px solid #1d4ed8 !important; }
      .panel-bottom { border-top: 1px solid #2b3542 !important; }

      .btn { border-radius: 0; height: 26px; padding: 0 9px; font-size: 12px;
        background: #151c26; border-color: #37455a; }
      .btn:hover { background: #1e2836; border-color: #4c6080; }
      .btn.small { height: 24px; border-radius: 0; }
      .btn.icon { width: 26px; border-radius: 0; }
      .btn.primary { background: #1d4ed8; border-color: #3b74ff; color: #fff; }
      .btn.primary:hover { background: #2b5cef; }
      .btn.active { background: #1d4ed8; border-color: #4c8dff; color: #fff; }
      .btn.danger { color: #ff6f61; border-color: #6b3b36; background: #1a1113; }
      .input, .select, .dir-label { border-radius: 0; height: 26px; background: #0a0e13; border-color: #37455a; }
      .seg { border-radius: 0; height: 26px; background: #0a0e13; }
      .seg-btn { border-radius: 0; padding: 0 9px; }
      .seg-btn.active { background: #1d4ed8; }
      .left-item { border-radius: 0; border-width: 1px; }
      .left-item.selected { border-width: 2px; border-color: #3b74ff; }
      .left-head { height: 22px; font-size: 11px; border-bottom-color: #2b3542; }
      .chip { border-radius: 0; background: #131a23; border-color: #2b3542; }

      .panel { transition: transform .18s ease-out, opacity .16s ease-out !important; }
      .app.panels-hidden .panel-top { transform: translateY(-100%); }
      .app.panels-hidden .panel-bottom { transform: translateY(100%); }
      .app.panels-hidden .panel-left { transform: translateX(-100%); }
    `
  }
];

async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page' && /index\.html/.test(t.url));
  if (!page) throw new Error('未找到页面');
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
    const r = await send('Runtime.evaluate', { expression: `(async () => { const A = window.__app; const state = A.state; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); ${body} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text));
    return r.result.value;
  };
  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}
  try { await send('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch (e) {}
  await send('Page.bringToFront').catch(() => {});

  const metrics = await send('Page.getLayoutMetrics');
  const w = Math.round(metrics.cssLayoutViewport.clientWidth);
  const h = Math.round(metrics.cssLayoutViewport.clientHeight);

  const prep = await evaluate(`
    const res = await A.api.setConfig({ root: ${JSON.stringify(ROOT)}, recursive: true, theme: 'dark', previewBg: '',
      ui: { autohide: 0, effect: 'slide', duration: 240, scope: 'currentDir' }, thumbSize: 120 });
    state.cfg = res.config;
    state.cfg.root = ${JSON.stringify(ROOT)};
    A.applyTheme('dark'); A.applyPreviewBg(); A.applyUiConfig();
    const rec = document.getElementById('modeRecursive'); if (rec) rec.click();
    await A.startScan();
    for (let i = 0; i < 200 && state.scanning; i++) await sleep(150);
    await sleep(900);
    const pick = state.all.find((i) => /big_01/.test(i.name)) || state.all[0];
    if (pick) { A.selectByPath(pick.path, false); await sleep(1200); }
    A.showPanels();
    await sleep(500);
    return { total: state.all.length, viewport: [innerWidth, innerHeight] };
  `);
  console.log('prepared', JSON.stringify(prep));

  for (const v of VARIANTS) {
    await evaluate(`
      let el = document.getElementById('mockup-style');
      if (!el) { el = document.createElement('style'); el.id = 'mockup-style'; document.head.appendChild(el); }
      el.textContent = ${JSON.stringify(v.css)};
      document.documentElement.style.setProperty('--left-w', '${v.leftW}px');
      state.cfg.thumbSize = ${v.thumb};
      document.getElementById('thumbRange').value = String(${v.thumb});
      A.measurePanels(); A.layoutList();
      A.showPanels(); await sleep(450);
      return { itemW: Math.round(document.getElementById('leftList').clientWidth), rows: document.querySelectorAll('.left-item').length };
    `).then((r) => console.log(v.id, JSON.stringify(r)));
    const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: false });
    const file = path.join(__dirname, `mockup-${v.id}.png`);
    fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
    console.log('saved', path.basename(file), v.name);
  }

  await evaluate(`
    const el = document.getElementById('mockup-style'); if (el) el.remove();
    document.documentElement.style.setProperty('--left-w', '118px');
    state.cfg.thumbSize = 104; A.measurePanels(); A.layoutList();
    return true;
  `);
  ws.close();
}

main().catch((e) => { console.error('失败:', e.message); process.exit(1); });
