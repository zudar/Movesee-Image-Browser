'use strict';

/* ==========================================================================
   本地看图浏览器 - 渲染进程（沉浸式看图）
   模块：1 状态与工具 · 2 启动配置 · 3 面板自动滑出收起 · 4 扫描
        5 图片池与左栏列表 · 6 单列缩略图（虚拟滚动） · 7 原图预览
        8 轮播 · 9 设置 · 10 事件绑定
   ========================================================================== */

const $ = (id) => document.getElementById(id);
// 注意：window.api 由 preload 注入且不可配置，不能在此再声明同名 const。

/** i18n 取词 */
const t = (key, params) => window.I18N.t(key, params);

/* ========================================================================== */
/* 1. 状态与工具                                                               */
/* ========================================================================== */

const state = {
  cfg: null,
  cacheDir: '',
  all: [],
  view: [],
  display: [],
  filter: '',
  sortKey: 'name',
  sortAsc: true,
  selectedPath: null,
  scanning: false,
  scanId: null,
  scanStats: { scanned: 0, found: 0, dirs: 0 },
  scanCacheInfo: null,
  fullscreen: false,
  dropPool: false,       // true = 当前图片池来自拖入的文件（不参与目录扫描缓存）
  pendingSelect: '',     // 打开图片后，等扫描结束要选中的那张
  marginPreview: false,  // 设置页里边距是否处于未保存的预览态
  metaCache: new Map(),

  thumbQueue: [],
  thumbPending: new Map(),
  thumbMap: new Map(),
  thumbRunning: 0,
  thumbMax: 4,

  nodes: new Map(),
  itemW: 100,
  itemH: 104,
  rowH: 112,
  rowPad: 6,

  preview: {
    item: null,
    natW: 0,
    natH: 0,
    rotW: 0,
    rotH: 0,
    scale: 1,
    fit: 1,
    panX: 0,
    panY: 0,
    rot: 0,
    mirror: false,
    mode: 'auto',
    dragging: false,
    dragX: 0,
    dragY: 0,
    animPaused: false,
    isAnim: false,
    fallback: false
  },

  ui: {
    hidden: true,
    pointerInPanel: false,
    hideTimer: 0,
    lastPoke: 0
  },

  car: {
    open: false,
    list: [],
    index: 0,
    playing: false,
    order: 'sequential',
    interval: 3,
    fullscreen: false,
    hideTimer: 0,
    timer: 0,
    dwellStart: 0,
    rafId: 0,
    loading: false,
    progressEase: 0
  },

  dims: new Map(),
  dimsPending: new Set(),
  dimsQueue: [],
  dimsRunning: 0,
  sortToken: 0
};

const pad2 = (n) => String(n).padStart(2, '0');

function fmtSize(bytes) {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes < 1024) return bytes + ' B';
  const kb = bytes / 1024;
  if (kb < 1024) return kb.toFixed(kb < 10 ? 1 : 0) + ' KB';
  const mb = kb / 1024;
  if (mb < 1024) return mb.toFixed(mb < 10 ? 1 : 0) + ' MB';
  return (mb / 1024).toFixed(2) + ' GB';
}

function fmtDate(ms) {
  if (!ms) return '—';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function fmtCount(n) { return (n || 0).toLocaleString(window.I18N.getLang() === 'en' ? 'en-US' : 'zh-CN'); }
// 扫描耗时：<1s 用 ms（避免显示成 "0.0s"），否则保留一位秒
function fmtDur(ms) {
  const v = Math.max(0, ms || 0);
  return v < 1000 ? `${Math.max(1, Math.round(v))}ms` : `${(v / 1000).toFixed(1)}s`;
}

let toastTimer = 0;
function toast(msg, isErr) {
  const el = $('stageToast');
  el.textContent = msg;
  el.classList.toggle('err', !!isErr);
  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
}

function rafThrottle(fn) {
  let pending = false;
  return (...args) => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; fn(...args); });
  };
}

/* ========================================================================== */
/* 2. 启动与配置                                                               */
/* ========================================================================== */

async function init() {
  const info = await api.getConfig();
  state.cfg = info.config;
  state.cacheDir = info.cacheDir;
  applyLanguage();
  api.windowState().then((s) => updateFullButton(s && s.fullscreen)).catch(() => {});
  applyTheme(state.cfg.theme);
  applyAppearance();
  applyPreviewBg();
  applyStageMargin(state.cfg.ui.margin);
  applyUiConfig();

  setDirLabel(state.cfg.root);
  setMode(state.cfg.recursive ? 'recursive' : 'same');
  $('thumbRange').value = state.cfg.thumbSize;
  $('sort').value = 'name';

  bindEvents();
  measurePanels();
  layoutList();

  api.onMenu('pick-folder', () => pickFolder());
  api.onMenu('settings', () => openSettings());
  api.onFullScreenChange((p) => { if (p) updateFullButton(p.fullscreen); });
  api.onScanBatch(onScanBatch);
  api.onScanProgress(onScanProgress);
  api.onScanDone(onScanDone);
  api.onScanDirError(onScanDirError);

  // 没有图片时面板常显
  updatePinState();

  // 启动即出图：有上次的目录就立刻扫一遍（命中索引缓存时 2–5ms，无变动不重新遍历）
  if (state.cfg.root) startScan();

  // 右键菜单 / 命令行 / 拖到 exe 图标上带来的图片：直接进临时池
  api.onOpenPaths((paths) => { handleDroppedPaths(paths); });
  try {
    const pending = await api.openPending();
    if (pending && pending.length) setTimeout(() => handleDroppedPaths(pending), 60);
  } catch (e) { /* 旧版本没有这个通道，忽略 */ }
}

/* 主题注册表：只登记每个主题的默认外观数值（颜色在 styles.css 里）
   设置页滑杆可覆盖 panelAlpha / blur / ctlAlpha / radius，null = 跟随主题 */
const THEMES = {
  dark:     { panelAlpha: 0.93, blur: 18, ctlAlpha: 0.12, radius: 16, bg: '#0d1117', sym: '#cfdcf5' },
  light:    { panelAlpha: 0.96, blur: 18, ctlAlpha: 0.90, radius: 16, bg: '#e9edf3', sym: '#1b2432' },
  night:    { panelAlpha: 0.97, blur: 24, ctlAlpha: 0.07, radius: 16, bg: '#05060a', sym: '#c9d6ee' },
  graphite: { panelAlpha: 0.94, blur: 16, ctlAlpha: 0.11, radius: 14, bg: '#101215', sym: '#d5dae2' },
  moss:     { panelAlpha: 0.93, blur: 18, ctlAlpha: 0.11, radius: 16, bg: '#06110e', sym: '#c7e6d8' },
  violet:   { panelAlpha: 0.93, blur: 18, ctlAlpha: 0.12, radius: 16, bg: '#0e0818', sym: '#dccbff' }
};
const THEME_KEYS = Object.keys(THEMES);

function themeDefaults(theme) { return THEMES[theme] || THEMES.dark; }

function applyTheme(theme) {
  const key = THEMES[theme] ? theme : 'dark';
  document.documentElement.setAttribute('data-theme', key);
  state.themeKey = key;
  applyTitleBar(key);
  return key;
}

/** 自绘标题栏：底色直接取主题面板基色，系统窗口按钮（— □ ✕）颜色随主题
    （底色与面板一致才不会在右上角出现一块颜色不同的方框） */
function applyTitleBar(themeKey) {
  const d = THEMES[themeKey] || THEMES.dark;
  const root = document.documentElement;
  const rgb = getComputedStyle(root).getPropertyValue('--panel-rgb').trim();
  const nums = rgb.split(',').map((s) => parseInt(s, 10));
  const hex = (nums.length === 3 && nums.every((n) => !isNaN(n)))
    ? '#' + nums.map((n) => n.toString(16).padStart(2, '0')).join('')
    : '#0a1120';
  root.style.setProperty('--titlebar-tint', hex);
  if (window.api && window.api.setTitleBar) {
    window.api.setTitleBar({ color: hex, symbolColor: d.sym || '#cfdcf5' });
  }
}

/** 把「主题默认 + 用户自定义」落到 CSS 变量上；预览时叠加 state.lookPreview */
function applyAppearance(themeOverride) {
  const d = themeDefaults(themeOverride || (state.cfg && state.cfg.theme));
  const saved = (state.cfg && state.cfg.appearance) || {};
  const look = Object.assign({}, saved, state.lookPreview || {});
  const panelAlpha = look.panelAlpha == null ? d.panelAlpha : look.panelAlpha;
  const blur = look.blur == null ? d.blur : look.blur;
  const ctlAlpha = look.ctlAlpha == null ? d.ctlAlpha : look.ctlAlpha;
  const radius = look.radius == null ? d.radius : look.radius;
  const root = document.documentElement;
  root.style.setProperty('--panel-a', String(panelAlpha));
  root.style.setProperty('--panel-blur', blur + 'px');
  root.style.setProperty('--ctl-a', String(ctlAlpha));
  root.style.setProperty('--radius', radius + 'px');
}

/** 语言：把配置里的 auto/zh/en 落到实际语言，并重刷静态文案 */
function applyLanguage() {
  const lang = window.I18N.setLang(window.I18N.pickLang(state.cfg.language, navigator.language));
  window.I18N.apply(document);
  document.title = t('app.title');
  setDirLabel(state.cfg.root);
  $('btnAnim').textContent = state.preview.animPaused ? t('bottom.play') : t('bottom.pause');
  updateFullButton(state.fullscreen);
  if (state.preview.item) {
    loadMeta(state.preview.item);
  } else {
    $('fileName').textContent = '—';
  }
  rebuildDisplay();
  if (state.car.open) refreshCarouselLabels();
  return lang;
}

