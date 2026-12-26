'use strict';
/* 验证：扫描索引缓存（无变动秒开 / 有变动重扫）+ 窗口全屏按钮 */
const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.CDP_PORT || 9333);

(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((p) => /index/.test(p.url));
  if (!t) throw new Error('no page');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let seq = 0; const pend = new Map(); const errs = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
    if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  };
  const send = (mm, p) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method: mm, params: p })); });
  const ev = async (b) => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{const A=window.__app,state=A.state,T=window.I18N.t,sleep=(ms)=>new Promise(r=>setTimeout(r,ms));${b}})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails.text));
    return r.result.value;
  };
  await send('Runtime.enable');
  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}
  await send('Page.bringToFront').catch(() => {});

  const root = process.env.TEST_ROOT || path.join(process.env.TEMP || '.', 'limg-test');

  // 0) 清索引，保证第一次是真扫
  await fs.promises.rm(path.join(process.env.APPDATA, 'local-image-browser', 'scan-index'), { recursive: true, force: true });

  const prep = await ev(`
    const res = await A.api.setConfig({ root: ${JSON.stringify(root)}, recursive: true, language: 'zh' });
    state.cfg = res.config; A.applyLanguage();
    return { ok: true };
  `);

  const scanOnce = async (label) => {
    const out = await ev(`
      const t0 = performance.now();
      await A.startScan();
      for (let i = 0; i < 300 && state.scanning; i++) await sleep(100);
      await sleep(400);
      return { ms: Math.round(performance.now() - t0), total: state.all.length,
               cacheInfo: state.scanCacheInfo, toast: document.getElementById('stageToast').textContent };
    `);
    console.log(label, JSON.stringify(out));
    return out;
  };

  // 1) 首次真扫
  const a = await scanOnce('首次（真扫）');
  // 2) 再点一次 → 应命中缓存
  const b = await scanOnce('第二次（缓存）');
  // 3) 模式按钮点击：仅同级 → 需要单独索引（真扫一次），再点含子目录 → 两份索引都命中
  const c = await ev(`
    document.querySelector('.seg-btn[data-mode="same"]').click();
    for (let i = 0; i < 300 && state.scanning; i++) await sleep(100);
    await sleep(500);
    const sameTotal = state.all.length, sameCache = state.scanCacheInfo;
    const t0 = performance.now();
    document.querySelector('.seg-btn[data-mode="recursive"]').click();
    for (let i = 0; i < 300 && state.scanning; i++) await sleep(80);
    await sleep(400);
    return { sameTotal, sameCache, backMs: Math.round(performance.now() - t0), backTotal: state.all.length, backCache: state.scanCacheInfo, toast: document.getElementById('stageToast').textContent };
  `);
  console.log('切模式', JSON.stringify(c));

  // 4) 新增一张图片 → 目录 mtime 变化 → 应重扫
  const src = path.join(root, 'big_01.jpg');
  const copy = path.join(root, 'big_01_copy.jpg');
  fs.copyFileSync(src, copy);
  const d = await scanOnce('新增文件后');
  fs.unlinkSync(copy);
  const e2 = await scanOnce('删除文件后');
  // 5) 再扫一次 → 回到缓存
  const f = await scanOnce('恢复后再次');

  // 6) 全屏按钮
  const fsBtn = await ev(`
    const btn = document.getElementById('btnFull');
    const before = await A.api.windowState();
    btn.click(); await sleep(1200);
    const on = await A.api.windowState();
    const labelOn = btn.textContent;
    btn.click(); await sleep(1200);
    const off = await A.api.windowState();
    return { before: before.fullscreen, afterClick: on.fullscreen, labelOn, afterSecondClick: off.fullscreen, labelOff: btn.textContent };
  `);
  console.log('全屏按钮', JSON.stringify(fsBtn));

  console.log('errors', errs.length ? JSON.stringify(errs) : 'none');
  console.log('SUMMARY', JSON.stringify({ first: a.total, cached: b.total && b.cacheInfo ? 'hit' : 'miss', addFile: d.total, delFile: e2.total, again: f.cacheInfo ? 'hit' : 'miss' }));
  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
