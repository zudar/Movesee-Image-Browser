'use strict';
/* 基于 V1 深蓝磨砂玻璃的 5 个精修方向：按钮更明显 + 文字对比更强 */
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.CDP_PORT || 9333);
const ROOT = process.env.TEST_ROOT || path.join(process.env.TEMP || '.', 'limg-test');

const BASE = `
  .left-list { scrollbar-width: auto; }
  ::-webkit-scrollbar { width: 4px; height: 4px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: rgba(255,255,255,.22); border-radius: 999px; border: 0; }
  ::-webkit-scrollbar-thumb:hover { background: rgba(255,255,255,.42); }
  .panel-left { border-radius: 16px 16px 16px 16px; }
  .panel { backdrop-filter: blur(26px) saturate(1.3); }
`;

const VARIANTS = [
  {
    id: 'a1',
    name: 'A1 反白按钮（暗面板上的浅色按钮）',
    css: BASE + `
      .panel { background: rgba(13,24,46,.78) !important; border: 1px solid rgba(120,160,255,.26) !important;
        border-radius: 16px !important;
        box-shadow: 0 22px 50px rgba(0,0,0,.52), inset 0 1px 0 rgba(255,255,255,.08) !important;
        --text: #ffffff; --text-dim: #dbe6f8; --text-faint: #a9bcd8; --border: rgba(255,255,255,.22);
        --bg-elev: rgba(255,255,255,.10); --bg-hover: rgba(255,255,255,.20); }
      .panel-top { padding: 10px 12px !important; gap: 10px !important; }
      .panel-bottom { padding: 10px 12px !important; }
      body { color: #fff; }

      .btn { background: rgba(255,255,255,.92); border: 1px solid rgba(255,255,255,.95); color: #16223a;
        border-radius: 10px; font-weight: 600; box-shadow: 0 2px 6px rgba(0,0,0,.35); }
      .btn:hover { background: #fff; border-color: #fff; box-shadow: 0 4px 12px rgba(0,0,0,.4); }
      .btn.primary { background: linear-gradient(180deg,#69a2ff,#2f6fe4); border-color: #9cc0ff; color: #fff;
        box-shadow: 0 8px 22px rgba(59,130,246,.55); }
      .btn.primary:hover { filter: brightness(1.06); }
      .btn.active { background: #2f6fe4; border-color: #9cc0ff; color: #fff; box-shadow: 0 0 0 2px rgba(110,160,255,.35); }
      .btn.danger { background: rgba(255,255,255,.92); color: #c33a2c; border-color: #ffb4ab; }
      .btn.danger:hover { background: #fff; color: #a92c20; }
      .btn.icon { color: #16223a; }
      .input, .select, .dir-label { background: rgba(255,255,255,.12); border-color: rgba(255,255,255,.28); color: #fff;
        border-radius: 10px; }
      .input::placeholder { color: #a9bcd8; }
      .seg { background: rgba(255,255,255,.10); border-color: rgba(255,255,255,.24); border-radius: 10px; }
      .seg-btn { color: #dbe6f8; font-weight: 500; }
      .seg-btn.active { background: #3b82f6; color: #fff; }
      .left-head { color: #c7d6ec; border-bottom-color: rgba(255,255,255,.16); }
      .mini-label, .mini-value, .progress-text { color: #b9c9e2; }
      .file-name { color: #fff; }
      .chip { background: rgba(255,255,255,.12); border-color: rgba(255,255,255,.22); color: #e6efff; border-radius: 999px; }
      .left-item { border-radius: 12px; border-width: 1px; border-color: rgba(255,255,255,.10); }
      .left-item.selected { border-width: 2px; box-shadow: 0 0 0 4px rgba(91,155,255,.28); }
      .panel { transition: transform .34s cubic-bezier(.22,1,.36,1), opacity .3s ease !important; }
      .app.panels-hidden .panel-top { transform: translateY(-36%) scale(.98); }
      .app.panels-hidden .panel-bottom { transform: translateY(36%) scale(.98); }
      .app.panels-hidden .panel-left { transform: translateX(-24%) scale(.98); }
    `
  },
  {
    id: 'a2',
    name: 'A2 深蓝立体按钮 + 亮描边',
    css: BASE + `
      .panel { background: rgba(12,22,42,.80) !important; border: 1px solid rgba(122,164,255,.32) !important;
        border-radius: 16px !important;
        box-shadow: 0 22px 50px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.10) !important;
        --text: #f6f9ff; --text-dim: #cfdcf0; --text-faint: #9db1cf; --border: rgba(122,164,255,.34);
        --bg-elev: rgba(46,86,168,.42); --bg-hover: rgba(66,110,206,.58); }
      .panel-top { padding: 10px 12px !important; gap: 10px !important; }
      .panel-bottom { padding: 10px 12px !important; }

      .btn { background: linear-gradient(180deg, rgba(64,104,186,.55), rgba(32,58,116,.6));
        border: 1px solid rgba(140,178,255,.55); color: #f2f7ff; border-radius: 10px; font-weight: 600;
        text-shadow: 0 1px 2px rgba(0,0,0,.45); box-shadow: inset 0 1px 0 rgba(255,255,255,.22), 0 4px 14px rgba(0,0,0,.30); }
      .btn:hover { background: linear-gradient(180deg, rgba(84,130,222,.7), rgba(44,78,150,.72));
        border-color: #a9c6ff; }
      .btn.primary { background: linear-gradient(180deg,#7fb2ff,#2f6fe4); border-color: #b9d3ff; color: #fff;
        box-shadow: inset 0 1px 0 rgba(255,255,255,.5), 0 0 0 1px rgba(140,178,255,.55), 0 10px 26px rgba(59,130,246,.55); }
      .btn.active { background: linear-gradient(180deg,#4d8bff,#2a5fd0); border-color: #b9d3ff; color: #fff; }
      .btn.danger { background: linear-gradient(180deg, rgba(120,44,40,.6), rgba(80,26,24,.65));
        border-color: rgba(255,140,128,.6); color: #ffd6d1; }
      .input, .select, .dir-label { background: rgba(18,32,58,.72); border-color: rgba(122,164,255,.34); color: #f2f7ff;
        border-radius: 10px; }
      .input::placeholder { color: #93a8c6; }
      .seg { background: rgba(18,32,58,.72); border-color: rgba(122,164,255,.34); border-radius: 10px; }
      .seg-btn { color: #cfdcf0; }
      .seg-btn.active { background: linear-gradient(180deg,#4d8bff,#2a5fd0); color: #fff; }
      .left-head { color: #cfdcf0; border-bottom-color: rgba(122,164,255,.24); }
      .mini-label, .mini-value, .progress-text { color: #a8bcd9; }
      .file-name { color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
      .chip { background: rgba(40,70,130,.55); border-color: rgba(122,164,255,.34); color: #e8f0ff; border-radius: 999px; }
      .left-item { border-radius: 12px; border-width: 1px; border-color: rgba(122,164,255,.16); }
      .left-item.selected { border-width: 2px; box-shadow: 0 0 0 4px rgba(91,155,255,.30); }
      .panel { transition: transform .34s cubic-bezier(.22,1,.36,1), opacity .3s ease !important; }
      .app.panels-hidden .panel-top { transform: translateY(-36%) scale(.98); }
      .app.panels-hidden .panel-bottom { transform: translateY(36%) scale(.98); }
      .app.panels-hidden .panel-left { transform: translateX(-24%) scale(.98); }
    `
  },
  {
    id: 'a3',
    name: 'A3 大按钮 + 白字 + 加大字号',
    css: BASE + `
      .panel { background: rgba(14,26,48,.84) !important; border: 1px solid rgba(132,172,255,.30) !important;
        border-radius: 16px !important;
        box-shadow: 0 24px 54px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.10) !important;
        --text: #ffffff; --text-dim: #e3ecfb; --text-faint: #b6c7e0; --border: rgba(255,255,255,.20);
        --bg-elev: rgba(255,255,255,.12); --bg-hover: rgba(255,255,255,.22); }
      .panel-top { padding: 12px 14px !important; gap: 12px !important; }
      .panel-bottom { padding: 12px 14px !important; gap: 8px !important; }

      .btn { height: 34px; padding: 0 15px; font-size: 13px; font-weight: 600; border-radius: 12px;
        background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.34); color: #fff;
        box-shadow: inset 0 1px 0 rgba(255,255,255,.22), 0 6px 16px rgba(0,0,0,.32); }
      .btn:hover { background: rgba(255,255,255,.24); border-color: #fff; }
      .btn.small { height: 30px; font-size: 12.5px; border-radius: 10px; padding: 0 12px; }
      .btn.icon { width: 34px; height: 34px; font-size: 16px; border-radius: 12px; }
      .btn.primary { background: linear-gradient(180deg,#86b7ff,#3b7cf0); border-color: #cfe0ff; color: #fff;
        box-shadow: 0 0 0 1px rgba(150,190,255,.5), 0 12px 30px rgba(59,124,240,.6); }
      .btn.active { background: rgba(90,150,255,.42); border-color: #b9d3ff; color: #fff; }
      .btn.danger { color: #ffd9d4; border-color: rgba(255,150,140,.6); background: rgba(120,44,40,.45); }
      .input, .select, .dir-label { height: 34px; font-size: 13px; border-radius: 12px;
        background: rgba(255,255,255,.11); border-color: rgba(255,255,255,.26); color: #fff; }
      .input::placeholder { color: #b6c7e0; }
      .seg { height: 34px; border-radius: 12px; background: rgba(255,255,255,.10); border-color: rgba(255,255,255,.24); }
      .seg-btn { font-size: 13px; color: #e3ecfb; }
      .seg-btn.active { background: #3b82f6; color: #fff; }
      .left-head { height: 30px; font-size: 12px; color: #dfe9f9; border-bottom-color: rgba(255,255,255,.18); }
      .mini-label, .mini-value, .progress-text { font-size: 12px; color: #b9cae4; }
      .file-name { font-size: 14px; color: #fff; }
      .chip { font-size: 12px; padding: 2px 9px; background: rgba(255,255,255,.13);
        border-color: rgba(255,255,255,.24); color: #eef4ff; border-radius: 999px; }
      .left-item { border-radius: 12px; border-width: 1px; border-color: rgba(255,255,255,.12); }
      .left-item.selected { border-width: 3px; box-shadow: 0 0 0 4px rgba(91,155,255,.30); }
      .panel { transition: transform .34s cubic-bezier(.22,1,.36,1), opacity .3s ease !important; }
      .app.panels-hidden .panel-top { transform: translateY(-36%) scale(.98); }
      .app.panels-hidden .panel-bottom { transform: translateY(36%) scale(.98); }
      .app.panels-hidden .panel-left { transform: translateX(-24%) scale(.98); }
    `
  },
  {
    id: 'a4',
    name: 'A4 更暗面板（几乎实心）+ 亮字高对比',
    css: BASE + `
      .panel { background: rgba(9,15,28,.93) !important; border: 1px solid rgba(120,160,255,.22) !important;
        border-radius: 16px !important;
        box-shadow: 0 22px 50px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.06) !important;
        --text: #ffffff; --text-dim: #e8eefb; --text-faint: #b0c1da; --border: rgba(255,255,255,.18);
        --bg-elev: rgba(255,255,255,.09); --bg-hover: rgba(255,255,255,.18); }
      .panel { backdrop-filter: blur(18px) saturate(1.15) !important; }
      .panel-top { padding: 10px 12px !important; gap: 10px !important; }
      .panel-bottom { padding: 10px 12px !important; }

      .btn { background: rgba(255,255,255,.10); border: 1px solid rgba(140,175,235,.45); color: #ffffff;
        border-radius: 10px; font-weight: 600; }
      .btn:hover { background: rgba(255,255,255,.18); border-color: #8fbaff; }
      .btn.primary { background: #2f6fe4; border-color: #7fb2ff; color: #fff; box-shadow: 0 8px 20px rgba(47,111,228,.45); }
      .btn.active { background: rgba(47,111,228,.55); border-color: #7fb2ff; color: #fff; }
      .btn.danger { border-color: rgba(255,120,108,.55); color: #ff9d92; background: rgba(255,90,80,.10); }
      .input, .select, .dir-label { background: rgba(255,255,255,.08); border-color: rgba(140,175,235,.35);
        color: #fff; border-radius: 10px; }
      .input::placeholder { color: #93a6c4; }
      .seg { background: rgba(255,255,255,.07); border-color: rgba(140,175,235,.32); border-radius: 10px; }
      .seg-btn { color: #dfe8f8; }
      .seg-btn.active { background: #2f6fe4; color: #fff; }
      .left-head { color: #dbe6f6; border-bottom-color: rgba(255,255,255,.14); }
      .mini-label, .mini-value, .progress-text { color: #a9bcd8; }
      .file-name { color: #fff; }
      .chip { background: rgba(255,255,255,.09); border-color: rgba(140,175,235,.30); color: #eaf1ff; border-radius: 999px; }
      .left-item { border-radius: 12px; border-width: 1px; border-color: rgba(255,255,255,.10); }
      .left-item.selected { border-width: 2px; box-shadow: 0 0 0 4px rgba(91,155,255,.26); }
      .panel { transition: transform .34s cubic-bezier(.22,1,.36,1), opacity .3s ease !important; }
      .app.panels-hidden .panel-top { transform: translateY(-36%) scale(.98); }
      .app.panels-hidden .panel-bottom { transform: translateY(36%) scale(.98); }
      .app.panels-hidden .panel-left { transform: translateX(-24%) scale(.98); }
    `
  },
  {
    id: 'a5',
    name: 'A5 三级按钮层级（主蓝 / 次描边 / 次文字）',
    css: BASE + `
      .panel { background: rgba(12,24,45,.82) !important; border: 1px solid rgba(126,166,255,.28) !important;
        border-radius: 16px !important;
        box-shadow: 0 24px 54px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.09) !important;
        --text: #ffffff; --text-dim: #dde8fa; --text-faint: #a8bcd8; --border: rgba(255,255,255,.16);
        --bg-elev: rgba(255,255,255,.10); --bg-hover: rgba(255,255,255,.19); }
      .panel-top { padding: 10px 12px !important; gap: 10px !important; }
      .panel-bottom { padding: 10px 12px !important; }

      /* 一级：实心蓝（扫描 / 全屏轮播） */
      .btn.primary { background: linear-gradient(180deg,#79aeff,#2b66dd); border-color: #a8c9ff; color: #fff;
        border-radius: 10px; font-weight: 700; letter-spacing: .5px;
        box-shadow: 0 0 0 1px rgba(150,185,255,.5), 0 10px 24px rgba(43,102,221,.55); }
      /* 二级：描边（其他功能按钮） */
      .btn { background: transparent; border: 1.5px solid rgba(150,185,255,.45); color: #ffffff; font-weight: 600;
        border-radius: 10px; }
      .btn:hover { background: rgba(120,165,255,.16); border-color: #8fbaff; }
      .btn.active { background: rgba(47,111,228,.45); border-color: #a8c9ff; color: #fff; }
      /* 三级：文字按钮（仅图标类） */
      .btn.icon { border-color: transparent; background: transparent; color: #dbe6f8; }
      .btn.icon:hover { background: rgba(255,255,255,.12); border-color: transparent; color: #fff; }
      .btn.danger { border-color: rgba(255,128,116,.55); color: #ff9e93; background: transparent; }
      .btn.danger:hover { background: rgba(255,90,80,.14); }
      .input, .select, .dir-label { background: rgba(255,255,255,.09); border-color: rgba(150,185,255,.35);
        color: #fff; border-radius: 10px; }
      .input::placeholder { color: #9fb2cf; }
      .seg { background: rgba(255,255,255,.08); border-color: rgba(150,185,255,.32); border-radius: 10px; }
      .seg-btn { color: #dde8fa; }
      .seg-btn.active { background: #2b66dd; color: #fff; }
      .left-head { color: #c9d9f0; border-bottom-color: rgba(255,255,255,.14); }
      .mini-label, .mini-value, .progress-text { color: #adbede; }
      .file-name { color: #fff; }
      .chip { background: rgba(255,255,255,.10); border-color: rgba(150,185,255,.28); color: #eef4ff; border-radius: 999px; }
      .left-item { border-radius: 12px; border-width: 1px; border-color: rgba(255,255,255,.10); }
      .left-item.selected { border-width: 2px; box-shadow: 0 0 0 4px rgba(91,155,255,.28); }
      .panel { transition: transform .34s cubic-bezier(.22,1,.36,1), opacity .3s ease !important; }
      .app.panels-hidden .panel-top { transform: translateY(-36%) scale(.98); }
      .app.panels-hidden .panel-bottom { transform: translateY(36%) scale(.98); }
      .app.panels-hidden .panel-left { transform: translateX(-24%) scale(.98); }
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
      ui: { autohide: 0, effect: 'slide', duration: 240, scope: 'currentDir' }, thumbSize: 128 });
    state.cfg = res.config;
    state.cfg.root = ${JSON.stringify(ROOT)};
    A.applyTheme('dark'); A.applyPreviewBg(); A.applyUiConfig();
    const rec = document.getElementById('modeRecursive'); if (rec) rec.click();
    await A.startScan();
    for (let i = 0; i < 200 && state.scanning; i++) await sleep(150);
    await sleep(900);
    const pick = state.all.find((i) => /big_01/.test(i.name)) || state.all[0];
    if (pick) { A.selectByPath(pick.path, false); await sleep(1200); }
    document.documentElement.style.setProperty('--left-w', '132px');
    document.getElementById('thumbRange').value = '128';
    A.measurePanels(); A.layoutList(); A.showPanels(); await sleep(450);
    return { total: state.all.length, viewport: [innerWidth, innerHeight] };
  `);
  console.log('prepared', JSON.stringify(prep));

  for (const v of VARIANTS) {
    await evaluate(`
      let el = document.getElementById('mockup-style');
      if (!el) { el = document.createElement('style'); el.id = 'mockup-style'; document.head.appendChild(el); }
      el.textContent = ${JSON.stringify(v.css)};
      A.showPanels(); await sleep(420);
      return { contrast: getComputedStyle(document.getElementById('search')).color, btnBg: getComputedStyle(document.getElementById('btnScan')).backgroundColor };
    `).then((r) => console.log(v.id, JSON.stringify(r)));
    const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: false });
    const file = path.join(__dirname, `v1-${v.id}.png`);
    fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
    console.log('saved', path.basename(file), v.name);
  }

  await evaluate(`
    const el = document.getElementById('mockup-style'); if (el) el.remove();
    document.documentElement.style.setProperty('--left-w', '118px');
    state.cfg.thumbSize = 104; A.measurePanels(); A.layoutList(); return true;
  `);
  ws.close();
}

main().catch((e) => { console.error('失败:', e.message); process.exit(1); });