function applyPreviewBg() {
  const bg = state.cfg ? state.cfg.previewBg : '';
  if (/^#[0-9a-f]{6}$/i.test(bg || '')) document.documentElement.style.setProperty('--preview-bg', bg);
  else document.documentElement.style.removeProperty('--preview-bg');
}

/** 滑动效果 / 时长 */
function applyUiConfig() {
  const ui = state.cfg.ui;
  document.documentElement.setAttribute('data-effect', ui.effect);
  document.documentElement.style.setProperty('--panel-dur', ui.duration + 'ms');
}

function setDirLabel(dir) {
  const el = $('dirLabel');
  el.textContent = dir || t('top.noDir');
  el.title = dir ? dir + '\n' + t('top.rescan') : '';
  el.classList.toggle('has-dir', !!dir);
}

function setMode(mode) {
  document.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });
}

function currentMode() {
  const active = document.querySelector('.seg-btn.active');
  return active ? active.dataset.mode : 'recursive';
}

/* -------------------------- 窗口全屏 -------------------------- */

function updateFullButton(fs) {
  state.fullscreen = !!fs;
  // 全屏时隐藏自绘标题栏，让图片真正贴到屏幕四边
  document.documentElement.classList.toggle('is-fullscreen', state.fullscreen);
  const btn = $('btnFull');
  if (!btn) return;
  btn.textContent = state.fullscreen ? t('bottom.fullExit') : t('bottom.full');
  btn.classList.toggle('active', state.fullscreen);
  btn.title = t('bottom.fullTitle');
  // 标题栏出现 / 消失会改变舞台高度，自动 / 适应模式要重新贴合一次
  requestAnimationFrame(() => {
    const p = state.preview;
    if (!p.item) return;
    if (p.mode === 'fit') fitToWindow();
    else if (p.mode === 'auto') autoFit();
    else applyTransform();
  });
}

async function toggleWindowFullscreen() {
  try {
    const cur = await api.windowState();
    const res = await api.setFullScreen(!cur.fullscreen);
    updateFullButton(res && typeof res.fullscreen === 'boolean' ? res.fullscreen : !cur.fullscreen);
  } catch (e) {
    /* 忽略：某些环境不支持 */
  }
  showPanels(true);
}

/** ESC：退出窗口全屏 */
async function exitWindowFullscreen() {
  try {
    const res = await api.setFullScreen(false);
    updateFullButton(res && typeof res.fullscreen === 'boolean' ? res.fullscreen : false);
  } catch (e) {
    updateFullButton(false);
  }
  showPanels(true);
}

/* ========================================================================== */
/* 3. 面板自动滑出 / 收起                                                       */
/* ========================================================================== */

/** 面板需要常显的情形：设置弹窗打开、没有图片可看、正在扫描 */
function shouldPin() {
  return !$('settingsMask').classList.contains('hidden') || !state.preview.item || state.scanning;
}

function updatePinState() {
  if (shouldPin()) showPanels(false);
  else scheduleHide();
}

function showPanels(schedule = true) {
  if (state.ui.hidden) {
    $('app').classList.remove('panels-hidden');
    state.ui.hidden = false;
  }
  if (schedule) scheduleHide();
}

function hidePanels() {
  if (shouldPin()) return;
  if (state.car.open) return;
  $('app').classList.add('panels-hidden');
  state.ui.hidden = true;
  clearTimeout(state.ui.hideTimer);
  state.ui.hideTimer = 0;
}

/** 重新计时：静止 autohide 毫秒后收起（0 表示常显） */
function scheduleHide() {
  clearTimeout(state.ui.hideTimer);
  state.ui.hideTimer = 0;
  if (shouldPin()) return;
  const ms = state.cfg && state.cfg.ui ? state.cfg.ui.autohide : 2000;
  if (!ms) return;
  state.ui.hideTimer = setTimeout(() => {
    state.ui.hideTimer = 0;
    if (state.ui.pointerInPanel) { scheduleHide(); return; }
    hidePanels();
  }, ms);
}

/** 任何用户活动都让面板滑出并重新计时 */
function poke(event) {
  if (state.car.open) return;
  if (event && event.target && event.target.closest && event.target.closest('.panel')) {
    state.ui.pointerInPanel = true;
  } else if (event && event.type === 'mousemove') {
    state.ui.pointerInPanel = false;
  }
  showPanels(true);
}

/** 面板高度变化时同步左栏的上下留白 */
function measurePanels() {
  const t = $('panelTop');
  const b = $('panelBottom');
  const th = t ? t.offsetHeight : 54;
  const bh = b ? b.offsetHeight : 84;
  document.documentElement.style.setProperty('--top-h', th + 'px');
  document.documentElement.style.setProperty('--bottom-h', bh + 'px');
  requestAnimationFrame(layoutList);
}

/* ========================================================================== */
/* 4. 扫描                                                                     */
/* ========================================================================== */

async function pickFolder() {
  const res = await api.pickFolder();
  if (res.cancelled) return;
  setDirLabel(res.dir);
  await api.setConfig({ root: res.dir });
  state.cfg.root = res.dir;
  startScan();
}

async function startScan() {
  if (state.scanning) return;
  const root = state.cfg.root;
  if (!root) { toast(t('scan.needDir'), true); showPanels(true); return; }
  const recursive = currentMode() === 'recursive';
  await api.setConfig({ root, recursive });
  state.cfg.recursive = recursive;
  setDirLabel(root);

  resetPool();
  state.scanStartedAt = performance.now();   // 端到端计时：包含遍历 + 结果回传
  state.scanning = true;
  state.scanStats = { scanned: 0, found: 0, dirs: 0 };
  $('btnCancel').classList.remove('hidden');
  $('progress').classList.remove('hidden');
  $('search').disabled = true;
  updateProgress();
  updatePinState();
  showPanels(true);

  const res = await api.startScan({ root, recursive, extensions: state.cfg.extensions });

  // 命中扫描索引：目录与文件都没变动，直接用缓存结果，不再遍历磁盘
  if (res && res.cached) {
    state.scanning = false;
    state.scanId = null;
    state.all = res.items.slice();
    state.scanStats = { scanned: res.scanned || state.all.length, found: state.all.length, dirs: res.dirs || 0 };
    $('btnCancel').classList.add('hidden');
    $('progress').classList.add('hidden');
    $('search').disabled = state.all.length === 0;
    state.scanCacheInfo = { at: res.savedAtText || '', ms: res.elapsed || 0 };
    refreshList();
    const ms = Math.max(0, res.elapsed || 0);
    $('leftScopeLabel').title = t('scan.cachedSummary', {
      n: fmtCount(state.all.length), at: res.savedAtText || '—', ms: fmtCount(ms)
    });
    toast(t('scan.cached', { n: fmtCount(state.all.length), ms: fmtCount(ms) }));
    afterScanSelect();
    updatePinState();
    showPanels(true);
    return;
  }

  if (res && res.error) {
    state.scanning = false;
    $('btnCancel').classList.add('hidden');
    $('progress').classList.add('hidden');
    toast(res.error, true);
    updatePinState();
    return;
  }
  state.scanId = res.id;
}

function resetPool() {
  state.all = [];
  state.view = [];
  state.display = [];
  state.dropPool = false;
  state.scanStats = { scanned: 0, found: 0, dirs: 0 };
  clearNodes();
  $('leftInner').innerHTML = '';
  $('leftInner').style.height = '0px';
  refreshList();
  clearPreview();
}

function onScanBatch({ id, items }) {
  if (id !== state.scanId || !items || !items.length) return;
  for (const it of items) state.all.push(it);
  scheduleListRefresh();
}

function onScanProgress({ id, scanned, found, dirs }) {
  if (id !== state.scanId) return;
  state.scanStats = { scanned, found, dirs };
  updateProgress();
}

function onScanDone({ id, cancelled, scanned, found, dirs, elapsed, error }) {
  if (id !== state.scanId) return;
  state.scanning = false;
  $('btnCancel').classList.add('hidden');
  $('progress').classList.add('hidden');
  $('search').disabled = state.all.length === 0;

  if (error) {
    state.pendingSelect = '';
    toast(t('scan.failed', { e: error }), true);
    updatePinState();
    return;
  }
  if (cancelled) {
    state.pendingSelect = '';
    resetPool();
    toast(t('scan.cancelled'));
    updatePinState();
    return;
  }
  state.scanStats = { scanned: scanned || 0, found: found || 0, dirs: dirs || 0 };
  refreshList();
  const wall = state.scanStartedAt ? performance.now() - state.scanStartedAt : 0;
  const secs = fmtDur(Math.max(elapsed || 0, wall));
  $('leftScopeLabel').title = t('scan.summary', {
    n: fmtCount(state.all.length), f: fmtCount(scanned || 0), d: fmtCount(dirs || 0), s: secs
  });
  toast(t('scan.done', { n: fmtCount(state.all.length), s: secs }));
  if (!state.all.length) toast(t('scan.empty'), true);
  afterScanSelect();
  updatePinState();
}

/** 扫完默认展示第一张，别让舞台空着 */
function autoSelectFirst() {
  if (state.selectedPath || !state.all.length) return;
  const first = state.display[0] || state.view[0] || state.all[0];
  if (first) selectByPath(first.path, true);
}

/** 扫描结束后定位：优先选中「右键/拖入打开的那张」，否则退回第一张 */
function afterScanSelect() {
  const want = state.pendingSelect;
  state.pendingSelect = '';
  if (want && state.all.some((i) => i.path === want)) {
    if (state.preview.item && state.preview.item.path === want) return;
    if (state.selectedPath !== want) selectByPath(want, true);
    return;
  }
  autoSelectFirst();
}

