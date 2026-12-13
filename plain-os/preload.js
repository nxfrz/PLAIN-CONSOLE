'use strict';

/**
 * preload.js — pont contextBridge exposé au rendu.
 * Aucun accès Node direct dans le rendu (contextIsolation actif).
 */

const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('plain', {
  // Bibliothèque / réglages
  listGames: () => invoke('store:list'),
  getGame: (id) => invoke('store:get', id),
  addGame: (input) => invoke('store:add', input),
  updateGame: (id, patch) => invoke('store:update', id, patch),
  removeGame: (id) => invoke('store:remove', id),
  recordPlay: (id) => invoke('store:recordPlay', id),
  getSettings: () => invoke('store:settings'),
  setSettings: (patch) => invoke('store:setSettings', patch),

  // Jeux
  launch: (id) => invoke('app:launch', id),
  onGameEnded: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, id) => callback(id);
    ipcRenderer.on('app:gameEnded', listener);
    return () => ipcRenderer.removeListener('app:gameEnded', listener);
  },
  pickFile: (opts) => invoke('app:pickFile', opts),
  version: () => invoke('app:version'),
  info: () => invoke('app:info'),

  // Catalogue
  fetchCatalog: (url) => invoke('catalog:fetch', url),
  fetchGameSources: (options) => invoke('catalog:sourceLists', options),
  importLocalManifest: (filePath) => invoke('catalog:importLocal', filePath),
  installCatalogEntry: (entry, destDir) => invoke('catalog:install', entry, destDir),

  // Mises à jour
  checkUpdate: () => invoke('update:check'),
  downloadUpdate: (url, destDir, sha256) => invoke('update:download', url, destDir, sha256),

  // NinoGames (suivi du lanceur et bibliothèque locale)
  checkNinoGames: () => invoke('ninogames:check'),
  listNinoGamesGames: () => invoke('ninogames:listGames'),
  launchNinoGamesGame: (id) => invoke('ninogames:launchGame', id),

  // Multijoueur NinoGames — mods détectés localement et EasyTier
  getMultiplayerMods: () => invoke('multiplayer:mods'),
  getPartyState: () => invoke('multiplayer:party:state'),
  installEasyTier: () => invoke('multiplayer:party:install'),
  hostParty: () => invoke('multiplayer:party:host'),
  joinParty: (code) => invoke('multiplayer:party:join', code),
  getPartyMembers: () => invoke('multiplayer:party:members'),
  leaveParty: () => invoke('multiplayer:party:leave'),
  launchMultiplayerGame: (modId) => invoke('multiplayer:game:launch', modId),
  hostMultiplayerGame: (options) => invoke('multiplayer:game:host', options),
  joinMultiplayerGame: (modId) => invoke('multiplayer:game:join', modId),
  onPartyState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('multiplayer:partyState', listener);
    return () => ipcRenderer.removeListener('multiplayer:partyState', listener);
  },
  onPartyEvent: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('multiplayer:partyEvent', listener);
    return () => ipcRenderer.removeListener('multiplayer:partyEvent', listener);
  },
  onEasyTierProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('multiplayer:easytierProgress', listener);
    return () => ipcRenderer.removeListener('multiplayer:easytierProgress', listener);
  },
  onMultiplayerGameEnded: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('multiplayer:gameEnded', listener);
    return () => ipcRenderer.removeListener('multiplayer:gameEnded', listener);
  },
  onMultiplayerServerEnded: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('multiplayer:serverEnded', listener);
    return () => ipcRenderer.removeListener('multiplayer:serverEnded', listener);
  },

  // Système
  power: (action) => invoke('system:power', action),
  openExternal: (url) => invoke('shell:openExternal', url),
});
