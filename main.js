'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, nativeImage, protocol, net, Menu } = require('electron');
const path = require('path');
const fsp = require('fs/promises');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { readImageMeta } = require('./lib/imageMeta');
const i18n = require('./renderer/i18n.js');

/** 主进程取词 */
const tr = (key, params) => i18n.t(key, params);

/** 按当前语言重建菜单与窗口标题 */
function refreshShellText() {
  if (!mainWindow) return;
  buildMenu();
  try { mainWindow.setTitle(tr('app.title')); } catch (e) { /* ignore */ }
}

/* ------------------------------------------------------------------------- */
/* 常量与配置                                                                 */
/* ------------------------------------------------------------------------- */

const APP_ORIGIN = 'limg://local';
const DEFAULT_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.bmp', '.gif', '.webp', '.heic', '.avif', '.tiff', '.tif'];
const SKIP_NAMES = new Set(['thumbs.db', 'desktop.ini', '.ds_store', 'ehthumbs.db']);
const THUMB_LIMIT_PX = 1600; // 原生缩略兜底时的最大边长

/* 便携版：配置、缩略缓存、扫描索引都放在 exe 同级目录，整个文件夹可拷走
   数据目录名固定，不随产品改名变化；改名前的旧目录存在时继续沿用，设置不丢 */
const DATA_DIR_NAME = 'MoveseeImageBrowserData';
const LEGACY_DATA_DIR_NAME = 'LocalImageBrowserData';

if (process.env.PORTABLE_EXECUTABLE_DIR) {
  try {
    const base = process.env.PORTABLE_EXECUTABLE_DIR;
    const fsSync = require('fs');
    const next = path.join(base, DATA_DIR_NAME);
    const legacy = path.join(base, LEGACY_DATA_DIR_NAME);
    const target = !fsSync.existsSync(next) && fsSync.existsSync(legacy) ? legacy : next;
    app.setPath('userData', target);
  } catch (e) {
    console.error('[portable] userData 重定向失败', e);
  }
} else {
  // 安装版：显式固定配置目录，产品改名/换 productName 不会丢配置（旧目录存在则沿用）
  try {
    const fsSync = require('fs');
    const appData = app.getPath('appData');
    const next = path.join(appData, 'movesee-image-browser');
    const legacy = path.join(appData, 'local-image-browser');
    app.setPath('userData', (!fsSync.existsSync(next) && fsSync.existsSync(legacy)) ? legacy : next);
  } catch (e) {
    console.error('[userData] 固定配置目录失败', e);
  }
}

let mainWindow = null;
let config = null;
let configPath = null;
let cacheDir = null;
let saveTimer = null;
/** 启动时命令行带来的待打开文件，等渲染层来取 */
let pendingOpen = [];

function defaultConfig() {
  return {
    root: '',
    recursive: true,
    thumbSize: 104,
    theme: 'dark',
    previewBg: '',
    // 外观微调：null 表示跟随主题默认值
    appearance: { panelAlpha: null, blur: null, ctlAlpha: null, radius: null },
    extensions: DEFAULT_EXTENSIONS.slice(),
    cacheDir: '',
    carousel: { interval: 3, order: 'sequential' },
    ui: {
      autohide: 2000, effect: 'slide', duration: 240, scope: 'currentDir',
      margin: { top: 0, right: 0, bottom: 0, left: 0 }
    },
    language: 'en',
    lastSearch: '',
    // 安装版：是否在图片文件的资源管理器右键菜单里加「用本软件打开」
    shellMenu: true
  };
}