function onScanDirError({ message, dir }) {
  console.warn('[scan] 跳过目录', dir, message);
}

async function cancelScan() {
  if (!state.scanning || state.scanId === null) return;
  await api.cancelScan(state.scanId);
}

function updateProgress() {
  const { scanned, found, dirs } = state.scanStats;
  $('progressText').textContent = t('scan.progress', {
    f: fmtCount(scanned), n: fmtCount(found), d: fmtCount(dirs)
  });
  const bar = $('progressBar');
  if (state.scanning) {
    const cur = parseFloat(bar.dataset.v || '8');
    const next = Math.min(88, cur + (88 - cur) * 0.18);
    bar.dataset.v = String(next);
    bar.style.width = next + '%';
  } else {
    bar.dataset.v = '8';
    bar.style.width = '8%';
  }
}

/* ========================================================================== */
/* 5. 图片池：过滤、排序、左栏范围                                               */
/* ========================================================================== */

let listTimer = 0;
function scheduleListRefresh() {
  if (listTimer) return;
  listTimer = setTimeout(() => { listTimer = 0; refreshList(); }, 180);
}

function refreshList() {
  const kw = state.filter.trim().toLowerCase();
  const base = kw ? state.all.filter((it) => it.name.toLowerCase().includes(kw)) : state.all.slice();
  const dir = state.sortAsc ? 1 : -1;
  const key = state.sortKey;

  if (key === 'resolution') {
    ensureDimsForSort(base);
    base.sort((a, b) => {
      const da = state.dims.get(a.path);
      const db = state.dims.get(b.path);
      return (((da ? da.w * da.h : -1) - (db ? db.w * db.h : -1)) * dir) || a.name.localeCompare(b.name, 'zh-CN');
    });
  } else if (key === 'size') {
    base.sort((a, b) => (a.size - b.size) * dir || a.name.localeCompare(b.name, 'zh-CN'));
  } else if (key === 'mtime') {
    base.sort((a, b) => (a.mtime - b.mtime) * dir || a.name.localeCompare(b.name, 'zh-CN'));
  } else {
    base.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }) * dir);
  }

  state.view = base;
  rebuildDisplay();
  $('search').disabled = state.all.length === 0;
}

/** 左栏只显示：当前图片所在目录 / 整个图片池 */
function rebuildDisplay() {
  const scope = state.cfg.ui.scope;
  const cur = state.preview.item;
  if (state.dropPool) {
    // 拖入的图片可能来自不同目录，左栏直接展示全部拖入项
    state.display = state.view;
    $('leftScopeLabel').textContent = t('left.scopeDropped');
  } else if (scope === 'currentDir' && cur) {
    state.display = state.view.filter((it) => it.dir === cur.dir);
    $('leftScopeLabel').textContent = t('left.scopeCurrent');
  } else {
    state.display = state.view;
    $('leftScopeLabel').textContent = scope === 'currentDir' ? t('left.scopeCurrent') : t('left.scopeSubtree');
  }
  if (scope === 'currentDir' && !cur && !state.dropPool) {
    $('leftScopeLabel').textContent = t('left.scopeCurrent');
  }
  $('leftCount').textContent = fmtCount(state.display.length);
  layoutList();
}

function setSort(key) {
  state.sortKey = key;
  $('sort').value = key;
  refreshList();
}

function toggleSortDir() {
  state.sortAsc = !state.sortAsc;
  $('btnSortDir').textContent = state.sortAsc ? '↑' : '↓';
  refreshList();
}

function ensureDimsForSort(items) {
  let queued = 0;
  for (const it of items) {
    if (state.dims.has(it.path) || state.dimsPending.has(it.path)) continue;
    state.dimsPending.add(it.path);
    state.dimsQueue.push(it.path);
    if (++queued >= 4000) break;
  }
  if (queued) pumpDims();
}

function pumpDims() {
  if (state.dimsRunning >= 2 || !state.dimsQueue.length) return;
  const batch = state.dimsQueue.splice(0, 40);
  state.dimsRunning++;
  const token = state.sortToken;
  api.metaDims(batch).then((res) => {
    if (Array.isArray(res)) {
      for (const r of res) {
        if (r && r.path) state.dims.set(r.path, { w: r.width || 0, h: r.height || 0 });
      }
    }
  }).catch(() => {}).finally(() => {
    for (const p of batch) state.dimsPending.delete(p);
    state.dimsRunning--;
    if (state.sortKey === 'resolution' && token === state.sortToken) scheduleListRefresh();
    pumpDims();
  });
}

/* ========================================================================== */
/* 6. 左栏单列缩略图（虚拟滚动 + 异步缩略图）                                    */
/* ========================================================================== */

function thumbPx() {
  return Math.round(state.cfg.thumbSize * Math.min(window.devicePixelRatio || 1, 2));
}

function layoutList() {
  const list = $('leftList');
  const inner = $('leftInner');
  if (!list) return;
  const w = list.clientWidth;
  state.itemW = Math.max(40, w - 12);
  state.itemH = state.cfg.thumbSize;
  state.rowH = state.itemH + 8;
  const n = state.display.length;
  inner.style.height = (n ? n * state.rowH + state.rowPad * 2 : 0) + 'px';
  $('leftEmpty').classList.toggle('hidden', n > 0);
  clearNodes();
  renderList();
}

function clearNodes() {
  for (const node of state.nodes.values()) node.remove();
  state.nodes.clear();
}

const renderList = () => {
  const list = $('leftList');
  const inner = $('leftInner');
  const total = state.display.length;
  if (!total) return;
  const scrollTop = list.scrollTop;
  const vh = list.clientHeight;
  const first = Math.max(0, Math.floor((scrollTop - state.rowPad) / state.rowH) - 1);
  const last = Math.min(total - 1, Math.ceil((scrollTop + vh - state.rowPad) / state.rowH) + 1);

  for (const [idx, node] of state.nodes) {
    if (idx < first || idx > last || idx >= total) {
      node.remove();
      state.nodes.delete(idx);
    }
  }
  for (let i = first; i <= last; i++) {
    const item = state.display[i];
    if (!item) continue;
    let node = state.nodes.get(i);
    if (!node || node.__path !== item.path) {
      if (node) { node.remove(); state.nodes.delete(i); }
      node = createItemNode(item);
      inner.appendChild(node);
      state.nodes.set(i, node);
    }
    positionNode(node, i);
  }
};

const requestRender = rafThrottle(renderList);

function positionNode(node, idx) {
  node.style.width = state.itemW + 'px';
  node.style.height = state.itemH + 'px';
  node.style.transform = `translate(6px, ${state.rowPad + idx * state.rowH}px)`;
}

function createItemNode(item) {
  const node = document.createElement('div');
  node.className = 'left-item';
  node.__path = item.path;
  node.title = `${item.name}\n${item.dir}`;
  const ph = document.createElement('div');
  ph.className = 'ph';
  ph.textContent = '…';
  node.appendChild(ph);
  if (state.selectedPath === item.path) node.classList.add('selected');
  node.addEventListener('click', () => selectByPath(item.path, false));
  loadThumbInto(item, node, ph);
  return node;
}

function loadThumbInto(item, node, ph) {
  requestThumb(item).then((url) => {
    if (!node.isConnected) return;
    if (!url) {
      ph.textContent = '⚠';
      ph.classList.add('err');
      return;
    }
    const img = document.createElement('img');
    img.alt = item.name;
    img.decoding = 'async';
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      img.remove();
      ph.textContent = '⚠';
      ph.classList.add('err');
    }, { once: true });
    img.src = url;
    node.replaceChildren(img);
  });
}

function requestThumb(item) {
  const size = thumbPx();
  const key = item.path + '|' + size;
  if (state.thumbMap.has(key)) return Promise.resolve(state.thumbMap.get(key));
  if (state.thumbPending.has(key)) return state.thumbPending.get(key);
  const promise = new Promise((resolve) => {
    state.thumbQueue.push({ item, size, key, resolve });
    pumpThumbs();
  });
  state.thumbPending.set(key, promise);
  return promise;
}

function pumpThumbs() {
  while (state.thumbRunning < state.thumbMax && state.thumbQueue.length) {
    const job = state.thumbQueue.shift();
    state.thumbRunning++;
    buildThumb(job)
      .then((url) => { if (url) rememberThumb(job.key, url); job.resolve(url); })
      .catch(() => job.resolve(null))
      .finally(() => {
        state.thumbRunning--;
        state.thumbPending.delete(job.key);
        pumpThumbs();
      });
  }
}

function rememberThumb(key, url) {
  state.thumbMap.set(key, url);
  if (state.thumbMap.size > 6000) {
    const first = state.thumbMap.keys().next().value;
    state.thumbMap.delete(first);
  }
}

function loadImage(url, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      img.src = '';
      reject(new Error('timeout'));
    }, timeout);
    img.onload = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (!img.naturalWidth || !img.naturalHeight) return reject(new Error('empty'));
      resolve(img);
    };
    img.onerror = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(new Error('decode-error'));
    };
    img.src = url;
  });
}

function makeThumbBlob(img, size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const sw = img.naturalWidth;
  const sh = img.naturalHeight;
  const scale = Math.max(size / sw, size / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.86));
}

