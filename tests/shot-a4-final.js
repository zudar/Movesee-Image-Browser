'use strict';
/* A4 定稿 + 无扫描按钮 + 多语言：真实界面截图与自检 */
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.CDP_PORT || 9333);

(async () => {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page' && /index\.html/.test(t.url));
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  const logs = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
      return;
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      logs.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      logs.push('EXC ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    }
  };
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (body) => {
    const r = await send('Runtime.evaluate', {
      expression: `(async () => { const A = window.__app; const state = A.state; const T = window.I18N.t; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); ${body} })()`,
      awaitPromise: true, returnByValue: true
    });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text));
    return r.result.value;
  };
  await send('Runtime.enable');
  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}
  await send('Page.bringToFront').catch(() => {});

  const metrics = await send('Page.getLayoutMetrics');
  const w = Math.round(metrics.cssLayoutViewport.clientWidth);
  const h = Math.round(metrics.cssLayoutViewport.clientHeight);
  const shot = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: false });
    fs.writeFileSync(path.join(__dirname, name), Buffer.from(s.data, 'base64'));
    console.log('saved', name);
  };

  const root = process.env.TEST_ROOT || path.join(process.env.TEMP || '.', 'limg-test');

  // 准备：中文 + 递归扫描 + 选中一张大图
  const prep = await evaluate(`
    const res = await A.api.setConfig({ root: ${JSON.stringify(root)}, recursive: true, language: 'zh', theme: 'dark', previewBg: '',
      ui: { autohide: 2000, effect: 'slide', duration: 240, scope: 'currentDir' }, thumbSize: 120 });
    state.cfg = res.config;
    A.applyLanguage(); A.applyTheme('dark'); A.applyPreviewBg(); A.applyUiConfig();
    await A.startScan();
    for (let i = 0; i < 200 && state.scanning; i++) await sleep(150);
    await sleep(900);
    const pick = state.all.find((i) => /big_01/.test(i.name)) || state.all[0];
    if (pick) { A.selectByPath(pick.path, false); await sleep(1000); }
    return {
      total: state.all.length,
      selected: pick ? pick.name : null,
      hasScanBtn: !!document.getElementById('btnScan'),
      scanLabelBefore: (function () {
        const seg = document.getElementById('modeSeg');
        const prev = seg.previousElementSibling;
        return prev ? prev.className + '|' + prev.textContent : 'none';
      })(),
      lang: window.I18N.getLang(),
      docTitle: document.title
    };
  `);
  console.log('prepared', JSON.stringify(prep));

  // 1) 沉浸态：无面板、原尺寸
  await evaluate(`A.hidePanels(); await sleep(500); return document.getElementById('app').className;`).then((v) => console.log('immersive class', v));
  await shot('a4-1-immersive.png');

  // 2) 三浮层展开
  await evaluate(`A.showPanels(); await sleep(450); return document.getElementById('app').className;`);
  await shot('a4-2-panels.png');

  // 3) 设置
  await evaluate(`document.getElementById('btnSettings').click(); await sleep(800); return true;`);
  await shot('a4-3-settings.png');
  await evaluate(`document.getElementById('btnCloseSettings').click(); await sleep(300); return true;`);

  // 4) 英文界面
  const en = await evaluate(`
    const res = await A.api.setConfig({ language: 'en' });
    state.cfg = res.config; A.applyLanguage(); await sleep(300);
    A.showPanels(); await sleep(400);
    return {
      lang: window.I18N.getLang(),
      pick: document.getElementById('btnPick').textContent,
      scanLabel: document.querySelector('.scan-label').textContent,
      seg2: document.getElementById('modeSeg').children[1].textContent,
      leftScope: document.getElementById('leftScopeLabel').textContent,
      fit: document.getElementById('btnFit').textContent
    };
  `);
  console.log('english', JSON.stringify(en));
  await shot('a4-4-english.png');

  // 5) 切回中文 + 仅同级（重扫）验证
  const same = await evaluate(`
    await A.api.setConfig({ language: 'zh' });
    const r = await A.api.getConfig(); state.cfg = r.config; A.applyLanguage();
    const seg = document.querySelector('.seg-btn[data-mode="same"]');
    const before = state.cfg.recursive;
    seg.click();
    for (let i = 0; i < 100 && (state.scanning || state.cfg.recursive === before); i++) await sleep(150);
    await sleep(600);
    A.showPanels(); await sleep(400);
    return { recursive: state.cfg.recursive, total: state.all.length, segActive: document.querySelector('.seg-btn.active').dataset.mode };
  `);
  console.log('same-mode', JSON.stringify(same));
  await shot('a4-5-same-mode.png');

  if (logs.length) console.log('ERRORS', JSON.stringify(logs, null, 1));
  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