function normalizeConfig(raw) {
  const base = defaultConfig();
  const cfg = Object.assign(base, raw && typeof raw === 'object' ? raw : {});
  cfg.extensions = Array.isArray(cfg.extensions) && cfg.extensions.length
    ? cfg.extensions.map((e) => (String(e).startsWith('.') ? String(e) : '.' + String(e)).toLowerCase())
    : base.extensions;
  cfg.thumbSize = Math.min(180, Math.max(80, Number(cfg.thumbSize) || base.thumbSize));
  cfg.carousel = Object.assign({}, base.carousel, cfg.carousel || {});
  cfg.carousel.interval = Math.min(30, Math.max(1, Number(cfg.carousel.interval) || 3));
  cfg.carousel.order = cfg.carousel.order === 'random' ? 'random' : 'sequential';

  // 面板自动收起 / 滑动效果
  cfg.ui = Object.assign({}, base.ui, cfg.ui || {});
  const autohide = Number(cfg.ui.autohide);
  cfg.ui.autohide = Number.isFinite(autohide) ? Math.min(20000, Math.max(0, Math.round(autohide))) : base.ui.autohide;
  cfg.ui.effect = ['slide', 'fade', 'none'].includes(cfg.ui.effect) ? cfg.ui.effect : 'slide';
  const dur = Number(cfg.ui.duration);
  cfg.ui.duration = Number.isFinite(dur) ? Math.min(800, Math.max(80, Math.round(dur))) : base.ui.duration;
  cfg.ui.scope = cfg.ui.scope === 'subtree' ? 'subtree' : 'currentDir';
  // 图片显示边距（上下左右，px）
  const mg = Object.assign({}, base.ui.margin, cfg.ui.margin || {});
  const clampPad = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(240, Math.max(0, Math.round(n))) : 0;
  };
  cfg.ui.margin = { top: clampPad(mg.top), right: clampPad(mg.right), bottom: clampPad(mg.bottom), left: clampPad(mg.left) };

  // 主题 + 外观微调（透明度 / 磨砂 / 控件 / 圆角），null = 跟随主题
  cfg.theme = ['dark', 'light', 'night', 'graphite', 'moss', 'violet'].includes(cfg.theme) ? cfg.theme : 'dark';
  const clampOrNull = (v, min, max) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
  };
  const ap = Object.assign({}, base.appearance, cfg.appearance || {});
  cfg.appearance = {
    panelAlpha: clampOrNull(ap.panelAlpha, 0.30, 1),
    blur: clampOrNull(ap.blur, 0, 40),
    ctlAlpha: clampOrNull(ap.ctlAlpha, 0, 1),
    radius: clampOrNull(ap.radius, 0, 26)
  };
  cfg.language = ['auto', 'zh', 'en'].includes(cfg.language) ? cfg.language : 'en';
  cfg.shellMenu = cfg.shellMenu !== false;
  return cfg;
}

async function loadConfig() {
  configPath = path.join(app.getPath('userData'), 'config.json');
  try {
    const text = await fsp.readFile(configPath, 'utf8');
    config = normalizeConfig(JSON.parse(text));
  } catch (e) {
    config = normalizeConfig(null);
  }
  cacheDir = config.cacheDir ? config.cacheDir : path.join(app.getPath('userData'), 'thumbs');
  i18n.setLang(i18n.pickLang(config.language, app.getLocale()));
  try {
    await fsp.mkdir(cacheDir, { recursive: true });
  } catch (e) {
    cacheDir = path.join(app.getPath('userData'), 'thumbs');
    await fsp.mkdir(cacheDir, { recursive: true }).catch(() => {});
  }
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try {
      await fsp.writeFile(configPath, JSON.stringify(config, null, 2), 'utf8');
    } catch (e) {
      console.error('[config] 保存失败', e);
    }
  }, 250);
}

async function saveConfigNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try {
    await fsp.writeFile(configPath, JSON.stringify(config, null, 2), 'utf8');
  } catch (e) {
    console.error('[config] 保存失败', e);
  }
}

/* ------------------------------------------------------------------------- */
/* 自定义协议：limg://local                                                   */
/* 页面和图片都从该协议加载，保持同源，缩略图 canvas 不会被污染             */
/* ------------------------------------------------------------------------- */

protocol.registerSchemesAsPrivileged([
  { scheme: 'limg', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

function toFileUrl(absPath) {
  return APP_ORIGIN + '/f/' + Buffer.from(absPath, 'utf8').toString('base64url');
}

function toCacheUrl(fileName) {
  return APP_ORIGIN + '/c/' + encodeURIComponent(fileName);
}

async function serveFile(request, filePath) {
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) throw new Error('not a file');
    return net.fetch(pathToFileURL(filePath).toString());
  } catch (e) {
    return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

async function handleProtocol(request) {
  let url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return new Response('Bad Request', { status: 400 });
  }
  if (url.host !== 'local') return new Response('Forbidden', { status: 403 });
  const parts = url.pathname.split('/').filter(Boolean);

  if (parts[0] === 'f' && parts[1]) {
    let abs;
    try {
      abs = Buffer.from(parts[1], 'base64url').toString('utf8');
    } catch (e) {
      return new Response('Bad Path', { status: 400 });
    }
    return serveFile(request, abs);
  }

  if (parts[0] === 'c' && parts[1]) {
    const name = decodeURIComponent(parts[1]);
    if (name.includes('/') || name.includes('\\')) return new Response('Bad Path', { status: 400 });
    return serveFile(request, path.join(cacheDir, name));
  }

  const rel = parts.length ? parts.join('/') : 'index.html';
  return serveFile(request, path.join(__dirname, 'renderer', rel));
}

/* ------------------------------------------------------------------------- */
/* 资源管理器右键菜单（Windows，仅安装版）                                     */
/* ------------------------------------------------------------------------- */

const SHELL_VERB = 'MoveseeImageBrowser';
const SHELL_MENU_EXTS = ['.jpg', '.jpeg', '.png', '.bmp', '.gif', '.webp', '.heic', '.avif', '.tiff', '.tif'];

/** 便携版 exe 路径会随解压目录变化，注册了也没意义：只给安装版做 */
function shellMenuSupported() {
  return process.platform === 'win32' && app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR;
}

function shellMenuLabel() {
  return i18n.getLang() === 'zh'
    ? '用 Movesee Image Browser 打开'
    : 'Open with Movesee Image Browser';
}

function shellKeyPath(ext) {
  return `HKCU\\Software\\Classes\\SystemFileAssociations\\${ext}\\shell\\${SHELL_VERB}`;
}

function runReg(args) {
  return new Promise((resolve) => {
    require('child_process').execFile('reg.exe', args, { windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || '').trim(), err: String(stderr || (err && err.message) || '').trim() });
    });
  });
}