async function buildThumb({ item, size }) {
  try {
    const cached = await api.thumbGet({ path: item.path, size, mtime: item.mtime });
    if (cached && cached.url) return cached.url;
  } catch (e) { /* 缓存读取失败则重新生成 */ }
  try {
    const img = await loadImage(item.url);
    const blob = await makeThumbBlob(img, size);
    if (!blob) throw new Error('encode-failed');
    const buffer = await blob.arrayBuffer();
    const saved = await api.thumbPut({ path: item.path, size, mtime: item.mtime, buffer });
    if (saved && saved.url) return saved.url;
    return URL.createObjectURL(blob);
  } catch (e) {
    try {
      const nat = await api.thumbNative({ path: item.path, size, mtime: item.mtime });
      if (nat && nat.url) return nat.url;
    } catch (e2) { /* ignore */ }
    return null;
  }
}

/* ========================================================================== */
/* 7. 原图预览                                                                 */
/* ========================================================================== */

function clearPreview() {
  const p = state.preview;
  p.item = null;
  p.natW = 0;
  p.natH = 0;
  state.selectedPath = null;
  const img = $('pvImg');
  img.hidden = true;
  img.removeAttribute('src');
  $('pvCanvas').hidden = true;
  $('stageEmpty').classList.remove('hidden');
  $('stageError').classList.add('hidden');
  $('btnAnim').classList.add('hidden');
  $('fileName').textContent = '—';
  $('metaChips').innerHTML = '';
  $('zoomLabel').textContent = '100%';
  setActionsEnabled(false);
  updateSelectionStyles();
  rebuildDisplay();
  updatePinState();
}

function setActionsEnabled(on) {
  ['btnReveal', 'btnCopyPath', 'btnCopyImage', 'btnDelete', 'btnPrev', 'btnNext',
    'btnAuto', 'btnFit', 'btnActual', 'btnRotL', 'btnRotR', 'btnMirror', 'btnResetView',
    'btnCarousel', 'btnCarouselFull'].forEach((id) => { const el = $(id); if (el) el.disabled = !on; });
}

/** 左栏中的序号（按左栏列表计算） */
function displayIndex(path) {
  return state.display.findIndex((it) => it.path === path);
}

function selectByPath(path, scrollToIt = false) {
  const item = state.all.find((it) => it.path === path);
  if (!item) return;
  state.selectedPath = path;
  updateSelectionStyles();
  loadPreview(item).then(() => {
    rebuildDisplay();
    if (scrollToIt) scrollSelectionIntoView();
  });
}

function updateSelectionStyles() {
  for (const node of state.nodes.values()) {
    node.classList.toggle('selected', node.__path === state.selectedPath);
  }
}

function scrollSelectionIntoView() {
  const idx = displayIndex(state.selectedPath);
  if (idx < 0) return;
  const list = $('leftList');
  const top = state.rowPad + idx * state.rowH;
  const bottom = top + state.itemH;
  if (top < list.scrollTop) list.scrollTop = Math.max(0, top - state.rowPad);
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + state.rowPad;
}

function stepSelection(delta) {
  const list = state.display.length ? state.display : state.view;
  if (!list.length) return;
  const idx = list.findIndex((it) => it.path === state.selectedPath);
  const next = idx < 0 ? 0 : Math.min(list.length - 1, Math.max(0, idx + delta));
  if (!list[next]) return;
  selectByPath(list[next].path, true);
}

async function loadPreview(item) {
  const p = state.preview;
  p.item = item;
  p.rot = 0;
  p.mirror = false;
  p.panX = 0;
  p.panY = 0;
  p.mode = 'auto';
  p.animPaused = false;
  p.fallback = false;

  $('stageEmpty').classList.add('hidden');
  $('stageError').classList.add('hidden');
  $('pvCanvas').hidden = true;
  const img = $('pvImg');
  img.hidden = true;
  img.removeAttribute('src');

  const ext = (item.ext || '').toLowerCase();
  p.isAnim = ext === '.gif' || ext === '.webp';
  $('btnAnim').classList.toggle('hidden', !p.isAnim);
  $('btnAnim').textContent = t('bottom.pause');

  setActionsEnabled(true);
  $('fileName').textContent = item.name;
  $('fileName').title = item.path;

  try {
    const loaded = await setPreviewImage(item.url);
    if (p.item !== item) return;
    p.natW = loaded.naturalWidth;
    p.natH = loaded.naturalHeight;
    img.style.width = p.natW + 'px';
    img.style.height = p.natH + 'px';
    img.hidden = false;
    applyTransform();
    autoFit();                 // 原尺寸打开，超出屏幕则等比缩小
  } catch (e) {
    if (p.item !== item) return;
    await fallbackPreview(item);
  }
  if (p.item === item) loadMeta(item);
}

function setPreviewImage(url) {
  const img = $('pvImg');
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => { img.onload = null; img.onerror = null; };
    img.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!img.naturalWidth || !img.naturalHeight) return reject(new Error('empty'));
      resolve(img);
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('decode-error'));
    };
    img.src = url;
  });
}

async function fallbackPreview(item) {
  const p = state.preview;
  $('pvImg').hidden = true;
  try {
    const nat = await api.previewNative({ path: item.path });
    if (p.item !== item) return;
    if (nat && nat.url) {
      const img = await setPreviewImage(nat.url);
      if (p.item !== item) return;
      p.natW = img.naturalWidth;
      p.natH = img.naturalHeight;
      p.rotW = p.natW;
      p.rotH = p.natH;
      p.fallback = true;
      p.isAnim = false;
      $('btnAnim').classList.add('hidden');
      img.style.width = p.natW + 'px';
      img.style.height = p.natH + 'px';
      img.hidden = false;
      applyTransform();
      autoFit();
      toast(t('act.nativePreview', { ext: item.ext || '?' }));
      return;
    }
  } catch (e) { /* ignore */ }

  p.natW = 0;
  p.natH = 0;
  $('stageError').classList.remove('hidden');
  $('errTitle').textContent = t('err.title');
  $('errDesc').textContent = t('err.desc', { name: item.name });
}

/** 当前显示边距（px），上下左右 */
function stageMargin() {
  const m = (state.cfg && state.cfg.ui && state.cfg.ui.margin) || {};
  const n = (v) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.min(240, Math.max(0, Math.round(x))) : 0;
  };
  return { top: n(m.top), right: n(m.right), bottom: n(m.bottom), left: n(m.left) };
}

/** 把边距写成 CSS 变量（.stage 的 padding），并让几何计算与之一致 */
function applyStageMargin(margin) {
  const m = margin || stageMargin();
  const root = document.documentElement.style;
  root.setProperty('--pad-t', m.top + 'px');
  root.setProperty('--pad-r', m.right + 'px');
  root.setProperty('--pad-b', m.bottom + 'px');
  root.setProperty('--pad-l', m.left + 'px');
  return m;
}

/** 舞台可用区域 = 舞台尺寸减去四周边距（全屏时忽略边距，图片直接贴屏幕边） */
function stageSize() {
  const el = $('stage');
  const m = state.fullscreen ? { top: 0, right: 0, bottom: 0, left: 0 } : stageMargin();
  return {
    w: Math.max(40, el.clientWidth - m.left - m.right),
    h: Math.max(40, el.clientHeight - m.top - m.bottom)
  };
}

function computeFit() {
  const p = state.preview;
  const s = stageSize();
  // 不再保留默认 24px 留白：贴边显示，需要呼吸感时由「显示边距」自定义
  p.rotW = p.rot % 180 === 0 ? p.natW : p.natH;
  p.rotH = p.rot % 180 === 0 ? p.natH : p.natW;
  p.fit = Math.min(s.w / p.rotW, s.h / p.rotH);
  return p.fit;
}

/** 默认：原始尺寸显示，但整张图不能超出窗口
    全屏时放宽为「尽量铺满屏幕」（可放大），保证宽图左右贴边、竖图上下贴边 */
function autoFit() {
  const p = state.preview;
  if (!p.item || !p.natW) return;
  computeFit();
  p.scale = state.fullscreen ? p.fit : Math.min(1, p.fit);
  p.mode = 'auto';
  p.panX = 0;
  p.panY = 0;
  applyTransform();
}

function fitToWindow() {
  const p = state.preview;
  if (!p.item || !p.natW) return;
  computeFit();
  p.scale = p.fit;
  p.mode = 'fit';
  p.panX = 0;
  p.panY = 0;
  applyTransform();
}

function actualSize() {
  const p = state.preview;
  if (!p.item) return;
  p.scale = 1;
  p.mode = 'manual';
  p.panX = 0;
  p.panY = 0;
  applyTransform();
}

function applyTransform() {
  const p = state.preview;
  const t = `translate(${p.panX}px, ${p.panY}px) rotate(${p.rot}deg) scale(${p.scale}) scaleX(${p.mirror ? -1 : 1})`;
  $('pvImg').style.transform = t;
  $('pvCanvas').style.transform = t;
  $('zoomLabel').textContent = Math.round(p.scale * 100) + '%';
  $('btnAuto').classList.toggle('active', p.mode === 'auto');
  $('btnFit').classList.toggle('active', p.mode === 'fit');
  $('btnActual').classList.toggle('active', p.mode === 'actual');
}

function clampPan() {
  const p = state.preview;
  if (!p.natW) return;
  const s = stageSize();
  const w = p.rotW * p.scale;
  const h = p.rotH * p.scale;
  const maxX = Math.max(0, (w - s.w) / 2) + 48;
  const maxY = Math.max(0, (h - s.h) / 2) + 48;
  p.panX = Math.min(maxX, Math.max(-maxX, p.panX));
  p.panY = Math.min(maxY, Math.max(-maxY, p.panY));
}

