'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const listeners = new Map();

function on(channel, handler) {
  const wrapped = (event, payload) => handler(payload);
  ipcRenderer.on(channel, wrapped);
  listeners.set(handler, { channel, wrapped });
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
    listeners.delete(handler);
  };
}

contextBridge.exposeInMainWorld('api', {
  /* 配置 */
  getConfig: () => ipcRenderer.invoke('cfg:get'),
  setConfig: (patch) => ipcRenderer.invoke('cfg:set', patch),
  appInfo: () => ipcRenderer.invoke('app:info'),

  /* 目录与扫描 */
  pickFolder: () => ipcRenderer.invoke('folder:pick'),
  startScan: (opts) => ipcRenderer.invoke('scan:start', opts),
  cancelScan: (id) => ipcRenderer.invoke('scan:cancel', id),
  onScanBatch: (h) => on('scan:batch', h),
  onScanProgress: (h) => on('scan:progress', h),
  onScanDone: (h) => on('scan:done', h),
  onScanDirError: (h) => on('scan:direrror', h),

  /* 缩略图 */
  thumbGet: (p) => ipcRenderer.invoke('thumb:get', p),
  thumbPut: (p) => ipcRenderer.invoke('thumb:put', p),
  thumbNative: (p) => ipcRenderer.invoke('thumb:native', p),
  previewNative: (p) => ipcRenderer.invoke('preview:native', p),

  /* 元信息 */
  getMeta: (p) => ipcRenderer.invoke('meta:get', { path: p }),
  metaDims: (paths) => ipcRenderer.invoke('meta:dims', paths),

  /* 缓存 */
  cacheStats: () => ipcRenderer.invoke('cache:stats'),
  cacheClear: () => ipcRenderer.invoke('cache:clear'),
  cacheMkdir: (dir) => ipcRenderer.invoke('cache:mkdir', dir),
  cacheOpen: () => ipcRenderer.invoke('cache:open'),

  /* 文件操作 */
  revealFile: (p) => ipcRenderer.invoke('file:reveal', p),
  copyPath: (p) => ipcRenderer.invoke('file:copyPath', p),
  copyImage: (p) => ipcRenderer.invoke('file:copyImage', p),
  deleteFile: (p) => ipcRenderer.invoke('file:delete', p),

  /* 拖入文件：Electron 33 起 File.path 已移除，必须走 webUtils */
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch (e) {
      return '';
    }
  },
  resolveDrop: (paths) => ipcRenderer.invoke('drop:resolve', paths),

  /* 窗口 */
  setFullScreen: (flag) => ipcRenderer.invoke('win:fullscreen', flag),
  setTitleBar: (opt) => ipcRenderer.invoke('win:titlebar', opt),
  windowState: () => ipcRenderer.invoke('win:state'),
  onFullScreenChange: (h) => on('win:fullscreen-changed', h),

  /* 菜单事件 */
  onMenu: (action, h) => on('menu:' + action, h),

  /* 资源管理器右键菜单 / 命令行打开 */
  shellStatus: () => ipcRenderer.invoke('shell:status'),
  shellSet: (enabled) => ipcRenderer.invoke('shell:set', enabled),
  openPending: () => ipcRenderer.invoke('open:pending'),
  onOpenPaths: (h) => on('open:paths', h)
});