/** 用 .reg 文件导入，避免 reg.exe 命令行里对引号的反复转义 */
function shellRegText() {
  const exe = process.execPath;
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const lines = ['Windows Registry Editor Version 5.00', ''];
  for (const ext of SHELL_MENU_EXTS) {
    const base = `HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations\\${ext}\\shell\\${SHELL_VERB}`;
    lines.push(`[${base}]`);
    lines.push(`@="${esc(shellMenuLabel())}"`);
    lines.push(`"Icon"="${esc(exe)},0"`);
    lines.push('');
    lines.push(`[${base}\\command]`);
    lines.push(`@="${esc('"' + exe + '" "%1"')}"`);
    lines.push('');
  }
  return lines.join('\r\n');
}

async function registerShellMenu() {
  if (!shellMenuSupported()) return { ok: false, reason: 'unsupported' };
  const tmp = path.join(app.getPath('temp'), 'movesee-shell-menu.reg');
  try {
    const body = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(shellRegText(), 'utf16le')]);
    await fsp.writeFile(tmp, body);
    const r = await runReg(['import', tmp]);
    await fsp.unlink(tmp).catch(() => {});
    return { ok: r.ok, error: r.ok ? undefined : r.err };
  } catch (e) {
    await fsp.unlink(tmp).catch(() => {});
    return { ok: false, error: String(e && e.message || e) };
  }
}

async function unregisterShellMenu() {
  if (process.platform !== 'win32') return { ok: false, reason: 'unsupported' };
  let ok = true;
  for (const ext of SHELL_MENU_EXTS) {
    const r = await runReg(['delete', shellKeyPath(ext), '/f']);
    // 键本就不存在（reg 报“找不到”）也算成功
    if (!r.ok && !/找不到|unable to find|nicht gefunden/i.test(r.err + r.out)) ok = false;
  }
  return { ok };
}

async function shellMenuState() {
  const supported = shellMenuSupported();
  if (!supported) return { supported: false, enabled: false, label: shellMenuLabel() };
  const r = await runReg(['query', shellKeyPath('.jpg'), '/v', 'Icon']);
  const enabled = r.ok && /Icon/i.test(r.out);
  return { supported: true, enabled, label: shellMenuLabel(), exe: process.execPath };
}

/* 从命令行参数里挑出可打开的图片 / 目录（右键菜单、拖到 exe 上、命令行启动都走这里） */
function pickOpenablePaths(argv) {
  if (!app.isPackaged) return []; // 开发态 argv 里有项目路径，不能当文件打开
  const exts = new Set((config && config.extensions) || DEFAULT_EXTENSIONS);
  const out = [];
  for (const raw of argv || []) {
    if (!raw || raw.startsWith('-') || raw.startsWith('--')) continue;
    const p = path.resolve(raw);
    if (path.dirname(p) === p) continue;
    const ext = path.extname(p).toLowerCase();
    if (exts.has(ext)) { out.push(p); continue; }
    try {
      if (require('fs').statSync(p).isDirectory()) out.push(p);
    } catch (e) { /* 忽略不存在的参数 */ }
  }
  return out;
}

/* ------------------------------------------------------------------------- */
/* 窗口                                                                       */
/* ------------------------------------------------------------------------- */

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#0a1120',
    title: tr('app.title'),
    show: false,
    autoHideMenuBar: true,
    // 自绘标题栏：隐藏系统白底标题条，只保留右侧窗口按钮（颜色随主题）
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0a1120', symbolColor: '#cfdcf5', height: 34 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });

  // 显示窗口：不能只依赖 ready-to-show（部分机器/显卡组合下首帧信号不来，
  // 窗口会一直隐藏，表现为「双击没反应」）。三条路任意一条先到就显示。
  const reveal = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isVisible()) return;
    mainWindow.show();
    mainWindow.focus();
  };
  mainWindow.once('ready-to-show', reveal);
  mainWindow.webContents.once('did-finish-load', () => setTimeout(reveal, 60));
  setTimeout(reveal, 1200);
  mainWindow.loadURL(APP_ORIGIN + '/index.html');
  mainWindow.on('close', () => console.error('[window] close'));
  mainWindow.webContents.on('render-process-gone', (event, details) => {
    console.error('[render-process-gone]', details.reason, details.exitCode);
  });
  mainWindow.on('closed', () => { mainWindow = null; console.error('[window] closed'); });
  mainWindow.on('enter-full-screen', () => emit('win:fullscreen-changed', { fullscreen: true }));
  mainWindow.on('leave-full-screen', () => emit('win:fullscreen-changed', { fullscreen: false }));
}