function rotate(delta) {
  const p = state.preview;
  if (!p.item) return;
  p.rot = (p.rot + delta + 360) % 360;
  if (p.mode === 'auto') autoFit();
  else if (p.mode === 'fit') fitToWindow();
  else { computeFit(); clampPan(); applyTransform(); }
}

function toggleMirror() {
  if (!state.preview.item) return;
  state.preview.mirror = !state.preview.mirror;
  applyTransform();
}

function resetView() {
  const p = state.preview;
  if (!p.item) return;
  p.rot = 0;
  p.mirror = false;
  p.rotW = p.natW;
  p.rotH = p.natH;
  autoFit();
}

function toggleAnim() {
  const p = state.preview;
  const img = $('pvImg');
  const canvas = $('pvCanvas');
  if (!p.isAnim || !img.naturalWidth) return;
  if (!p.animPaused) {
    canvas.width = p.natW;
    canvas.height = p.natH;
    canvas.getContext('2d').drawImage(img, 0, 0, p.natW, p.natH);
    canvas.style.width = p.natW + 'px';
    canvas.style.height = p.natH + 'px';
    canvas.hidden = false;
    img.hidden = true;
    p.animPaused = true;
    $('btnAnim').textContent = t('bottom.play');
  } else {
    canvas.hidden = true;
    img.hidden = false;
    img.src = '';
    img.src = p.item.url + '?r=' + Date.now();
    p.animPaused = false;
    $('btnAnim').textContent = t('bottom.pause');
  }
  applyTransform();
}

/* -------------------------- 底部信息 -------------------------- */

const EXIF_KEYS = [
  'Make', 'Model', 'LensModel', 'DateTimeOriginal', 'CreateDate',
  'ExposureTime', 'FNumber', 'ISO', 'FocalLength', 'Orientation'
];
const exifLabel = (k) => t('exif.' + k) === 'exif.' + k ? k : t('exif.' + k);

function chip(container, text, dim, title) {
  const el = document.createElement('span');
  el.className = 'chip' + (dim ? ' dim' : '');
  el.textContent = text;
  if (title) el.title = title;
  container.appendChild(el);
}

async function loadMeta(item) {
  const box = $('metaChips');
  const cached = state.metaCache.get(item.path);
  const render = (meta) => {
    if (state.preview.item !== item) return;
    box.innerHTML = '';
    if (meta.width && meta.height) chip(box, `${meta.width} × ${meta.height}`, false, t('meta.resolution'));
    if (meta.bitDepth) chip(box, t('meta.depthUnit', { n: meta.bitDepth }), true, t('meta.depth'));
    chip(box, (meta.format || item.ext || '').replace('.', '').toUpperCase(), true, t('meta.format'));
    chip(box, fmtSize(meta.size !== undefined ? meta.size : item.size), true, t('meta.size'));
    chip(box, fmtDate(meta.mtime !== undefined ? meta.mtime : item.mtime), true, t('meta.mtime'));
    if (meta.exif) {
      for (const [k, v] of Object.entries(meta.exif)) {
        chip(box, `${exifLabel(k)} ${v}`, false, 'EXIF · ' + exifLabel(k));
      }
    }
    if (meta.error) chip(box, meta.error, true, t('meta.failed'));
  };

  if (cached) { render(cached); return; }
  box.innerHTML = '';
  chip(box, t('meta.loading'), true);
  try {
    const meta = await api.getMeta(item.path);
    state.metaCache.set(item.path, meta);
    if (meta.width && meta.height) state.dims.set(item.path, { w: meta.width, h: meta.height });
    render(meta);
  } catch (e) {
    if (state.preview.item === item) {
      box.innerHTML = '';
      chip(box, fmtSize(item.size), true);
      chip(box, t('meta.failed'), true);
    }
  }
}

/* -------------------------- 文件操作 -------------------------- */

async function doReveal() {
  if (state.selectedPath) await api.revealFile(state.selectedPath);
}

async function doCopyPath() {
  if (!state.selectedPath) return;
  await api.copyPath(state.selectedPath);
  toast(t('act.pathCopied'));
}

async function doCopyImage() {
  if (!state.selectedPath) return;
  const res = await api.copyImage(state.selectedPath);
  toast(res.ok ? t('act.imageCopied') : (res.error || t('act.copyFailed')), !res.ok);
}

async function doDelete() {
  const path = state.selectedPath;
  if (!path) return;
  const idx = displayIndex(path);
  const res = await api.deleteFile(path);
  if (res.cancelled) return;
  if (!res.ok) { toast(res.error || t('act.deleteFailed'), true); return; }
  state.all = state.all.filter((it) => it.path !== path);
  state.metaCache.delete(path);
  state.sortToken++;
  refreshList();
  if (state.display.length) {
    const next = state.display[Math.min(Math.max(idx, 0), state.display.length - 1)];
    if (next) { selectByPath(next.path, true); return; }
  }
  const rest = state.view[0];
  if (rest) selectByPath(rest.path, true);
  else clearPreview();
  toast(t('act.deleted'));
}

/* ========================================================================== */
/* 8. 大图轮播                                                                 */
/* ========================================================================== */

function openCarousel(fullscreen) {
  if (!state.view.length) { toast(t('act.noCarousel'), true); return; }
  const car = state.car;
  car.list = state.view.slice();
  car.order = state.cfg.carousel.order || 'sequential';
  car.interval = state.cfg.carousel.interval || 3;
  const idx = car.list.findIndex((it) => it.path === state.selectedPath);
  car.index = idx >= 0 ? idx : 0;
  car.open = true;
  car.playing = false;
  car.fullscreen = !!fullscreen;
  car.progressEase = 0;

  clearTimeout(state.ui.hideTimer);
  $('carOrder').value = car.order;
  $('carInterval').value = String(car.interval);
  $('carPlay').textContent = '▶';
  $('carousel').classList.remove('hidden');
  $('carBar').classList.remove('hide');
  if (fullscreen) api.setFullScreen(true).then((r) => updateFullButton(r && r.fullscreen)).catch(() => {});
  showCarouselItem(car.index, true);
  startCarouselLoop();
  toggleCarPlay(true);
  car.hideTimer = setTimeout(hideCarBar, 2600);
}

function closeCarousel() {
  const car = state.car;
  if (!car.open) return;
  car.open = false;
  car.playing = false;
  clearTimeout(car.timer);
  clearTimeout(car.hideTimer);
  if (car.rafId) cancelAnimationFrame(car.rafId);
  car.rafId = 0;
  $('carousel').classList.add('hidden');
  $('carImg').removeAttribute('src');
  if (car.fullscreen) api.setFullScreen(false).then((r) => updateFullButton(r && r.fullscreen)).catch(() => {});
  car.fullscreen = false;
  updatePinState();
  if (state.selectedPath) {
    const item = car.list[car.index];
    if (item && item.path !== state.selectedPath && state.view.some((i) => i.path === item.path)) {
      selectByPath(item.path, true);
    }
  }
}

function showCarouselItem(index, force) {
  const car = state.car;
  if (!car.list.length) return;
  car.index = ((index % car.list.length) + car.list.length) % car.list.length;
  const item = car.list[car.index];
  const img = $('carImg');
  $('carIndex').textContent = `${car.index + 1} / ${car.list.length}`;
  $('carName').textContent = item.name;
  $('carMsg').classList.add('hidden');
  car.dwellStart = performance.now();
  car.loading = true;

  img.classList.add('fade');
  const loader = new Image();
  loader.onload = () => {
    if (!car.open || car.list[car.index] !== item) return;
    img.src = loader.src;
    img.classList.remove('fade');
    car.loading = false;
    car.dwellStart = performance.now();
  };
  loader.onerror = () => {
    if (!car.open || car.list[car.index] !== item) return;
    car.loading = false;
    $('carMsg').textContent = t('car.skip', { name: item.name });
    $('carMsg').classList.remove('hidden');
    setTimeout(() => {
      if (!car.open || car.list.length <= 1) return;
      stepCarousel(1, true);
    }, 900);
  };
  loader.src = item.url + (force ? '' : '?t=' + Date.now());
}

function stepCarousel(delta) {
  const car = state.car;
  if (!car.list.length) return;
  if (car.order === 'random' && car.list.length > 1) {
    let next = car.index;
    while (next === car.index) next = Math.floor(Math.random() * car.list.length);
    showCarouselItem(next, false);
  } else {
    showCarouselItem(car.index + delta, false);
  }
}

function restartPlayTimer() {
  const car = state.car;
  clearTimeout(car.timer);
  if (!car.playing) return;
  car.timer = setTimeout(() => {
    if (!car.open || !car.playing) return;
    if (car.loading) { restartPlayTimer(); return; }
    stepCarousel(1);
    restartPlayTimer();
  }, car.interval * 1000);
}

function toggleCarPlay(force) {
  const car = state.car;
  const target = typeof force === 'boolean' ? force : !car.playing;
  car.playing = target;
  $('carPlay').textContent = target ? '⏸' : '▶';
  if (target) {
    car.dwellStart = performance.now() - (car.progressEase || 0);
    restartPlayTimer();
  } else {
    car.progressEase = progressRatio() * car.interval * 1000;
    clearTimeout(car.timer);
  }
}

function progressRatio() {
  const car = state.car;
  if (!car.interval) return 0;
  if (!car.playing) return car.progressEase ? Math.min(1, car.progressEase / (car.interval * 1000)) : 0;
  return Math.min(1, (performance.now() - car.dwellStart) / (car.interval * 1000));
}

