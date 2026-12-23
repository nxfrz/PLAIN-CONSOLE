// language: JavaScript, file: preload.js, target: Electron (preload)
// plain os — pont contextBridge entre renderer et main.
// Chaque méthode correspond à un ipcMain.handle / ipcMain.on dans main.js.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// ── Nettoyage automatique des listeners à la fermeture ───────
// Évite les fuites quand la fenêtre est rechargée ou fermée.
const cleanups = [];
function registerCleanup(fn) { cleanups.push(fn); }
window.addEventListener('beforeunload', () => {
  cleanups.forEach(fn => { try { fn(); } catch {} });
  cleanups.length = 0;
});

// ── Helpers IPC ──────────────────────────────────────────────
ipcRenderer.setMaxListeners(100);

function invoke(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args);
}

function send(channel, ...args) {
  ipcRenderer.send(channel, ...args);
}

// on() retourne une fonction de désabonnement.
function on(channel, cb) {
  const listener = (_e, ...args) => cb(...args);
  ipcRenderer.on(channel, listener);
  const cleanup = () => ipcRenderer.removeListener(channel, listener);
  registerCleanup(cleanup);
  return cleanup;
}

function once(channel, cb) {
  const listener = (_e, ...args) => {
    cleanup();
    cb(...args);
  };
  ipcRenderer.on(channel, listener);
  const cleanup = () => ipcRenderer.removeListener(channel, listener);
  registerCleanup(cleanup);
  return cleanup;
}

