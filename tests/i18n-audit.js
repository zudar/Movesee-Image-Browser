'use strict';
/* 英文模式下扫描界面里残留的中文（DOM 文本 / title / placeholder / option） */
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

  const AUDIT = `
    const HAN = /[\\u4e00-\\u9fa5]/;
    const hits = [];
    const push = (where, text, el) => {
      if (!text || !HAN.test(text)) return;
      hits.push({ where, text: text.replace(/\\s+/g, ' ').trim().slice(0, 120), id: el && el.id || '', cls: el && el.className || '' });
    };
    document.querySelectorAll('*').forEach((el) => {
      if (el.children.length) return;                    // 只看叶子节点，避免重复
      // 包含隐藏元素，便于发现文案源
      push('text', el.textContent, el);
      if (el.title) push('title', el.title, el);
      if (el.placeholder) push('ph', el.placeholder, el);
    });
    document.querySelectorAll('option').forEach((o) => push('option', o.textContent, o));
    return hits;
  `;

  const root = process.env.TEST_ROOT || require('path').join(process.env.TEMP || '.', 'limg-test');

  // 英文 + 扫描 + 选中一张
  await ev(`
    const res = await A.api.setConfig({ root: ${JSON.stringify(root)}, recursive: true, language: 'en' });
    state.cfg = res.config; A.applyLanguage();
    await A.startScan();
    for (let i = 0; i < 300 && state.scanning; i++) await sleep(100);
    await sleep(900);
    if (!state.preview.item && state.all.length) { A.selectByPath(state.all[0].path, false); await sleep(900); }
    A.showPanels(); await sleep(300);
    return 1;
  `);
  console.log('--- 主界面 ---');
  console.log(JSON.stringify(await ev(AUDIT), null, 1));

  await ev(`document.getElementById('btnSettings').click(); await sleep(800); return 1;`);
  console.log('--- 设置页 ---');
  console.log(JSON.stringify(await ev(AUDIT), null, 1));

  // 元信息面板 / 错误 / 空态文案走一遍翻译函数
  console.log('--- 关键 key ---');
  console.log(JSON.stringify(await ev(`
    const keys = Object.keys(window.I18N.STRINGS.en);
    const miss = keys.filter((k) => !window.I18N.STRINGS.en[k]);
    const zhLeak = keys.filter((k) => /[\\u4e00-\\u9fa5]/.test(String(window.I18N.STRINGS.en[k])));
    return { keys: keys.length, miss, zhLeak, lang: window.I18N.getLang() };
  `)));

  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