function buildMenu() {
  const template = [
    {
      label: tr('menu.file'),
      submenu: [
        { label: tr('menu.open'), accelerator: 'Ctrl+O', click: () => mainWindow && mainWindow.webContents.send('menu:pick-folder') },
        { type: 'separator' },
        { label: tr('menu.settings'), accelerator: 'Ctrl+,', click: () => mainWindow && mainWindow.webContents.send('menu:settings') },
        { type: 'separator' },
        { role: 'quit', label: tr('menu.quit') }
      ]
    },
    {
      label: tr('menu.view'),
      submenu: [
        { role: 'reload', label: tr('menu.reload') },
        { role: 'toggleDevTools', label: tr('menu.devtools') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: tr('menu.fullscreen') },
        { type: 'separator' },
        { role: 'zoomIn', label: tr('menu.zoomIn') },
        { role: 'zoomOut', label: tr('menu.zoomOut') },
        { role: 'resetZoom', label: tr('menu.zoomReset') }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ------------------------------------------------------------------------- */
/* 扫描                                                                       */
/* ------------------------------------------------------------------------- */

const scans = new Map();
let scanSeq = 0;

function emit(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

async function runScan({ root, recursive, extensions }) {
  const id = ++scanSeq;
  const exts = new Set((extensions || DEFAULT_EXTENSIONS).map((e) => (e.startsWith('.') ? e : '.' + e).toLowerCase()));
  const state = { id, cancelled: false, scanned: 0, found: 0, dirs: 0 };
  scans.set(id, state);

  const started = Date.now();
  const collected = [];   // 本次扫描结果，用于写扫描索引缓存
  const dirStamps = [];   // 目录 + mtime，用于下次快速校验
  (async () => {
    const stack = [root];
    let batch = [];
    let lastFlush = Date.now();
    let lastProgress = 0;

    const flush = (force) => {
      const now = Date.now();
      if (batch.length && (force || batch.length >= 200 || now - lastFlush > 160)) {
        emit('scan:batch', { id, items: batch });
        batch = [];
        lastFlush = now;
      }
      if (now - lastProgress > 260 || force) {
        emit('scan:progress', { id, scanned: state.scanned, found: state.found, dirs: state.dirs });
        lastProgress = now;
      }
    };

    while (stack.length && !state.cancelled) {
      const dir = stack.pop();
      state.dirs++;
      let entries;
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch (e) {
        emit('scan:direrror', { id, dir, message: e.code || e.message });
        continue;
      }
      // 目录 mtime 作为"有没有增删文件"的快速指纹
      const dst = await fsp.stat(dir).catch(() => null);
      dirStamps.push({ path: dir, mtime: dst ? dst.mtimeMs : null });
      for (const ent of entries) {
        if (state.cancelled) break;
        state.scanned++;
        const name = ent.name;
        if (ent.isSymbolicLink()) continue;
        if (ent.isDirectory()) {
          if (!name.startsWith('.') && !SKIP_NAMES.has(name.toLowerCase()) && recursive) stack.push(path.join(dir, name));
          continue;
        }
        if (!ent.isFile()) continue;
        if (name.startsWith('.') || SKIP_NAMES.has(name.toLowerCase())) continue;
        const ext = path.extname(name).toLowerCase();
        if (!exts.has(ext)) continue;
        const full = path.join(dir, name);
        let stat;
        try {
          stat = await fsp.stat(full);
        } catch (e) {
          continue;
        }
        state.found++;
        const item = {
          path: full,
          name,
          dir,
          size: stat.size,
          mtime: stat.mtimeMs,
          ext,
          url: toFileUrl(full)
        };
        collected.push({ path: full, name, dir, size: item.size, mtime: item.mtime, ext });
        batch.push(item);
        flush(false);
      }
      flush(false);
    }

    flush(true);
    const elapsed = Date.now() - started;
    emit('scan:done', {
      id,
      cancelled: state.cancelled,
      scanned: state.scanned,
      found: state.found,
      dirs: state.dirs,
      elapsed
    });
    scans.delete(id);

    // 完整扫完（未取消、无错）才落盘索引，供下次秒开
    if (!state.cancelled) {
      saveScanIndex({ root, recursive: !!recursive, exts: Array.from(exts), files: collected, dirs: dirStamps, elapsed })
        .catch(() => {});
    }
  })().catch((e) => {
    emit('scan:done', { id, cancelled: false, error: String(e && e.message || e), scanned: state.scanned, found: state.found, dirs: state.dirs, elapsed: Date.now() - started });
    scans.delete(id);
  });

  return { id, root, recursive, extensions: Array.from(exts) };
}

/* ------------------------------------------------------------------------- */
/* 扫描索引缓存（目录/文件未变动则直接复用，不再读盘遍历）                        */
/* ------------------------------------------------------------------------- */

const SCAN_CACHE_VERSION = 1;

function scanIndexDir() {
  return path.join(app.getPath('userData'), 'scan-index');
}

function scanCacheKey(root, recursive, exts) {
  const norm = String(root).replace(/\//g, '\\').toLowerCase();
  const sig = `${SCAN_CACHE_VERSION}|${norm}|${recursive ? 1 : 0}|${exts.slice().sort().join(',')}`;
  return crypto.createHash('sha1').update(sig).digest('hex');
}

async function saveScanIndex({ root, recursive, exts, files, dirs, elapsed }) {
  const dir = scanIndexDir();
  await fsp.mkdir(dir, { recursive: true });
  const payload = {
    v: SCAN_CACHE_VERSION,
    root,
    recursive: !!recursive,
    exts,
    savedAt: Date.now(),
    elapsed: elapsed || 0,
    files,
    dirs
  };
  const target = path.join(dir, scanCacheKey(root, recursive, exts) + '.json');
  const tmp = target + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(payload), 'utf8');
  await fsp.rename(tmp, target);
}

/** 并发受限的 map */
async function mapLimit(list, limit, fn) {
  let i = 0;
  const workers = new Array(Math.min(limit, list.length || 1)).fill(0).map(async () => {
    while (i < list.length) {
      const idx = i++;
      await fn(list[idx], idx);
    }
  });
  await Promise.all(workers);
}

/**
 * 命中缓存的条件：目录 mtime 未变（没有增删/改名），且每个图片文件 size + mtime 未变。
 * 任一不符即返回 null，走真正的扫描。
 */
async function tryCachedScan({ root, recursive, exts }) {
  const started = Date.now();
  const file = path.join(scanIndexDir(), scanCacheKey(root, recursive, exts) + '.json');
  let data;
  try {
    data = JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch (e) {
    return null;
  }
  if (!data || data.v !== SCAN_CACHE_VERSION) return null;
  if (data.root !== root || !!data.recursive !== !!recursive) return null;
  if (!Array.isArray(data.files) || !Array.isArray(data.dirs)) return null;

  // 1) 目录指纹：任一目录 mtime 变化 → 说明有增删，直接失效
  let dirOk = true;
  await mapLimit(data.dirs, 16, async (d) => {
    if (!dirOk) return;
    const st = await fsp.stat(d.path).catch(() => null);
    if (!st || !st.isDirectory()) { dirOk = false; return; }
    if (d.mtime !== null && Math.abs(st.mtimeMs - d.mtime) > 1) dirOk = false;
  });
  if (!dirOk) return null;

  // 2) 文件指纹：size / mtime 变化（含同名覆盖、内容改动）→ 失效
  let fileOk = true;
  await mapLimit(data.files, 32, async (f) => {
    if (!fileOk) return;
    const st = await fsp.stat(f.path).catch(() => null);
    if (!st || !st.isFile()) { fileOk = false; return; }
    if (st.size !== f.size || Math.abs(st.mtimeMs - f.mtime) > 1) fileOk = false;
  });
  if (!fileOk) return null;

  return {
    items: data.files.map((f) => ({
      path: f.path,
      name: f.name,
      dir: f.dir,
      size: f.size,
      mtime: f.mtime,
      ext: f.ext,
      url: toFileUrl(f.path)
    })),
    scanned: data.files.length,
    dirs: data.dirs.length,
    elapsed: Date.now() - started,
    savedAt: data.savedAt || 0,
    lastElapsed: data.elapsed || 0
  };
}

/* ------------------------------------------------------------------------- */
/* 缩略图缓存                                                                 */
/* ------------------------------------------------------------------------- */

function thumbKey(filePath, sizePx, mtime) {
  return crypto.createHash('sha1').update(`${filePath}|${mtime}|${sizePx}`).digest('hex') + '.webp';
}

const CACHE_EXT = ['.webp', '.jpg'];

async function fileExists(p) {
  try {
    const st = await fsp.stat(p);
    return st.isFile() && st.size > 0;
  } catch (e) {
    return false;
  }
}

/* ------------------------------------------------------------------------- */
/* IPC                                                                        */
/* ------------------------------------------------------------------------- */

function registerIpc() {
  ipcMain.handle('cfg:get', () => ({ config, cacheDir, appVersion: app.getVersion(), platform: process.platform }));

  ipcMain.handle('cfg:set', (event, patch) => {
    config = normalizeConfig(Object.assign({}, config, patch || {}));
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'cacheDir')) {
      cacheDir = config.cacheDir ? config.cacheDir : path.join(app.getPath('userData'), 'thumbs');
      fsp.mkdir(cacheDir, { recursive: true }).catch(() => {});
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'language')) {
      i18n.setLang(i18n.pickLang(config.language, app.getLocale()));
      refreshShellText();
      // 右键菜单文案随界面语言走：重写一次注册表
      if (config.shellMenu !== false) registerShellMenu();
    }
    scheduleSave();
    return { config, cacheDir };
  });

  ipcMain.handle('folder:pick', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: tr('dlg.pickTitle'),
      properties: ['openDirectory'],
      defaultPath: config.root || undefined
    });
    if (res.canceled || !res.filePaths.length) return { cancelled: true };
    return { cancelled: false, dir: res.filePaths[0] };
  });

  ipcMain.handle('scan:start', async (event, opts) => {
    const root = (opts && opts.root) || config.root;
    if (!root) return { error: tr('scanMain.needDir') };
    try {
      const st = await fsp.stat(root);
      if (!st.isDirectory()) return { error: tr('scanMain.notDir') };
    } catch (e) {
      return { error: tr('scanMain.badDir', { e: e.code || e.message }) };
    }
    const recursive = !!(opts && opts.recursive);
    const extensions = (opts && opts.extensions) || config.extensions;
    const exts = Array.from(new Set((extensions || DEFAULT_EXTENSIONS).map((e) => (e.startsWith('.') ? e : '.' + e).toLowerCase())));

    // 先用扫描索引：目录与文件都没变动 → 立即返回，不重新遍历
    if (!(opts && opts.force)) {
      const cached = await tryCachedScan({ root, recursive, exts }).catch(() => null);
      if (cached) {
        const stamp = cached.savedAt ? new Date(cached.savedAt).toLocaleString() : '';
        return {
          cached: true,
          items: cached.items,
          scanned: cached.scanned,
          found: cached.items.length,
          dirs: cached.dirs,
          elapsed: cached.elapsed,
          lastElapsed: cached.lastElapsed,
          savedAt: cached.savedAt,
          savedAtText: stamp
        };
      }
    }

    // 只保留最新一次扫描
    for (const s of scans.values()) s.cancelled = true;
    return runScan({ root, recursive, extensions: exts });
  });

  ipcMain.handle('scan:cancel', (event, id) => {
    const s = scans.get(Number(id));
    if (s) s.cancelled = true;
    return { ok: !!s };
  });

  ipcMain.handle('thumb:get', async (event, { path: p, mtime, size }) => {
    const name = thumbKey(p, size, mtime);
    const full = path.join(cacheDir, name);
    if (await fileExists(full)) return { url: toCacheUrl(name), cached: true };
    return { url: null, cached: false };
  });

  ipcMain.handle('thumb:put', async (event, payload) => {
    const { path: p, mtime, size, buffer } = payload || {};
    if (!p || !buffer) return { url: null };
    const name = thumbKey(p, size, mtime);
    try {
      await fsp.writeFile(path.join(cacheDir, name), Buffer.from(buffer));
      return { url: toCacheUrl(name), cached: true };
    } catch (e) {
      return { url: null, error: String(e.message || e) };
    }
  });

  // 渲染进程无法解码的格式（如 heic / tiff）用系统解码兜底
  ipcMain.handle('thumb:native', async (event, { path: p, size, mtime }) => {
    let img;
    try {
      img = nativeImage.createFromPath(p);
    } catch (e) {
      return { url: null };
    }
    if (!img || img.isEmpty()) return { url: null, unsupported: true };
    const dim = img.getSize();
    const scale = Math.min(1, size / Math.max(dim.width, dim.height));
    let out = img;
    if (scale < 1) out = img.resize({ width: Math.round(dim.width * scale), height: Math.round(dim.height * scale), quality: 'good' });
    const jpg = out.toJPEG(82);
    if (!jpg || !jpg.length) return { url: null, unsupported: true };
    const name = thumbKey(p, size, mtime);
    try {
      await fsp.writeFile(path.join(cacheDir, name), jpg);
    } catch (e) { /* 缓存写入失败不影响显示 */ }
    return { url: 'data:image/jpeg;base64,' + jpg.toString('base64'), dataUrl: true, width: dim.width, height: dim.height };
  });

  // 预览兜底（同样针对渲染引擎不支持的格式）
  ipcMain.handle('preview:native', async (event, { path: p }) => {
    let img;
    try {
      img = nativeImage.createFromPath(p);
    } catch (e) {
      return { url: null };
    }
    if (!img || img.isEmpty()) return { url: null, unsupported: true };
    const dim = img.getSize();
    const scale = Math.min(1, THUMB_LIMIT_PX / Math.max(dim.width, dim.height));
    const out = scale < 1 ? img.resize({ width: Math.round(dim.width * scale), height: Math.round(dim.height * scale), quality: 'good' }) : img;
    return { url: 'data:image/jpeg;base64,' + out.toJPEG(88).toString('base64'), width: dim.width, height: dim.height };
  });

  ipcMain.handle('meta:get', async (event, { path: p }) => {
    if (!p) return { error: 'no path' };
    const result = { path: p, name: path.basename(p) };
    try {
      const st = await fsp.stat(p);
      result.size = st.size;
      result.mtime = st.mtimeMs;
    } catch (e) {
      result.error = tr('meta.statFailed', { e: e.code || e.message });
      return result;
    }
    Object.assign(result, await readImageMeta(p));
    if (!result.width || !result.height) {
      try {
        const img = nativeImage.createFromPath(p);
        if (img && !img.isEmpty()) {
          const dim = img.getSize();
          result.width = dim.width;
          result.height = dim.height;
        }
      } catch (e) { /* ignore */ }
    }
    try {
      const exifr = require('exifr');
      const exif = await exifr.parse(p, {
        pick: ['Make', 'Model', 'LensModel', 'DateTimeOriginal', 'CreateDate', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength', 'Orientation'],
        translateValues: true,
        reviveValues: true
      });
      if (exif) result.exif = sanitizeExif(exif);
    } catch (e) { /* 无 EXIF 或解析失败，属正常情况 */ }
    return result;
  });

  // 只读文件头的宽高批量查询（用于按分辨率排序）
  ipcMain.handle('meta:dims', async (event, paths) => {
    if (!Array.isArray(paths)) return [];
    const out = [];
    for (const p of paths.slice(0, 200)) {
      const m = await readImageMeta(p).catch(() => ({ width: null, height: null }));
      out.push({ path: p, width: m.width, height: m.height });
    }
    return out;
  });

  ipcMain.handle('cache:stats', async () => {
    let count = 0;
    let bytes = 0;
    try {
      const names = await fsp.readdir(cacheDir);
      for (const n of names) {
        if (!CACHE_EXT.some((ext) => n.endsWith(ext))) continue;
        try {
          const st = await fsp.stat(path.join(cacheDir, n));
          count++;
          bytes += st.size;
        } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
    return { count, bytes, dir: cacheDir };
  });

  ipcMain.handle('cache:clear', async () => {
    let removed = 0;
    try {
      const names = await fsp.readdir(cacheDir);
      for (const n of names) {
        if (!CACHE_EXT.some((ext) => n.endsWith(ext))) continue;
        try {
          await fsp.unlink(path.join(cacheDir, n));
          removed++;
        } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
    // 扫描索引一并清掉，下次必定重新遍历目录
    let indexRemoved = 0;
    try {
      const names = await fsp.readdir(scanIndexDir());
      for (const n of names) {
        if (!n.endsWith('.json')) continue;
        try {
          await fsp.unlink(path.join(scanIndexDir(), n));
          indexRemoved++;
        } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
    return { removed, indexRemoved, dir: cacheDir };
  });

  ipcMain.handle('cache:mkdir', async (event, dirPath) => {
    try {
      await fsp.mkdir(dirPath, { recursive: true });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('cache:open', async () => {
    shell.showItemInFolder(cacheDir);
    return { ok: true };
  });

  ipcMain.handle('file:reveal', (event, p) => {
    if (!p) return { ok: false };
    shell.showItemInFolder(p);
    return { ok: true };
  });

  ipcMain.handle('file:copyPath', (event, p) => {
    clipboard.writeText(p || '');
    return { ok: true };
  });

  ipcMain.handle('file:copyImage', (event, p) => {
    try {
      const img = nativeImage.createFromPath(p);
      if (!img || img.isEmpty()) return { ok: false, error: tr('act.copyUnsupported') };
      clipboard.writeImage(img);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });

  ipcMain.handle('file:delete', async (event, p) => {
    if (!p) return { ok: false };
    const res = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: [tr('dlg.cancel'), tr('dlg.deleteOk')],
      defaultId: 0,
      cancelId: 0,
      title: tr('dlg.deleteTitle'),
      message: tr('dlg.deleteMsg'),
      detail: tr('dlg.deleteDetail', { name: path.basename(p) }),
      noLink: true
    });
    if (res.response !== 1) return { ok: false, cancelled: true };
    try {
      await shell.trashItem(p);
      return { ok: true };
    } catch (e) {
      try {
        await fsp.unlink(p);
        return { ok: true, permanent: true };
      } catch (e2) {
        return { ok: false, error: tr('act.deleteFailedX', { e: e2.code || e2.message }) };
      }
    }
  });

  /* 拖入文件 / 文件夹：把绝对路径换成图片池条目（含 limg:// 地址与文件信息） */
  ipcMain.handle('drop:resolve', async (event, paths) => {
    const list = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string' && p.trim()) : [];
    const exts = new Set(config.extensions || DEFAULT_EXTENSIONS);
    const items = [];
    const folders = [];
    let skipped = 0;
    for (const p of list.slice(0, 3000)) {
      try {
        const st = await fsp.stat(p);
        if (st.isDirectory()) { folders.push(p); continue; }
        const ext = path.extname(p).toLowerCase();
        if (!exts.has(ext)) { skipped += 1; continue; }
        items.push({
          path: p, name: path.basename(p), dir: path.dirname(p),
          size: st.size, mtime: st.mtimeMs, ext, url: toFileUrl(p)
        });
      } catch (e) {
        skipped += 1;
      }
    }
    return { items, folders, skipped };
  });

  ipcMain.handle('win:fullscreen', (event, flag) => {
    if (mainWindow) mainWindow.setFullScreen(!!flag);
    return { ok: true, fullscreen: !!(mainWindow && mainWindow.isFullScreen()) };
  });

  ipcMain.handle('win:state', () => ({ fullscreen: !!(mainWindow && mainWindow.isFullScreen()) }));

  /* 自绘标题栏配色（随主题切换） */
  ipcMain.handle('win:titlebar', (event, opt) => {
    if (!mainWindow) return { ok: false };
    const cfg = opt && typeof opt === 'object' ? opt : {};
    try {
      if (typeof mainWindow.setTitleBarOverlay === 'function') {
        mainWindow.setTitleBarOverlay({
          color: /^#[0-9a-f]{6}$/i.test(cfg.color || '') ? cfg.color : '#0a1120',
          symbolColor: /^#[0-9a-f]{6}$/i.test(cfg.symbolColor || '') ? cfg.symbolColor : '#cfdcf5',
          height: 34
        });
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message || e) };
    }
  });

  /* 资源管理器右键菜单 */
  ipcMain.handle('shell:status', () => shellMenuState());

  /* 启动时命令行带来的文件（右键「用 Movesee 打开」/ 拖到 exe 图标上），渲染层就绪后主动取一次 */
  ipcMain.handle('open:pending', () => {
    const list = pendingOpen;
    pendingOpen = [];
    return list;
  });

  ipcMain.handle('shell:set', async (event, enabled) => {
    const on = !!enabled;
    const res = on ? await registerShellMenu() : await unregisterShellMenu();
    if (res.ok) {
      config.shellMenu = on;
      scheduleSave();
    }
    const st = await shellMenuState();
    return Object.assign({ ok: !!res.ok, error: res.error }, st);
  });

  ipcMain.handle('app:info', () => ({
    userData: app.getPath('userData'),
    configPath,
    cacheDir,
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome
  }));
}

function sanitizeExif(exif) {
  const out = {};
  const pick = ['Make', 'Model', 'LensModel', 'DateTimeOriginal', 'CreateDate', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength', 'Orientation'];
  for (const k of pick) {
    if (exif[k] === undefined || exif[k] === null || exif[k] === '') continue;
    let v = exif[k];
    if (v instanceof Date) {
      if (isNaN(v.getTime())) continue;
      v = formatDate(v);
    } else if (typeof v === 'number') {
      v = Number(v.toFixed(4));
    } else if (typeof v === 'object') {
      v = String(v);
    }
    out[k] = v;
  }
  return out;
}

function formatDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/* ------------------------------------------------------------------------- */
/* 生命周期                                                                   */
/* ------------------------------------------------------------------------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (event, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      const paths = pickOpenablePaths(argv);
      if (paths.length) mainWindow.webContents.send('open:paths', paths);
    }
  });

  app.whenReady().then(async () => {
    await loadConfig();
    pendingOpen = pickOpenablePaths(process.argv.slice(1));
    protocol.handle('limg', handleProtocol);
    registerIpc();
    buildMenu();
    createWindow();
    // 安装版：默认在图片右键菜单里挂上「用 Movesee Image Browser 打开」
    if (config.shellMenu !== false) registerShellMenu();
  });

  app.on('child-process-gone', (event, details) => {
    console.error('[child-process-gone]', details.type, details.reason, details.exitCode);
  });

  app.on('window-all-closed', () => {
    console.error('[app] window-all-closed -> quit');
    app.quit();
  });

  app.on('before-quit', () => {
    if (config) saveConfigNow();
  });
}