function startCarouselLoop() {
  const car = state.car;
  if (car.rafId) cancelAnimationFrame(car.rafId);
  const tick = () => {
    if (!car.open) { car.rafId = 0; return; }
    $('carProgress').style.width = ((car.loading ? 1 : progressRatio()) * 100).toFixed(1) + '%';
    car.rafId = requestAnimationFrame(tick);
  };
  car.rafId = requestAnimationFrame(tick);
}

function refreshCarouselLabels() {
  const car = state.car;
  if (!car.list.length) return;
  const item = car.list[car.index];
  $('carIndex').textContent = `${car.index + 1} / ${car.list.length}`;
  $('carName').textContent = item ? item.name : '—';
  $('carPlay').textContent = car.playing ? '⏸' : '▶';
}

function showCarBar() {
  $('carBar').classList.remove('hide');
  clearTimeout(state.car.hideTimer);
  state.car.hideTimer = setTimeout(hideCarBar, 2500);
}

function hideCarBar() {
  const car = state.car;
  if (!car.open) return;
  if ($('carBar').matches(':hover')) { car.hideTimer = setTimeout(hideCarBar, 2000); return; }
  $('carBar').classList.add('hide');
}

/* ========================================================================== */
/* 9. 设置                                                                    */
/* ========================================================================== */

async function openSettings() {
  const cfg = state.cfg;
  $('setAutohide').value = (cfg.ui.autohide / 1000).toFixed(cfg.ui.autohide % 1000 ? 1 : 0);
  $('setEffect').value = cfg.ui.effect;
  $('setDuration').value = String(cfg.ui.duration);
  $('setScope').value = cfg.ui.scope;
  $('setExts').value = cfg.extensions.join(', ');
  $('setInterval').value = String(cfg.carousel.interval);
  $('setOrder').value = cfg.carousel.order;
  $('setLanguage').value = cfg.language || 'en';
  $('setTheme').value = cfg.theme;
  $('setBg').value = /^#[0-9a-f]{6}$/i.test(cfg.previewBg || '') ? cfg.previewBg : defaultBgForTheme(cfg.theme);
  fillLookSliders(cfg);
  fillMarginInputs(cfg);

  const stats = await api.cacheStats();
  $('setCacheDir').textContent = stats.dir;
  $('setCacheStats').textContent = t('set.cacheStat', { n: fmtCount(stats.count), s: fmtSize(stats.bytes) });
  const info = await api.appInfo();
  $('setAbout').textContent = t('app.about', {
    v: info.version, e: info.electron, c: info.chrome, p: info.configPath
  });
  await refreshShellMenu();
  $('settingsMask').classList.remove('hidden');
  showPanels(false);
}

/* ---- 资源管理器右键菜单（只对安装版生效，开关即时应用） ---- */
async function refreshShellMenu() {
  let st = null;
  try { st = await api.shellStatus(); } catch (e) { st = null; }
  const box = $('setShellMenu');
  const chip = $('setShellState');
  if (!st || !st.supported) {
    $('shellSection').classList.add('hidden');
    return;
  }
  $('shellSection').classList.remove('hidden');
  box.checked = !!st.enabled;
  chip.textContent = st.enabled ? t('set.shellOn') : t('set.shellOff');
  chip.classList.toggle('dim', !st.enabled);
}

async function toggleShellMenu(on) {
  const chip = $('setShellState');
  chip.textContent = '…';
  let res = null;
  try { res = await api.shellSet(on); } catch (e) { res = null; }
  if (!res || !res.ok) {
    toast(t('set.shellFailed'), true);
  }
  await refreshShellMenu();
}

function defaultBgForTheme(theme) {
  return themeDefaults(theme).bg;
}

/* ---- 显示边距输入框 ---- */

const PAD_IDS = { top: 'setPadT', right: 'setPadR', bottom: 'setPadB', left: 'setPadL' };

function readPadInput(id) {
  const el = $(id);
  const n = Number(el.value);
  return Number.isFinite(n) ? Math.min(240, Math.max(0, Math.round(n))) : 0;
}

function fillMarginInputs(cfg) {
  const m = (cfg && cfg.ui && cfg.ui.margin) || {};
  for (const key of Object.keys(PAD_IDS)) {
    const v = Number(m[key]);
    $(PAD_IDS[key]).value = String(Number.isFinite(v) ? Math.min(240, Math.max(0, Math.round(v))) : 0);
  }
}

/** 边距输入即时预览（不写配置，取消时回滚） */
function previewMargin() {
  const margin = {
    top: readPadInput('setPadT'), right: readPadInput('setPadR'),
    bottom: readPadInput('setPadB'), left: readPadInput('setPadL')
  };
  const live = state.cfg;
  state.marginPreview = true;
  state.cfg = Object.assign({}, live, { ui: Object.assign({}, live.ui, { margin }) });
  applyStageMargin(margin);
  if (state.preview.item) {
    if (state.preview.mode === 'auto') autoFit();
    else if (state.preview.mode === 'fit') fitToWindow();
    else { computeFit(); clampPan(); applyTransform(); }
  }
  state.cfg = live;
}

/* ---- 外观滑杆 ---- */
const LOOK_IDS = { panelAlpha: 'setPanelAlpha', blur: 'setBlur', ctlAlpha: 'setCtlAlpha', radius: 'setRadius' };
const LOOK_VIEW = { panelAlpha: 'valPanelAlpha', blur: 'valBlur', ctlAlpha: 'valCtlAlpha', radius: 'valRadius' };

function lookValue(key, cfg) {
  const d = themeDefaults(cfg ? cfg.theme : state.cfg.theme);
  const saved = (cfg ? cfg.appearance : state.cfg.appearance) || {};
  return saved[key] == null ? d[key] : saved[key];
}

function showLookValue(key, v) {
  const el = $(LOOK_VIEW[key]);
  if (!el) return;
  if (key === 'panelAlpha' || key === 'ctlAlpha') el.textContent = Math.round(v * 100) + '%';
  else el.textContent = Math.round(v) + 'px';
}

function fillLookSliders(cfg) {
  state.lookPreview = null;
  for (const key of Object.keys(LOOK_IDS)) {
    const v = lookValue(key, cfg);
    const slider = $(LOOK_IDS[key]);
    slider.value = String(key === 'panelAlpha' || key === 'ctlAlpha' ? Math.round(v * 100) : Math.round(v));
    showLookValue(key, v);
  }
  const saved = (cfg.appearance) || {};
  const follow = ['panelAlpha', 'blur', 'ctlAlpha', 'radius'].every((k) => saved[k] == null);
  state.lookFollow = follow;
  $('btnLookTheme').classList.toggle('active', follow);
}

function sliderToValue(key, raw) {
  const n = Number(raw) || 0;
  return (key === 'panelAlpha' || key === 'ctlAlpha') ? n / 100 : n;
}

function previewLook(key) {
  const v = sliderToValue(key, $(LOOK_IDS[key]).value);
  state.lookPreview = Object.assign({}, state.lookPreview || {}, { [key]: v });
  state.lookFollow = false;
  $('btnLookTheme').classList.remove('active');
  showLookValue(key, v);
  applyAppearance(state.themePreview || undefined);
}

function followThemeLook() {
  state.lookPreview = null;
  state.lookFollow = true;
  const d = themeDefaults($('setTheme').value);
  for (const key of Object.keys(LOOK_IDS)) {
    const v = d[key];
    $(LOOK_IDS[key]).value = String(key === 'panelAlpha' || key === 'ctlAlpha' ? Math.round(v * 100) : Math.round(v));
    showLookValue(key, v);
  }
  $('btnLookTheme').classList.add('active');
  applyAppearance($('setTheme').value);
}

/** 切主题时：跟随模式下把滑杆刷成新主题默认值，自定义值保留 */
function onThemePick() {
  const theme = $('setTheme').value;
  const known = Object.keys(THEMES).map((k) => THEMES[k].bg.toLowerCase());
  if (known.includes(String($('setBg').value).toLowerCase())) $('setBg').value = defaultBgForTheme(theme);
  if (state.lookFollow) {
    const d = themeDefaults(theme);
    for (const key of Object.keys(LOOK_IDS)) {
      const v = d[key];
      $(LOOK_IDS[key]).value = String(key === 'panelAlpha' || key === 'ctlAlpha' ? Math.round(v * 100) : Math.round(v));
      showLookValue(key, v);
    }
  }
  // 即时预览主题（不写回 cfg，退出设置时回滚）
  state.themePreview = theme;
  applyTheme(theme);
  applyAppearance(theme);
  const bg = $('setBg').value;
  if (/^#[0-9a-f]{6}$/i.test(bg)) {
    document.documentElement.style.setProperty('--preview-bg', bg);
  }
}

function revertLookPreview() {
  state.lookPreview = null;
  state.themePreview = null;
  state.marginPreview = false;
  applyTheme(state.cfg.theme);
  applyAppearance();
  applyPreviewBg();
  $('setTheme').value = state.cfg.theme;
  $('setBg').value = /^#[0-9a-f]{6}$/i.test(state.cfg.previewBg || '') ? state.cfg.previewBg : defaultBgForTheme(state.cfg.theme);
  fillLookSliders(state.cfg);
  // 边距预览回滚
  applyStageMargin(state.cfg.ui.margin);
  fillMarginInputs(state.cfg);
  if (state.preview.item) {
    if (state.preview.mode === 'auto') autoFit();
    else if (state.preview.mode === 'fit') fitToWindow();
    else { computeFit(); clampPan(); applyTransform(); }
  }
}

function closeSettings() {
  $('settingsMask').classList.add('hidden');
  // 未保存就退出：把主题/外观/边距预览回滚到已保存配置
  if (state.lookPreview || state.themePreview || state.marginPreview) revertLookPreview();
  updatePinState();
}

