const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('plain', {
  // Game operations
  listGames: () => ipcRenderer.invoke('store:list'),
  getGames: () => ipcRenderer.invoke('get-games'),
  installGame: (game) => ipcRenderer.invoke('install-game', game),
  launchGame: (game) => ipcRenderer.invoke('launch-game', game),
  onDownloadProgress: (callback) => ipcRenderer.on('download-progress', (_event, value) => callback(value)),

  // Existing
  info: () => ipcRenderer.invoke('app:info'),
  getSettings: () => ipcRenderer.invoke('store:settings'),
  setSettings: (patch) => ipcRenderer.invoke('store:setSettings', patch),
  addGame: (input) => ipcRenderer.invoke('store:add', input),
  launch: (id) => ipcRenderer.invoke('app:launch', id),
  launchNinoGamesGame: (externalId) => ipcRenderer.invoke('ninogames:launchGame', externalId),
  listNinoGamesGames: () => ipcRenderer.invoke('ninogames:listGames'),
  pickFile: (opts) => ipcRenderer.invoke('app:pickFile', opts),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  fetchCatalog: (url) => ipcRenderer.invoke('catalog:fetch', url),
  fetchGameSources: (opts) => ipcRenderer.invoke('catalog:sourceLists', opts),
  importLocalManifest: (filePath) => ipcRenderer.invoke('catalog:importLocal', filePath),
  installCatalogEntry: (entry, destDir) => ipcRenderer.invoke('catalog:install', entry, destDir),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  checkNinoGames: () => ipcRenderer.invoke('ninogames:check'),
  downloadUpdate: (url, destDir, sha256) => ipcRenderer.invoke('update:download', url, destDir, sha256),
  power: (action) => ipcRenderer.invoke('system:power', action),

  // Events
  onGameEnded: (callback) => ipcRenderer.on('app:gameEnded', (_event, id) => callback(id)),
  onPartyState: (callback) => ipcRenderer.on('multiplayer:partyState', (_event, state) => callback(state)),
  onPartyEvent: (callback) => ipcRenderer.on('multiplayer:partyEvent', (_event, event) => callback(event)),
  onEasyTierProgress: (callback) => ipcRenderer.on('multiplayer:easytierProgress', (_event, progress) => callback(progress)),
  onMultiplayerGameEnded: (callback) => ipcRenderer.on('multiplayer:gameEnded', (_event, event) => callback(event)),
  onMultiplayerServerEnded: (callback) => ipcRenderer.on('multiplayer:serverEnded', (_event, event) => callback(event)),
  getMultiplayerMods: () => ipcRenderer.invoke('multiplayer:mods'),
  getPartyState: () => ipcRenderer.invoke('multiplayer:party:state'),
  installEasyTier: () => ipcRenderer.invoke('multiplayer:party:install'),
  hostParty: () => ipcRenderer.invoke('multiplayer:party:host'),
  joinParty: (code) => ipcRenderer.invoke('multiplayer:party:join', code),
  getPartyMembers: () => ipcRenderer.invoke('multiplayer:party:members'),
  leaveParty: () => ipcRenderer.invoke('multiplayer:party:leave'),
  launchMultiplayerGame: (modId) => ipcRenderer.invoke('multiplayer:game:launch', modId),
  hostMultiplayerGame: (input) => ipcRenderer.invoke('multiplayer:game:host', input),
  joinMultiplayerGame: (modId) => ipcRenderer.invoke('multiplayer:game:join', modId),
});
