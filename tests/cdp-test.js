'use strict';
/* 主流程自测（沉浸式界面）：扫描 / 左栏单列缩略图 / 原尺寸-限屏 / 面板自动收起 / 目录范围 / 搜索 / 损坏图 / 排序 / 轮播 / 缓存 */
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.CDP_PORT || 9333);
const ROOT = process.env.TEST_ROOT || path.join(process.env.TEMP || '.', 'limg-test');
const OUT_DIR = __dirname;

const ALIAS = `
  const A = window.__app;
  if (!A) throw new Error('app.js 未初始化（window.__app 缺失）');
  const state = A.state;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
`;

async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page' && /index\.html/.test(t.url));
  if (!page) throw new Error('未找到页面: ' + JSON.stringify(targets.map((t) => t.url)));

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
    }
  };
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (body) => {
    const expression = `(async () => {${ALIAS}${body}})()`;
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) {
      const d = (r.exceptionDetails.exception && (r.exceptionDetails.exception.description || r.exceptionDetails.exception.value)) || r.exceptionDetails.text;
      throw new Error('页面异常: ' + d);
    }
    return r.result.value;
  };
  const shot = async (name) => {
    const s = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(s.data, 'base64'));
  };

  await send('Runtime.enable');
  await send('Page.enable');
  try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}
  try { await send('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch (e) {}

  const boot = await evaluate(`
    await A.api.setConfig({ root: ${JSON.stringify(ROOT)}, recursive: true,
      ui: { autohide: 2000, effect: 'slide', duration: 240, scope: 'currentDir' },
      thumbSize: 104 });
    state.cfg.root = ${JSON.stringify(ROOT)};
    await A.startScan();
    for (let i = 0; i < 200 && state.scanning; i++) await sleep(150);
    await sleep(800);
    const list = document.getElementById('leftList');
    return {
      total: state.all.length,
      view: state.view.length,
      display: state.display.length,
      scopeLabel: document.getElementById('leftScopeLabel').textContent,
      items: document.querySelectorAll('.left-item').length,
      thumbsLoaded: Array.from(document.querySelectorAll('.left-item img')).filter((i) => i.complete && i.naturalWidth > 0).length,
      panelHidden: document.getElementById('app').classList.contains('panels-hidden'),
      topH: getComputedStyle(document.documentElement).getPropertyValue('--top-h').trim(),
      listH: list.clientHeight * 1
    };
  `);
  console.log('== 扫描与左栏 ==');
  console.log(JSON.stringify(boot, null, 2));

  // 原尺寸打开（小图 600x400 不应放大，大图应缩到窗口内）
  const sizing = await evaluate(`
    const s = state.all.find((i) => /small_1/.test(i.name));
    A.selectByPath(s.path, false);
    await sleep(1200);
    const small = { scale: +state.preview.scale.toFixed(3), natW: state.preview.natW, mode: state.preview.mode, zoom: document.getElementById('zoomLabel').textContent };
    const b = state.all.find((i) => /big_01/.test(i.name));
    A.selectByPath(b.path, false);
    await sleep(1200);
    const big = { scale: +state.preview.scale.toFixed(3), natW: state.preview.natW, natH: state.preview.natH, stageW: document.getElementById('stage').clientWidth, mode: state.preview.mode };
    return { small, big, fitsInWindow: big.natW * big.scale <= big.stageW + 1 };
  `);
  console.log('== 尺寸策略 ==');
  console.log(JSON.stringify(sizing, null, 2));

  // 面板：自动收起 + 活动唤醒
  const panels = await evaluate(`
    A.showPanels();
    await sleep(200);
    const shown = !document.getElementById('app').classList.contains('panels-hidden');
    const opacityWhenShown = getComputedStyle(document.getElementById('panelTop')).opacity;
    await sleep(2600);
    const hiddenAfterIdle = document.getElementById('app').classList.contains('panels-hidden');
    const opacityWhenHidden = getComputedStyle(document.getElementById('panelTop')).opacity;
    A.poke({ type: 'mousemove', target: document.body });
    await sleep(320);
    const reopened = !document.getElementById('app').classList.contains('panels-hidden');
    return { shown, opacityWhenShown, hiddenAfterIdle, opacityWhenHidden, reopened, effect: document.documentElement.getAttribute('data-effect'), dur: getComputedStyle(document.documentElement).getPropertyValue('--panel-dur').trim() };
  `);
  console.log('== 面板自动收起 ==');
  console.log(JSON.stringify(panels, null, 2));

  // 左栏范围：currentDir 下只显示同一目录的图片
  const scope = await evaluate(`
    A.showPanels();
    const root0 = state.all.find((i) => /big_01/.test(i.name));
    A.selectByPath(root0.path, false);
    await sleep(900);
    const curDir = { display: state.display.length, label: document.getElementById('leftScopeLabel').textContent, dir: root0.dir };
    const nested = state.all.find((i) => /deep\.jpg/.test(i.name));
    A.selectByPath(nested.path, false);
    await sleep(900);
    const nestedDir = { display: state.display.length, dir: nested.dir };
    const res = await A.api.setConfig({ ui: { autohide: 2000, effect: 'slide', duration: 240, scope: 'subtree' } });
    state.cfg = res.config;
    A.rebuildDisplay();
    await sleep(300);
    const subtree = { display: state.display.length, label: document.getElementById('leftScopeLabel').textContent };
    const back = await A.api.setConfig({ ui: { autohide: 2000, effect: 'slide', duration: 240, scope: 'currentDir' } });
    state.cfg = back.config;
    A.selectByPath(root0.path, false);
    await sleep(600);
    return { curDir, nestedDir, subtree };
  `);
  console.log('== 左栏范围 ==');
  console.log(JSON.stringify(scope, null, 2));

  await evaluate(`A.showPanels(); await sleep(320); return true;`);
  await shot('shot-panels-open.png');

  // 隐藏态截图
  await evaluate(`A.hidePanels(); await sleep(400); return true;`);
  await shot('shot-immersive.png');
  await evaluate(`A.showPanels(); await sleep(200); return true;`);

  // 搜索 + 损坏图 + 排序
  const misc = await evaluate(`
    const el = document.getElementById('search');
    el.value = 'big_';
    el.dispatchEvent(new Event('input'));
    await sleep(500);
    const filter = { view: state.view.length, display: state.display.length, all: state.all.length };
    el.value = '';
    el.dispatchEvent(new Event('input'));
    await sleep(500);

    const broken = state.all.find((i) => /broken/.test(i.name));
    A.selectByPath(broken.path, false);
    await sleep(1100);
    const err = { shown: !document.getElementById('stageError').classList.contains('hidden'), desc: document.getElementById('errDesc').textContent };

    A.showPanels();
    const regular = state.all.find((i) => /big_01/.test(i.name));
    A.selectByPath(regular.path, true);
    await sleep(900);
    const meta = document.getElementById('metaChips').innerText.replace(/\\s*\\n\\s*/g, ' | ');
    A.setSort('size');
    await sleep(300);
    const sortFirst = state.view[0] ? state.view[0].name : null;
    A.setSort('name');
    await sleep(300);
    return { filter, err, meta, sortFirst, selected: state.selectedPath.split(/[\\\\/]/).pop() };
  `);
  console.log('== 搜索 / 容错 / 信息 ==');
  console.log(JSON.stringify(misc, null, 2));

  await shot('shot-meta.png');

  // 轮播
  const carousel = await evaluate(`
    A.openCarousel(false);
    await sleep(1600);
    const r = {
      open: state.car.open,
      playing: state.car.playing,
      index: document.getElementById('carIndex').textContent,
      imgLoaded: document.getElementById('carImg').naturalWidth > 0,
      progress: document.getElementById('carProgress').style.width
    };
    A.toggleCarPlay(false);
    A.stepCarousel(1);
    await sleep(900);
    r.afterStep = document.getElementById('carIndex').textContent;
    return r;
  `);
  console.log('== 轮播 ==');
  console.log(JSON.stringify(carousel, null, 2));
  await shot('shot-carousel.png');
  await evaluate(`A.closeCarousel(); await sleep(400); return true;`);

  // 缓存复用
  const cache = await evaluate(`
    const before = await A.api.cacheStats();
    state.thumbMap.clear();
    A.layoutList();
    await sleep(1800);
    const after = await A.api.cacheStats();
    return { before, after, thumbsLoaded: Array.from(document.querySelectorAll('.left-item img')).filter((i) => i.complete && i.naturalWidth > 0).length };
  `);
  console.log('== 缓存 ==');
  console.log(JSON.stringify(cache, null, 2));

  // 设置弹窗
  await evaluate(`document.getElementById('btnSettings').click(); await sleep(700); return true;`);
  await shot('shot-settings.png');
  await evaluate(`document.getElementById('btnCloseSettings').click(); await sleep(200); return true;`);

  ws.close();
  process.exit(0);
}

main().catch((e) => { console.error('测试失败:', e.message); process.exit(1); });