// ═══════════════════════════════════════════════════════════════
// API exposée au renderer sous window.api
// ═══════════════════════════════════════════════════════════════
const api = {

  // ── Fenêtre ────────────────────────────────────────────────
  winMinimize: () => send('win-minimize'),
  winMaximize: () => send('win-maximize'),
  winClose: () => send('win-close'),
  winToggleFullscreen: () => send('win-toggle-fullscreen'),
  winSetAlwaysOnTop: (v) => send('win-set-always-on-top', v),
  winSetBounds: (bounds) => send('win-set-bounds', bounds),
  winGetBounds: () => invoke('win-get-bounds'),
  winSetTitle: (title) => send('win-set-title', title),
  winSetProgress: (v) => send('win-set-progress', v),
  winFlash: () => send('win-flash'),
  openExternal: (url) => send('open-external', url),
  openPath: (p) => send('open-path', p),
  openTrailer: (videoId, title) => invoke('open-trailer', { videoId, title }),
  getTrailerPort: () => invoke('get-trailer-port'),
  onWindowState: (cb) => on('window-state', cb),
  onWindowFocus: (cb) => on('window-focus', cb),
  onWindowBlur: (cb) => on('window-blur', cb),

  // ── App / système ──────────────────────────────────────────
  getAppInfo: () => invoke('get-app-info'),
  getAppVersion: () => invoke('get-app-version'),
  getPlatform: () => process.platform,
  getArch: () => process.arch,
  getVersions: () => ({ ...process.versions }),
  isPackaged: () => !process.defaultApp,
  getLocale: () => invoke('get-locale'),
  getTimezone: () => invoke('get-timezone'),
  getHostname: () => invoke('get-hostname'),
  getUsername: () => invoke('get-username'),
  getHomeDir: () => invoke('get-home-dir'),
  getTempDir: () => invoke('get-temp-dir'),
  getAppPath: () => invoke('get-app-path'),
  getUserDataPath: () => invoke('get-user-data-path'),
  getLogsPath: () => invoke('get-logs-path'),
  getResourcesPath: () => invoke('get-resources-path'),
  getExecutablePath: () => invoke('get-executable-path'),
  openLogs: () => send('open-logs'),
  openUserData: () => send('open-user-data'),
  openAppPath: () => send('open-app-path'),
  openResources: () => send('open-resources'),
  restartApp: () => send('restart-app'),
  relaunchApp: () => send('relaunch-app'),
  quitApp: () => send('quit-app'),
  toggleDevTools: () => send('toggle-dev-tools'),
  reloadWindow: () => send('reload-window'),
  forceReloadWindow: () => send('force-reload-window'),
  setZoomFactor: (f) => send('set-zoom-factor', f),
  getZoomFactor: () => invoke('get-zoom-factor'),
  showNotification: (opts) => invoke('show-notification', opts),
  onNotificationClick: (cb) => on('notification-click', cb),

  // ── Recherche / infos jeu ──────────────────────────────────
  search: (q, p, src) => invoke('search', { query: q, page: p, source: src }),
  getGamePage: (url) => invoke('get-game-page', url),
  getTrailerVideoId: (url) => invoke('get-trailer-video-id', url),
  fetchUpcoming: () => invoke('fetch-upcoming'),
  fetchGotd: () => invoke('fetch-gotd'),
  fetchDiscovery: (page) => invoke('fetch-discovery', page),
  fetchDiscoveryAll: () => invoke('fetch-discovery-all'),
  fetchGamesList: (opts) => invoke('fetch-games-list', opts),
  fetchPageCover: (url) => invoke('fetch-page-cover', url),
  resolveBzzhr: (url) => invoke('resolve-bzzhr', url),

  // ── Bibliothèque ───────────────────────────────────────────
  getLibrary: () => invoke('get-library'),
  getLibrarySize: (opts) => invoke('get-library-size', opts),
  scanLibrary: () => invoke('scan-library'),
  removeGame: (id) => invoke('remove-game', id),
  uninstallGame: (id) => invoke('uninstall-game', id),
  launchGame: (id) => invoke('launch-game', id),
  launchGameNow: (id) => invoke('launch-game-now', id),
  listExes: (dir) => invoke('list-exes', dir),
  pickExe: () => invoke('pick-exe'),
  setLaunchConfig: (opts) => invoke('set-launch-config', opts),
  getLibraryEntry: (id) => invoke('get-library-entry', id),
  getGameStatus: (id) => invoke('get-game-status', id),
  verifyGameFiles: (id) => invoke('verify-game-files', id),
  repairGameFiles: (id) => invoke('repair-game-files', id),
  getGameSize: (id) => invoke('get-game-size', id),
  getGameFiles: (id) => invoke('get-game-files', id),
  getGameConfig: (id) => invoke('get-game-config', id),
  setGameConfig: (id, cfg) => invoke('set-game-config', { id, cfg }),
  getGameLaunchOptions: (id) => invoke('get-game-launch-options', id),
  setGameLaunchOptions: (id, opts) => invoke('set-game-launch-options', { id, opts }),
  getGameMods: (id) => invoke('get-game-mods', id),
  installMod: (id, mod) => invoke('install-mod', { id, mod }),
  removeMod: (id, modId) => invoke('remove-mod', { id, modId }),
  listMods: (id) => invoke('list-mods', id),
  getGameDLCs: (id) => invoke('get-game-dlcs', id),
  installDLC: (id, dlcId) => invoke('install-dlc', { id, dlcId }),
  removeDLC: (id, dlcId) => invoke('remove-dlc', { id, dlcId }),
  getGameUpdates: (id) => invoke('get-game-updates', id),
  checkGameUpdates: (id) => invoke('check-game-updates', id),
  applyGameUpdate: (id, updateId) => invoke('apply-game-update', { id, updateId }),

  // ── Wishlist ───────────────────────────────────────────────
  getWishlist: () => invoke('get-wishlist'),
  isWishlisted: (id) => invoke('is-wishlisted', id),
  toggleWishlist: (game) => invoke('toggle-wishlist', game),

  // ── Téléchargements ────────────────────────────────────────
  startDownload: (opts) => invoke('start-download', opts),
  cancelDownload: (id) => invoke('cancel-download', id),
  pauseDownload: (id) => invoke('pause-download', id),
  resumeDownload: (id) => invoke('resume-download', id),
  retryExtract: (id) => invoke('retry-extract', id),
  getDownloadQueue: () => invoke('get-download-queue'),
  reorderDownloadQueue: (ids) => invoke('reorder-download-queue', ids),
  clearDownloadQueue: () => invoke('clear-download-queue'),
  getDownloadHistory: () => invoke('get-download-history'),
  clearDownloadHistory: () => invoke('clear-download-history'),
  getArchiveInfo: (path) => invoke('get-archive-info', path),
  validateArchive: (path) => invoke('validate-archive', path),
  getFreeSpace: (dir) => invoke('get-free-space', dir),

  // ── Réglages ───────────────────────────────────────────────
  getSettings: () => invoke('get-settings'),
  saveSettings: (s) => invoke('save-settings', s),
  resetSettings: () => invoke('reset-settings'),
  pickFolder: () => invoke('pick-folder'),
  uninstallApp: (opts) => invoke('uninstall-app', opts),
  getTheme: () => invoke('get-theme'),
  setTheme: (t) => invoke('set-theme', t),
  getThemes: () => invoke('get-themes'),
  onThemeChange: (cb) => on('theme-change', cb),
  getLanguage: () => invoke('get-language'),
  setLanguage: (l) => invoke('set-language', l),
  getLanguages: () => invoke('get-languages'),
  onLanguageChange: (cb) => on('language-change', cb),
  getAccentColor: () => invoke('get-accent-color'),
  setAccentColor: (c) => invoke('set-accent-color', c),
  getFontSize: () => invoke('get-font-size'),
  setFontSize: (s) => invoke('set-font-size', s),
  getSidebarWidth: () => invoke('get-sidebar-width'),
  setSidebarWidth: (w) => invoke('set-sidebar-width', w),
  getAlwaysOnTop: () => invoke('get-always-on-top'),
  setAlwaysOnTop: (v) => invoke('set-always-on-top', v),
  getMinimizeToTray: () => invoke('get-minimize-to-tray'),
  setMinimizeToTray: (v) => invoke('set-minimize-to-tray', v),
  getCloseToTray: () => invoke('get-close-to-tray'),
  setCloseToTray: (v) => invoke('set-close-to-tray', v),
  getStartMinimized: () => invoke('get-start-minimized'),
  setStartMinimized: (v) => invoke('set-start-minimized', v),
  getAutoStart: () => invoke('get-auto-start'),
  setAutoStart: (v) => invoke('set-auto-start', v),
  getAutoUpdate: () => invoke('get-auto-update'),
  setAutoUpdate: (v) => invoke('set-auto-update', v),
  getUpdateChannel: () => invoke('get-update-channel'),
  setUpdateChannel: (c) => invoke('set-update-channel', c),
  getBetaUpdates: () => invoke('get-beta-updates'),
  setBetaUpdates: (v) => invoke('set-beta-updates', v),
  getTelemetry: () => invoke('get-telemetry'),
  setTelemetry: (v) => invoke('set-telemetry', v),
  getAnalytics: () => invoke('get-analytics'),
  setAnalytics: (v) => invoke('set-analytics', v),
  getCrashReports: () => invoke('get-crash-reports'),
  setCrashReports: (v) => invoke('set-crash-reports', v),
  getLogLevel: () => invoke('get-log-level'),
  setLogLevel: (l) => invoke('set-log-level', l),
  getLogs: () => invoke('get-logs'),
  clearLogs: () => invoke('clear-logs'),

  // ── Actions jeu ────────────────────────────────────────────
  addToSteam: (opts) => invoke('add-to-steam', opts),
  addToSteamExternal: (opts) => invoke('add-to-steam-external', opts),
  addToSteamLib: (opts) => invoke('add-to-steam-lib', opts),
  removeFromSteam: (appId) => invoke('remove-from-steam', appId),
  listSteamShortcuts: () => invoke('list-steam-shortcuts'),
  createShortcut: (opts) => invoke('create-shortcut', opts),
  installRedists: () => invoke('install-redists'),
  getRedists: () => invoke('get-redists'),
  installRedist: (name) => invoke('install-redist', name),
  getGoldbergConfig: (id) => invoke('get-goldberg-config', id),
  setGoldbergConfig: (id, cfg) => invoke('set-goldberg-config', { id, cfg }),
  getAchievements: (id) => invoke('get-achievements', id),
  getAchievementStats: (id) => invoke('get-achievement-stats', id),
  unlockAchievement: (id, achId) => invoke('unlock-achievement', { id, achId }),
  getPlaytime: (id) => invoke('get-playtime', id),
  resetPlaytime: (id) => invoke('reset-playtime', id),
  getGameSavePath: (id) => invoke('get-game-save-path', id),
  backupGameSave: (id) => invoke('backup-game-save', id),
  restoreGameSave: (id, backup) => invoke('restore-game-save', { id, backup }),

  // ── Multiplayer party ──────────────────────────────────────
  partyCreate: (opts) => invoke('party-create', opts),
  partyJoin: (opts) => invoke('party-join', opts),
  partyLeave: () => invoke('party-leave'),
  partyState: () => invoke('party-state'),
  onPartyState: (cb) => on('party-state', cb),
  partyGetMembers: () => invoke('party-get-members'),
  partyKickMember: (id) => invoke('party-kick-member', id),
  partySendChat: (msg) => invoke('party-send-chat', msg),
  onPartyChat: (cb) => on('party-chat', cb),
  partyGetInvite: () => invoke('party-get-invite'),
  partyAcceptInvite: (invite) => invoke('party-accept-invite', invite),
  partyDeclineInvite: (invite) => invoke('party-decline-invite', invite),
  partyGetSettings: () => invoke('party-get-settings'),
  partySaveSettings: (s) => invoke('party-save-settings', s),
  partyGetNetworkInterfaces: () => invoke('party-get-network-interfaces'),
  partyGetPublicIP: () => invoke('party-get-public-ip'),
  partyPingHost: (host) => invoke('party-ping-host', host),
  partyGetEasyTierStatus: () => invoke('party-get-easytier-status'),
  partyStartEasyTier: () => invoke('party-start-easytier'),
  partyStopEasyTier: () => invoke('party-stop-easytier'),
  onPartyEasyTierStatus: (cb) => on('party-easytier-status', cb),

  // ── Tracking ───────────────────────────────────────────────
  getTracking: () => invoke('get-tracking'),
  killTrackedGame: () => invoke('kill-tracked-game'),
  confirmClose: () => send('confirm-close'),

  // ── Mises à jour ───────────────────────────────────────────
  checkForUpdates: () => invoke('check-for-updates'),
  downloadUpdate: () => invoke('download-update'),
  installUpdate: () => invoke('install-update'),
  onUpdateAvailable: (cb) => on('update-available', cb),
  onUpdateProgress: (cb) => on('update-progress', cb),
  onUpdateDownloaded: (cb) => on('update-downloaded', cb),
  onUpdateError: (cb) => on('update-error', cb),

  // ── Big Picture / onboarding / trailers ────────────────────
  openBigPicture: () => send('open-big-picture'),
  closeBigPicture: () => send('close-big-picture'),
  getBigPictureState: () => invoke('get-big-picture-state'),
  onBigPictureState: (cb) => on('big-picture-state', cb),
  completeOnboarding: (opts) => invoke('complete-onboarding', opts),
  isOnboardingComplete: () => invoke('is-onboarding-complete'),
  openOnboarding: () => send('open-onboarding'),
  downloadTrailer: (videoId) => invoke('download-trailer', videoId),
  getTrailerList: (gameId) => invoke('get-trailer-list', gameId),

  // ── Événements main → renderer ─────────────────────────────
  onDownloadProgress: (cb) => on('download-progress', cb),
  onDownloadStatus: (cb) => on('download-status', cb),
  onExtractionProgress: (cb) => on('extraction-progress', cb),
  onLibraryUpdate: (cb) => on('library-update', cb),
  onPlaytimeTick: (cb) => on('playtime-tick', cb),
  onAchievement: (cb) => on('achievement-earned', cb),
  onGameLaunched: (cb) => on('game-launched', cb),
  onGameExited: (cb) => on('game-exited', cb),
  onGameCrashed: (cb) => on('game-crashed', cb),
  onError: (cb) => on('error', cb),
  onToast: (cb) => on('toast', cb),
  onLog: (cb) => on('log', cb),

  // ── Utilitaires ────────────────────────────────────────────
  openDevTools: () => send('open-dev-tools'),
  clearCache: () => invoke('clear-cache'),
  getCacheSize: () => invoke('get-cache-size'),
  clearTemp: () => invoke('clear-temp'),
  getTempSize: () => invoke('get-temp-size'),
  exportConfig: () => invoke('export-config'),
  importConfig: (p) => invoke('import-config', p),
  backupData: () => invoke('backup-data'),
  restoreData: (p) => invoke('restore-data', p),
  getSystemInfo: () => invoke('get-system-info'),
  getDiskSpace: () => invoke('get-disk-space'),
  getNetworkSpeed: () => invoke('get-network-speed'),
  getBatteryStatus: () => invoke('get-battery-status'),
  onBatteryStatus: (cb) => on('battery-status', cb),

  // ── Désabonnement global ───────────────────────────────────
  removeAllListeners: (channel) => {
    if (channel) ipcRenderer.removeAllListeners(channel);
    else ipcRenderer.removeAllListeners();
  },
  removeListener: (channel, listener) => {
    ipcRenderer.removeListener(channel, listener);
  },
};

// ═══════════════════════════════════════════════════════════════
// Exposition
// ═══════════════════════════════════════════════════════════════
contextBridge.exposeInMainWorld('api', api);

// Environnement statique, en lecture seule
contextBridge.exposeInMainWorld('plainos', {
  name: 'PlainOS',
  version: '1.1.6',
  platform: process.platform,
  arch: process.arch,
  isDev: !!process.defaultApp,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    v8: process.versions.v8,
  },
});