async function saveSettings() {
  const exts = $('setExts').value.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean)
    .map((s) => (s.startsWith('.') ? s : '.' + s).toLowerCase());

  const seconds = Math.max(0, Math.min(20, Number($('setAutohide').value) || 0));
  const theme = $('setTheme').value;
  const bgVal = $('setBg').value;
  const patch = {
    extensions: exts.length ? exts : undefined,
    language: ['auto', 'zh', 'en'].includes($('setLanguage').value) ? $('setLanguage').value : 'en',
    ui: {
      autohide: Math.round(seconds * 1000),
      effect: ['slide', 'fade', 'none'].includes($('setEffect').value) ? $('setEffect').value : 'slide',
      duration: Number($('setDuration').value) || 240,
      scope: $('setScope').value === 'subtree' ? 'subtree' : 'currentDir',
      margin: {
        top: readPadInput('setPadT'), right: readPadInput('setPadR'),
        bottom: readPadInput('setPadB'), left: readPadInput('setPadL')
      }
    },
    carousel: {
      interval: Number($('setInterval').value) || 3,
      order: $('setOrder').value === 'random' ? 'random' : 'sequential'
    },
    theme,
    previewBg: (bgVal && bgVal.toLowerCase() !== defaultBgForTheme(theme).toLowerCase()) ? bgVal : '',
    appearance: state.lookFollow
      ? { panelAlpha: null, blur: null, ctlAlpha: null, radius: null }
      : {
          panelAlpha: sliderToValue('panelAlpha', $('setPanelAlpha').value),
          blur: sliderToValue('blur', $('setBlur').value),
          ctlAlpha: sliderToValue('ctlAlpha', $('setCtlAlpha').value),
          radius: sliderToValue('radius', $('setRadius').value)
        }
  };
  if (!patch.extensions) delete patch.extensions;

  const res = await api.setConfig(patch);
  state.cfg = res.config;
  state.lookPreview = null;
  state.marginPreview = false;
  applyLanguage();
  applyTheme(state.cfg.theme);
  applyAppearance();
  applyPreviewBg();
  applyStageMargin(state.cfg.ui.margin);
  applyUiConfig();
  state.car.interval = state.cfg.carousel.interval;
  if (state.preview.item) {
    if (state.preview.mode === 'auto') autoFit();
    else if (state.preview.mode === 'fit') fitToWindow();
  }
  refreshList();
  closeSettings();
  toast(t('set.saved'));
}

function resetSettings() {
  $('setAutohide').value = '2';
  $('setEffect').value = 'slide';
  $('setDuration').value = '240';
  $('setScope').value = 'currentDir';
  $('setExts').value = '.jpg, .jpeg, .png, .bmp, .gif, .webp, .heic, .avif, .tiff, .tif';
  $('setInterval').value = '3';
  $('setOrder').value = 'sequential';
  $('setLanguage').value = 'en';
  $('setTheme').value = 'dark';
  $('setBg').value = defaultBgForTheme('dark');
  $('setPadT').value = '0';
  $('setPadR').value = '0';
  $('setPadB').value = '0';
  $('setPadL').value = '0';
  state.lookFollow = true;
  state.lookPreview = null;
  fillLookSliders({ theme: 'dark', appearance: {} });
  previewMargin();
}

/* ========================================================================== */
/* 10. 事件绑定                                                                */
/* ========================================================================== */

/* ---- 拖入图片 / 文件夹 ---- */

let dragDepth = 0;

function hasDraggedFiles(e) {
  const dt = e.dataTransfer;
  if (!dt) return false;
  return Array.prototype.indexOf.call(dt.types || [], 'Files') >= 0;
}

function bindDrop() {
  const overlay = $('dropOverlay');
  let idleTimer = 0;

  const armIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { dragDepth = 0; overlay.classList.add('hidden'); }, 1500);
  };

  window.addEventListener('dragenter', (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth += 1;
    overlay.classList.remove('hidden');
    armIdle();
  });

  window.addEventListener('dragover', (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    overlay.classList.remove('hidden');
    armIdle();
  });

  window.addEventListener('dragleave', (e) => {
    if (!hasDraggedFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) overlay.classList.add('hidden');
  });

  window.addEventListener('dragend', () => {
    dragDepth = 0;
    overlay.classList.add('hidden');
  });

  window.addEventListener('drop', async (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    clearTimeout(idleTimer);
    overlay.classList.add('hidden');
    const files = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []);
    const paths = [];
    for (const f of files) {
      let p = '';
      try { p = api.getPathForFile(f) || ''; } catch (err) { p = ''; }
      if (!p && f.path) p = f.path;
      if (p) paths.push(p);
    }
    await handleDroppedPaths(paths);
  });
}

/** 打开图片前先收尾：正在扫描就取消并等它结束，避免旧目录的结果串进来 */
async function ensureScanIdle() {
  if (!state.scanning) return;
  try { await cancelScan(); } catch (e) { /* 忽略 */ }
  const t0 = Date.now();
  while (state.scanning && Date.now() - t0 < 4000) {
    await new Promise((r) => setTimeout(r, 40));
  }
}

/** 拖入 / 右键打开 / 命令行传图：一律把「图片所在目录」设为当前目录，切到「仅当前目录」并扫描 */
async function handleDroppedPaths(paths) {
  if (!paths || !paths.length) return;
  let res = null;
  try { res = await api.resolveDrop(paths); } catch (e) { res = null; }
  if (!res) { toast(t('act.dropNone'), true); return; }

  const items = res.items || [];
  const folders = res.folders || [];

  if (!items.length) {
    if (folders.length) {
      const dir = folders[0];
      await ensureScanIdle();
      setMode('same');
      setDirLabel(dir);
      state.cfg.root = dir;
      state.cfg.recursive = false;
      await api.setConfig({ root: dir, recursive: false });
      toast(t('act.dropFolder', { d: dir }));
      startScan();
      return;
    }
    toast(t('act.dropNone'), true);
    return;
  }

  const first = items[0];
  const dir = first.dir || '';
  if (dir) {
    // 打开图片 = 切换工作目录到它所在的文件夹，用「仅当前目录」扫描，扫完定位到这张图
    await ensureScanIdle();
    setMode('same');
    setDirLabel(dir);
    state.cfg.root = dir;
    state.cfg.recursive = false;
    state.pendingSelect = first.path;
    await api.setConfig({ root: dir, recursive: false });
    toast(t('act.openFolderScan', { d: dir }));
    if (res.skipped) toast(t('act.dropSkip', { n: fmtCount(res.skipped) }), true);
    startScan();
    return;
  }

  // 兜底：实在拿不到目录信息时，退回到「临时图片池」
  state.dropPool = true;
  state.all = items.slice();
  state.filter = '';
  state.sortToken++;
  $('search').value = '';
  clearNodes();
  $('leftInner').innerHTML = '';
  $('leftInner').style.height = '0px';
  state.scanStats = { scanned: items.length, found: items.length, dirs: new Set(items.map((i) => i.dir)).size };
  refreshList();
  selectByPath(items[0].path, true);
  updatePinState();
  toast(t('act.dropOpened', { n: fmtCount(items.length) }));
  if (res.skipped) toast(t('act.dropSkip', { n: fmtCount(res.skipped) }), true);
}

