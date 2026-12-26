'use strict';
/* 第八轮：打开图片（右键/拖入/命令行）→ 切目录 + 切「仅当前目录」+ 扫描 + 选中该图 */
const path = require('path');
const fs = require('fs');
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
  await send('Page.reload', { ignoreCache: true });
  await new Promise((r) => setTimeout(r, 3000));

  const tmp = process.env.TEMP || '.';
  const rootDir = path.join(tmp, 'limg-test');
  const subDir = path.join(rootDir, 'sub');
  const subImgs = fs.readdirSync(subDir).filter((f) => /\.(png|jpe?g)$/i.test(f));
  const target = path.join(subDir, subImgs[0]);

  // 1) 先把根目录设成别的地方，模拟"已经在别处浏览"
  console.log('before', JSON.stringify(await ev(`
    const res = await A.api.setConfig({ root: ${JSON.stringify(tmp)}, recursive: true, language: 'en' });
    state.cfg = res.config; A.applyLanguage();
    return { root: state.cfg.root, mode: document.querySelector('.seg-btn.active').dataset.mode };
  `)));

  // 2) 打开子目录里的一张图（等价于右键"用 Movesee 打开" / 拖进来 / 命令行传图）
  const r1 = await ev(`
    await A.handleDroppedPaths([${JSON.stringify(target)}]);
    for (let i = 0; i < 200 && state.scanning; i++) await sleep(60);
    await sleep(900);
    return {
      target: ${JSON.stringify(target)},
      root: state.cfg.root,
      recursive: state.cfg.recursive,
      mode: document.querySelector('.seg-btn.active').dataset.mode,
      dirLabel: document.getElementById('dirLabel').textContent,
      dropPool: state.dropPool,
      total: state.all.length,
      dirs: Array.from(new Set(state.all.map((i) => i.dir))),
      selected: state.selectedPath,
      previewName: state.preview.item && state.preview.item.name,
      previewSrcOk: !!(document.getElementById('pvImg').src || '').length
    };
  `);
  console.log('after-open', JSON.stringify(r1, null, 2));

  // 3) 再打开根目录里的另一张图（跨目录切换）
  const rootImgs = fs.readdirSync(rootDir).filter((f) => /^big_0[0-9]\.jpg$/i.test(f));
  const target2 = path.join(rootDir, rootImgs[0]);
  const r2 = await ev(`
    await A.handleDroppedPaths([${JSON.stringify(target2)}]);
    for (let i = 0; i < 200 && state.scanning; i++) await sleep(60);
    await sleep(900);
    return {
      target: ${JSON.stringify(target2)},
      root: state.cfg.root,
      recursive: state.cfg.recursive,
      total: state.all.length,
      selected: state.selectedPath,
      previewName: state.preview.item && state.preview.item.name
    };
  `);
  console.log('cross-dir', JSON.stringify(r2, null, 2));

  // 4) 连传两张不同目录的图，应以第一张所在目录为准
  const r3 = await ev(`
    await A.handleDroppedPaths([${JSON.stringify(target)}, ${JSON.stringify(target2)}]);
    for (let i = 0; i < 200 && state.scanning; i++) await sleep(60);
    await sleep(900);
    return { root: state.cfg.root, recursive: state.cfg.recursive, selected: state.selectedPath, total: state.all.length };
  `);
  console.log('multi', JSON.stringify(r3, null, 2));

  ws.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
