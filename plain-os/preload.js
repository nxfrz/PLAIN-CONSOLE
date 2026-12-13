const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getGames: () => ipcRenderer.invoke('get-games'),
  installGame: (game) => ipcRenderer.invoke('install-game', game),
  launchGame: (game) => ipcRenderer.invoke('launch-game', game),
  onDownloadProgress: (callback) => ipcRenderer.on('download-progress', (_event, value) => callback(value)),

  launch: (id) => ipcRenderer.invoke('app:launch', id),
  pickFile: (opts) => ipcRenderer.invoke('app:pickFile', opts),
  getVersion: () => ipcRenderer.invoke('app:version'),
  getInfo: () => ipcRenderer.invoke('app:info'),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),

  store: {
    list: () => ipcRenderer.invoke('store:list'),
    get: (id) => ipcRenderer.invoke('store:get', id),
    add: (input) => ipcRenderer.invoke('store:add', input),
    update: (id, patch) => ipcRenderer.invoke('store:update', id, patch),
    remove: (id) => ipcRenderer.invoke('store:remove', id),
    recordPlay: (id) => ipcRenderer.invoke('store:recordPlay', id),
    settings: () => ipcRenderer.invoke('store:settings'),
    setSettings: (patch) => ipcRenderer.invoke('store:setSettings', patch),
  },

  catalog: {
    fetch: (url) => ipcRenderer.invoke('catalog:fetch', url),
    sourceLists: (opts) => ipcRenderer.invoke('catalog:sourceLists', opts),
    importLocal: (path) => ipcRenderer.invoke('catalog:importLocal', path),
    install: (entry, destDir) => ipcRenderer.invoke('catalog:install', entry, destDir),
  },

  update: {
    check: () => ipcRenderer.invoke('update:check'),
    download: (url, dest, sha) => ipcRenderer.invoke('update:download', url, dest, sha),
  },

  power: (action) => ipcRenderer.invoke('system:power', action),
});