function bindEvents() {
  $('btnPick').addEventListener('click', pickFolder);
  $('btnCancel').addEventListener('click', cancelScan);
  $('btnSettings').addEventListener('click', openSettings);
  // 目录标签：点击重新扫描当前目录
  $('dirLabel').addEventListener('click', () => {
    if (state.cfg.root && !state.scanning) startScan();
  });

  $('modeSeg').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn || state.scanning) return;
    setMode(btn.dataset.mode);
    const recursive = btn.dataset.mode === 'recursive';
    api.setConfig({ recursive });
    state.cfg.recursive = recursive;
    // 点任一模式即立刻扫描（有索引缓存则秒回，无变动不重新遍历）
    if (state.cfg.root) startScan();
    else updatePinState();
  });

  let searchTimer = 0;
  $('search').addEventListener('input', (e) => {
    const v = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.filter = v;
      state.sortToken++;
      refreshList();
      $('leftList').scrollTop = 0;
      renderList();
    }, 120);
  });

  $('sort').addEventListener('change', (e) => setSort(e.target.value));
  $('btnSortDir').addEventListener('click', toggleSortDir);

  $('thumbRange').addEventListener('input', (e) => { $('thumbRange').value = e.target.value; });
  $('thumbRange').addEventListener('change', async (e) => {
    const v = Number(e.target.value);
    state.cfg.thumbSize = v;
    await api.setConfig({ thumbSize: v });
    state.thumbMap.clear();
    state.thumbPending.clear();
    state.thumbQueue.length = 0;
    layoutList();
  });

  $('leftList').addEventListener('scroll', requestRender, { passive: true });

  // 预览控制
  $('btnPrev').addEventListener('click', () => stepSelection(-1));
  $('btnNext').addEventListener('click', () => stepSelection(1));
  $('btnAuto').addEventListener('click', autoFit);
  $('btnFit').addEventListener('click', fitToWindow);
  $('btnActual').addEventListener('click', actualSize);
  $('btnRotL').addEventListener('click', () => rotate(-90));
  $('btnRotR').addEventListener('click', () => rotate(90));
  $('btnMirror').addEventListener('click', toggleMirror);
  $('btnResetView').addEventListener('click', resetView);
  $('btnAnim').addEventListener('click', toggleAnim);
  $('btnCarousel').addEventListener('click', () => openCarousel(false));
  $('btnCarouselFull').addEventListener('click', () => openCarousel(true));
  $('btnFull').addEventListener('click', toggleWindowFullscreen);

  // 文件操作
  $('btnReveal').addEventListener('click', doReveal);
  $('btnCopyPath').addEventListener('click', doCopyPath);
  $('btnCopyImage').addEventListener('click', doCopyImage);
  $('btnDelete').addEventListener('click', doDelete);

  bindStage();
  bindPanels();

  // 轮播控件
  $('carPrev').addEventListener('click', () => stepCarousel(-1));
  $('carNext').addEventListener('click', () => stepCarousel(1));
  $('carPlay').addEventListener('click', () => toggleCarPlay());
  $('carExit').addEventListener('click', closeCarousel);
  $('carousel').addEventListener('mousemove', showCarBar);
  $('carInterval').addEventListener('change', async (e) => {
    const v = Number(e.target.value) || 3;
    state.car.interval = v;
    state.cfg.carousel.interval = v;
    await api.setConfig({ carousel: { interval: v, order: state.cfg.carousel.order } });
    if (state.car.playing) restartPlayTimer();
  });
  $('carOrder').addEventListener('change', async (e) => {
    const v = e.target.value === 'random' ? 'random' : 'sequential';
    state.car.order = v;
    state.cfg.carousel.order = v;
    await api.setConfig({ carousel: { interval: state.cfg.carousel.interval, order: v } });
  });

  // 设置弹窗
  $('btnCloseSettings').addEventListener('click', closeSettings);
  $('btnSetCancel').addEventListener('click', closeSettings);
  $('btnSetSave').addEventListener('click', saveSettings);
  $('btnSetReset').addEventListener('click', resetSettings);
  $('settingsMask').addEventListener('mousedown', (e) => {
    if (e.target === $('settingsMask')) closeSettings();
  });
  // 语言切换即时预览（保存时再落盘）
  $('setLanguage').addEventListener('change', () => {
    state.cfg.language = $('setLanguage').value;
    applyLanguage();
  });

  $('btnCacheOpen').addEventListener('click', () => api.cacheOpen());
  $('btnCachePick').addEventListener('click', async () => {
    const picked = await api.pickFolder();
    if (picked.cancelled) return;
    await api.cacheMkdir(picked.dir);
    const res = await api.setConfig({ cacheDir: picked.dir });
    state.cfg = res.config;
    state.cacheDir = res.cacheDir;
    state.thumbMap.clear();
    const stats = await api.cacheStats();
    $('setCacheDir').textContent = stats.dir;
    $('setCacheStats').textContent = t('set.cacheStat', { n: fmtCount(stats.count), s: fmtSize(stats.bytes) });
    toast(t('act.cacheDirUpdated'));
  });
  $('btnCacheClear').addEventListener('click', async () => {
    const res = await api.cacheClear();
    state.thumbMap.clear();
    const stats = await api.cacheStats();
    $('setCacheStats').textContent = t('set.cacheStat', { n: fmtCount(stats.count), s: fmtSize(stats.bytes) });
    toast(t('act.cacheCleared', { n: fmtCount(res.removed), i: fmtCount(res.indexRemoved || 0) }));
  });
  // 主题：选中即预览（保存时落盘）
  $('setTheme').addEventListener('change', onThemePick);
  // 外观滑杆：拖动即时预览
  for (const key of Object.keys(LOOK_IDS)) {
    $(LOOK_IDS[key]).addEventListener('input', () => previewLook(key));
  }
  $('btnLookTheme').addEventListener('click', followThemeLook);

  // 显示边距：输入即预览
  for (const key of Object.keys(PAD_IDS)) {
    $(PAD_IDS[key]).addEventListener('input', previewMargin);
    $(PAD_IDS[key]).addEventListener('change', () => {
      $(PAD_IDS[key]).value = String(readPadInput(PAD_IDS[key]));
      previewMargin();
    });
  }
  $('btnMarginZero').addEventListener('click', () => {
    for (const key of Object.keys(PAD_IDS)) $(PAD_IDS[key]).value = '0';
    previewMargin();
  });

  // 资源管理器右键菜单开关（即时写注册表，不参与设置页的保存/取消）
  $('setShellMenu').addEventListener('change', (e) => toggleShellMenu(!!e.target.checked));

  bindDrop();
  bindKeyboard();

  window.addEventListener('resize', rafThrottle(() => {
    measurePanels();
    layoutList();
    const p = state.preview;
    if (p.item && p.natW) {
      if (p.mode === 'auto') autoFit();
      else if (p.mode === 'fit') fitToWindow();
      else { computeFit(); clampPan(); applyTransform(); }
    }
  }));

  const ro = new ResizeObserver(rafThrottle(() => measurePanels()));
  ro.observe($('panelTop'));
  ro.observe($('panelBottom'));
}

/** 舞台交互：滚轮缩放、拖拽平移、双击切换 */
function bindStage() {
  const stage = $('stage');
  const p = state.preview;

  stage.addEventListener('wheel', (e) => {
    if (!p.item || !p.natW) return;
    e.preventDefault();
    const rect = stage.getBoundingClientRect();
    const cx = e.clientX - rect.left - rect.width / 2;
    const cy = e.clientY - rect.top - rect.height / 2;
    const old = p.scale;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const minScale = Math.max(0.02, Math.min(p.fit, 1) * 0.25);
    const next = Math.min(24, Math.max(minScale, old * factor));
    if (Math.abs(next - old) < 1e-6) return;
    p.panX = p.panX + (old - next) * ((cx - p.panX) / old);
    p.panY = p.panY + (old - next) * ((cy - p.panY) / old);
    p.scale = next;
    p.mode = 'manual';
    clampPan();
    applyTransform();
    poke(e);
  }, { passive: false });

  stage.addEventListener('mousedown', (e) => {
    if (!p.item || e.button !== 0) return;
    p.dragging = true;
    p.dragX = e.clientX - p.panX;
    p.dragY = e.clientY - p.panY;
    stage.classList.add('dragging');
  });

  window.addEventListener('mousemove', (e) => {
    if (p.dragging) {
      p.panX = e.clientX - p.dragX;
      p.panY = e.clientY - p.dragY;
      clampPan();
      applyTransform();
    }
  });

  window.addEventListener('mouseup', () => {
    if (!p.dragging) return;
    p.dragging = false;
    stage.classList.remove('dragging');
  });

  stage.addEventListener('dblclick', () => {
    if (!p.item) return;
    if (p.scale >= 1 - 1e-3) autoFit();
    else actualSize();
  });
}

/** 面板：鼠标/键盘活动触发滑出，静止自动收起 */
function bindPanels() {
  const onActivity = (e) => poke(e);
  document.addEventListener('mousemove', onActivity, { passive: true });
  document.addEventListener('mousedown', onActivity, { passive: true });
  document.addEventListener('wheel', onActivity, { passive: true });
  document.addEventListener('keydown', onActivity, { passive: true });

  // 指针在面板内时保持显示
  const panels = [$('panelTop'), $('panelBottom'), $('panelLeft')];
  panels.forEach((el) => {
    el.addEventListener('mouseenter', () => { state.ui.pointerInPanel = true; showPanels(true); });
    el.addEventListener('mouseleave', () => { state.ui.pointerInPanel = false; scheduleHide(); });
  });

  document.addEventListener('mouseleave', () => { state.ui.pointerInPanel = false; scheduleHide(); });
}

function bindKeyboard() {
  window.addEventListener('keydown', (e) => {
    const car = state.car;
    const tag = document.activeElement && document.activeElement.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if (car.open) {
      if (e.key === 'Escape') { e.preventDefault(); closeCarousel(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepCarousel(-1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); stepCarousel(1); return; }
      if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); toggleCarPlay(); return; }
      return;
    }

    if (e.key === 'Escape') {
      if (!$('settingsMask').classList.contains('hidden')) { e.preventDefault(); closeSettings(); return; }
      // 窗口全屏时 ESC 退出全屏（输入框里也生效）
      if (state.fullscreen) { e.preventDefault(); exitWindowFullscreen(); return; }
      return;
    }
    if (typing) return;

    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!state.preview.item) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { showPanels(true); }
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); stepSelection(-1); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); stepSelection(1); }
    else if (e.key === ' ') {
      if (state.preview.isAnim && !e.shiftKey) { e.preventDefault(); toggleAnim(); }
      else { e.preventDefault(); openCarousel(false); }
    }
    else if (e.key === 'f' || e.key === 'F') fitToWindow();
    else if (e.key === 'a' || e.key === 'A') autoFit();
    else if (e.key === '1') actualSize();
    else if (e.key === 'r' || e.key === 'R') rotate(90);
  });
}

/* ========================================================================== */
/* 启动                                                                       */
/* ========================================================================== */

// 调试 / 自动化测试入口
window.__app = {
  get state() { return state; },
  api,
  startScan,
  selectByPath,
  setSort,
  refreshList,
  rebuildDisplay,
  layoutList,
  openCarousel,
  closeCarousel,
  stepCarousel,
  toggleCarPlay,
  autoFit,
  fitToWindow,
  actualSize,
  rotate,
  clearPreview,
  showPanels,
  hidePanels,
  poke,
  measurePanels,
  applyUiConfig,
  applyPreviewBg,
  applyTheme,
  applyAppearance,
  THEMES,
  applyLanguage,
  toggleWindowFullscreen,
  exitWindowFullscreen,
  applyStageMargin,
  previewMargin,
  handleDroppedPaths,
  updateFullButton
};

init().catch((e) => {
  console.error(e);
  toast(t('act.initFailed', { e: (e && e.message) || String(e) }), true);
});
