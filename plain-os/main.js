'use strict';

/**
 * main.js — processus principal Electron de Plain OS.
 *
 * Fenêtre plein écran / kiosque, pont IPC vers le rendu, lancement de jeux,
 * catalogue distant, mises à jour et actions d'alimentation.
 */

const path = require('path');
const fs = require('fs');
const childProcess = require('child_process');
const os = require('os');
const { app, BrowserWindow, ipcMain, dialog, shell, powerSaveBlocker, net } = require('electron');

// Répertoire de données : sur l'ISO live on force /home/plain/.plain-os.
if (process.env.PLAIN_OS_LIVE === '1') {
  process.env.PLAIN_OS_DATA_DIR = process.env.PLAIN_OS_DATA_DIR || '/home/plain/.plain-os';
} else if (!process.env.PLAIN_OS_DATA_DIR) {
  process.env.PLAIN_OS_DATA_DIR = path.join(app.getPath('userData'), 'data');
}
if (process.env.PLAIN_OS_DISABLE_GPU === '1') {
  app.commandLine.appendSwitch('disable-gpu');
}

const store = require('./lib/store');
const launcher = require('./lib/launcher');
const catalog = require('./lib/catalog');
const gameSources = require('./lib/game-sources');
// Même transport de pages que NinoGames : la pile réseau Chromium d’Electron
// via net.request, plutôt que le fetch Node isolé du moteur Chromium.
const fetchGameSourcePage = gameSources.createElectronNetFetch(net);
const updater = require('./lib/updater');
const { watchDevelopmentFiles } = require('./lib/dev-watcher');
const ninogames = require('./lib/ninogames');
const ninogamesLibrary = require('./lib/ninogames-library');
const ninogamesMultiplayer = require('./lib/ninogames-multiplayer');
const { createPartyService } = require('./lib/ninogames-party');
const party = createPartyService({
  app,
  net,
  platform: process.platform,
  arch: os.arch(),
  env: process.env,
});

let mainWindow = null;
let powerBlocker = null;
let developmentWatcher = null;
let developmentUpdateTimer = null;
let developmentRestartPending = false;
const DEVELOPMENT_UPDATE_DEBOUNCE_MS = 250;

function logStartupIssue(context, error) {
  const detail = error instanceof Error
    ? error.stack || error.message
    : typeof error === 'string'
      ? error
      : JSON.stringify(error);
  const line = `[${new Date().toISOString()}] ${context}: ${detail}`;
  try {
    const logDir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, 'startup.log'), `${line}\n`, 'utf8');
  } catch (logError) {
    console.error('Impossible d’écrire le journal de démarrage:', logError);
  }
  console.error(line);
}

function scheduleDevelopmentUpdate(scope, changedFile) {
  if (app.isPackaged) return;
  if (scope === 'runtime') developmentRestartPending = true;
  clearTimeout(developmentUpdateTimer);
  developmentUpdateTimer = setTimeout(() => {
    developmentUpdateTimer = null;
    const restart = developmentRestartPending;
    developmentRestartPending = false;

    if (restart) {
      console.info(`[Plain OS dev] ${changedFile} changed; restarting Electron.`);
      app.relaunch();
      app.exit(0);
      return;
    }

    if (!mainWindow || mainWindow.isDestroyed()) return;
    const contents = mainWindow.webContents;
    if (contents.isDestroyed()) return;
    console.info(`[Plain OS dev] ${changedFile} changed; reloading the interface.`);
    try {
      contents.reloadIgnoringCache();
    } catch (error) {
      logStartupIssue('Rechargement de développement impossible', error);
    }
  }, DEVELOPMENT_UPDATE_DEBOUNCE_MS);
}

function startDevelopmentWatcher() {
  if (app.isPackaged || developmentWatcher) return;
  developmentWatcher = watchDevelopmentFiles(__dirname, {
    onRendererChange: (file) => scheduleDevelopmentUpdate('renderer', file),
    onRuntimeChange: (file) => scheduleDevelopmentUpdate('runtime', file),
    onError: (error) => logStartupIssue('Surveillance de développement', error),
  });
}

function stopDevelopmentWatcher() {
  clearTimeout(developmentUpdateTimer);
  developmentUpdateTimer = null;
  developmentRestartPending = false;
  if (developmentWatcher) {
    developmentWatcher.close();
    developmentWatcher = null;
  }
}

function createWindow() {
  const width = 1920;
  const height = 1080;
  mainWindow = new BrowserWindow({
    width,
    height,
    backgroundColor: '#000000',
    show: false,
    frame: false,
    kiosk: true,
    fullscreen: true,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'renderer', 'assets', 'logo-mark.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.setFullScreen(true);
  });

  const contents = mainWindow.webContents;
  contents.on('preload-error', (_event, preloadPath, error) => {
    logStartupIssue('Erreur du preload', `${preloadPath}: ${error && error.stack ? error.stack : error}`);
  });
  contents.on('did-fail-load', (_event, errorCode, errorDescription, url, isMainFrame) => {
    if (isMainFrame && errorCode !== -3) {
      logStartupIssue('Échec de chargement de la fenêtre', `code=${errorCode}; ${errorDescription}; ${url}`);
    }
  });
  contents.on('render-process-gone', (_event, details) => {
    logStartupIssue('Processus de rendu arrêté', details);
  });
  contents.on('unresponsive', () => {
    logStartupIssue('Interface non réactive', 'Le processus de rendu a cessé de répondre.');
  });
  contents.on('console-message', (_event, details) => {
    if (details && details.level >= 2) {
      logStartupIssue(`Console du rendu (${details.sourceUrl || 'source inconnue'})`, details.message);
    }
  });
  contents.once('did-finish-load', () => {
    setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const reason = 'Le catalogue reste accessible, mais certaines opérations d’initialisation durent plus de 15 secondes. Consultez startup.log dans le dossier de données de Plain OS si le problème persiste.';
      const safeReason = JSON.stringify(reason);
      contents.executeJavaScript(`(() => {
        const catalog = document.querySelector('#view-catalog');
        const status = document.querySelector('#startup-status');
        const catalogStatus = document.querySelector('#catalog-status');
        if (!catalog || catalog.hidden || !status || status.textContent.trim() || (catalogStatus && catalogStatus.textContent.trim())) return false;
        status.textContent = ${safeReason};
        status.hidden = false;
        return true;
      })()`)
        .then((shown) => {
          if (shown) logStartupIssue('Délai d’initialisation du catalogue dépassé', reason);
        })
        .catch((error) => logStartupIssue('Impossible d’afficher le diagnostic du catalogue', error));
    }, 15000);
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html')).catch((error) => {
    logStartupIssue('Impossible de charger l’interface', error);
    dialog.showErrorBox('Plain OS — erreur de démarrage', 'L’interface n’a pas pu être chargée. Consultez le journal de démarrage dans le dossier de données de Plain OS.');
  });

  // En mode console on ne ferme pas sur Accueil : l'interface reste dedans.
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

// ---------------------------------------------------------------- IPC store

ipcMain.handle('store:list', async () => store.listGames());
ipcMain.handle('store:get', async (_e, id) => store.getGame(id));
ipcMain.handle('store:add', async (_e, input) => store.addGame(input));
ipcMain.handle('store:update', async (_e, id, patch) => store.updateGame(id, patch));
ipcMain.handle('store:remove', async (_e, id) => store.removeGame(id));
ipcMain.handle('store:recordPlay', async (_e, id) => store.recordPlay(id));
ipcMain.handle('store:settings', async () => store.getSettings());
ipcMain.handle('store:setSettings', async (_e, patch) => {
  const current = store.getSettings();
  const next = { ...current, ...patch };
  await store.save({ ...store.defaultData(), settings: next, games: (await store.listGames()) });
  return next;
});

// ------------------------------------------------------------------ IPC jeux

ipcMain.handle('app:launch', async (_e, id) => {
  const game = await store.getGame(id);
  if (!game) throw new Error(`Jeu introuvable: ${id}`);
  try {
    if (game.kind === 'windows' && process.platform !== 'win32') {
      throw new Error('Les exécutables Windows ne se lancent que dans la version Windows de Plain OS.');
    }
    const accessMode = ['appimage', 'windows'].includes(game.kind) ? fs.constants.R_OK : fs.constants.X_OK;
    await fs.promises.access(game.path, accessMode);
    const { pid, child, resolved } = launcher.launch(game);
    let launchedAt = null;
    let ended = false;
    let windowHidden = false;
    let playRecorded = Promise.resolve();

    const restoreWindow = () => {
      if (!windowHidden || !mainWindow || mainWindow.isDestroyed()) return;
      windowHidden = false;
      mainWindow.show();
      mainWindow.focus();
    };
    const onExit = () => {
      ended = true;
      restoreWindow();
      if (launchedAt === null) return;
      const seconds = Math.max(0, Math.round((Date.now() - launchedAt) / 1000));
      playRecorded
        .then(() => store.addPlaytime(id, seconds))
        .then(() => send('app:gameEnded', id))
        .catch(() => send('app:gameEnded', id));
    };
    const onError = () => {
      ended = true;
      restoreWindow();
    };

    child.once('exit', onExit);
    child.once('error', onError);
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });

    launchedAt = Date.now();
    playRecorded = store.recordPlay(id);
    await playRecorded;
    if (!ended && mainWindow && !mainWindow.isDestroyed()) {
      windowHidden = true;
      mainWindow.hide();
    }
    return { ok: true, pid, extractAndRun: resolved.extractAndRun, appimage: resolved.appimage };
  } catch (err) {
    throw new Error(`Impossible de lancer « ${game.title} » : ${err.message}`);
  }
});

ipcMain.handle('app:pickFile', async (_e, opts = {}) => {
  const requested = opts.kind || 'auto';
  const kind = requested === 'json'
    ? 'json'
    : requested === 'appimage'
      ? 'appimage'
      : requested === 'windows' || (requested === 'auto' && process.platform === 'win32')
        ? 'windows'
        : 'linux';
  const filters = kind === 'json'
    ? [{ name: 'Fichier JSON', extensions: ['json'] }]
    : kind === 'appimage'
      ? [{ name: 'AppImage', extensions: ['AppImage', 'appimage'] }, { name: 'Tous', extensions: ['*'] }]
      : kind === 'windows'
        ? [{ name: 'Applications Windows', extensions: ['exe'] }, { name: 'Tous', extensions: ['*'] }]
        : [{ name: 'Exécutables Linux', extensions: ['*'] }];
  const title = kind === 'json'
    ? 'Choisir la bibliothèque NinoGames (sudata.json)'
    : kind === 'appimage'
      ? 'Choisir un AppImage'
      : kind === 'windows'
        ? 'Choisir une application Windows (.exe)'
        : 'Choisir un programme Linux';
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters,
    title,
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths[0];
});

ipcMain.handle('app:version', async () => app.getVersion());

ipcMain.handle('app:info', async () => ({
  version: app.getVersion(),
  home: require('os').homedir(),
  live: process.env.PLAIN_OS_LIVE === '1',
  platform: process.platform,
}));

ipcMain.handle('shell:openExternal', async (_e, url) => {
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new Error('URL invalide');
  await shell.openExternal(url);
  return true;
});

// -------------------------------------------------------------- IPC catalogue

ipcMain.handle('catalog:fetch', async (_e, url) => {
  const manifest = await catalog.fetchManifest(String(url));
  return manifest;
});

ipcMain.handle('catalog:sourceLists', async (_e, options) => {
  return gameSources.fetchGameSources({
    cacheDir: path.join(store.dataDir(), 'game-catalog-cache'),
    force: Boolean(options && options.force),
    fetch: fetchGameSourcePage,
  });
});

ipcMain.handle('catalog:importLocal', async (_e, filePath) => {
  if (typeof filePath !== 'string' || !filePath) throw new Error('Chemin invalide');
  const raw = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
  const v = catalog.normalizeManifest(raw);
  if (!v.ok) throw new Error(`Manifeste invalide: ${v.errors.join(', ')}`);
  return v.manifest;
});

ipcMain.handle('catalog:install', async (_e, entry, destDir) => {
  if (!entry || typeof entry !== 'object') throw new Error('Entrée de catalogue invalide');
  if (typeof destDir !== 'string' || !destDir) throw new Error('Répertoire de destination invalide');
  const target = await catalog.installFromUrl(entry, destDir);
  return target;
});

// ----------------------------------------------------------- IPC mises à jour

ipcMain.handle('update:check', async () => {
  const settings = store.getSettings();
  const result = await updater.check(app.getVersion(), settings.updateUrl);
  return result;
});

ipcMain.handle('update:download', async (_e, url, destDir, sha256) => {
  const target = await updater.downloadUpdate(String(url), String(destDir), { sha256 });
  return target;
});

// ------------------------------------------------------------- IPC NinoGames

ipcMain.handle('ninogames:check', async () => {
  const settings = store.getSettings();
  return ninogames.fetchRepoVersion(settings.ninogamesRepo);
});

function getNinoGamesLibraryPath() {
  const configured = store.getSettings().ninogamesLibraryPath;
  if (typeof configured === 'string' && configured.trim()) {
    const expanded = configured.trim().replace(/%([^%]+)%/g, (match, name) => process.env[name] || match);
    return path.resolve(expanded);
  }
  return ninogamesLibrary.defaultLibraryPath(app.getPath('appData'));
}

ipcMain.handle('ninogames:listGames', async () =>
  ninogamesLibrary.readLibraryFile(getNinoGamesLibraryPath(), { platform: process.platform })
);

ipcMain.handle('ninogames:launchGame', async (_e, externalId) => {
  if (process.platform !== 'win32') {
    throw new Error('Les jeux NinoGames ne peuvent être lancés que dans la version Windows de Plain OS.');
  }
  if (typeof externalId !== 'string' || !externalId) throw new Error('Identifiant NinoGames invalide');

  const library = ninogamesLibrary.readLibraryFile(getNinoGamesLibraryPath(), { platform: process.platform });
  const game = library.games.find((entry) => entry.externalId === externalId);
  if (!game) throw new Error(library.message || 'Jeu NinoGames introuvable ou non installé');

  try {
    await fs.promises.access(game.path, fs.constants.R_OK);
    const { pid, child } = launcher.launch(game, { platform: process.platform });
    let ended = false;
    let windowHidden = false;
    const restoreWindow = () => {
      if (!windowHidden || !mainWindow || mainWindow.isDestroyed()) return;
      windowHidden = false;
      mainWindow.show();
      mainWindow.focus();
    };
    const onExit = () => {
      ended = true;
      restoreWindow();
      send('app:gameEnded', game.id);
    };
    const onError = () => {
      ended = true;
      restoreWindow();
    };

    child.once('exit', onExit);
    child.once('error', onError);
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    if (!ended && mainWindow && !mainWindow.isDestroyed()) {
      windowHidden = true;
      mainWindow.hide();
    }
    return { ok: true, pid };
  } catch (error) {
    throw new Error(`Impossible de lancer « ${game.title} » : ${error.message}`);
  }
});

// ----------------------------------------------------- Multijoueur NinoGames

let activeMultiplayerServer = null;
let activeMultiplayerServerModId = null;
let multiplayerHostClientTimer = null;

function getMultiplayerLibrary() {
  const library = ninogamesLibrary.readLibraryFile(getNinoGamesLibraryPath(), { platform: process.platform });
  const detected = ninogamesMultiplayer.detectInstalledMods(library.games || [], {
    platform: process.platform,
    env: process.env,
    appDataPath: app.getPath('appData'),
    path: path.win32,
  });
  return {
    ...detected,
    libraryFound: Boolean(library.found),
    libraryMessage: library.message || '',
    message: detected.supported ? (library.message || '') : detected.message,
  };
}

function getInstalledMultiplayerMod(modId) {
  if (process.platform !== 'win32') throw new Error(ninogamesMultiplayer.NOT_SUPPORTED_MESSAGE);
  if (typeof modId !== 'string' || !modId) throw new Error('Identifiant du mod invalide.');
  const result = getMultiplayerLibrary();
  const mod = result.mods.find((entry) => entry.id === modId);
  if (!mod) throw new Error('Mod multijoueur inconnu.');
  if (!mod.installed || !mod.exePath) throw new Error(mod.missingReason || 'Mod non détecté comme installé.');
  return mod;
}

function restoreMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.show();
  mainWindow.focus();
}

function waitForChildSpawn(child, label) {
  return new Promise((resolve, reject) => {
    const onSpawn = () => {
      child.removeListener('error', onError);
      resolve();
    };
    const onError = (error) => {
      child.removeListener('spawn', onSpawn);
      reject(new Error(`${label} : ${error.message}`));
    };
    child.once('spawn', onSpawn);
    child.once('error', onError);
  });
}

async function launchMultiplayerExecutable(exePath, args, cwd, options = {}) {
  if (process.platform !== 'win32') throw new Error(ninogamesMultiplayer.NOT_SUPPORTED_MESSAGE);
  await fs.promises.access(exePath, fs.constants.R_OK);
  const hideWindow = options.hideWindow !== false;
  const trackServer = options.trackServer === true;
  const modId = options.modId || '';
  const child = childProcess.spawn(exePath, (args || []).map(String), {
    cwd,
    detached: true,
    stdio: 'ignore',
    windowsHide: hideWindow,
  });

  let ended = false;
  let windowHidden = false;
  const restore = () => {
    ended = true;
    if (windowHidden) {
      windowHidden = false;
      restoreMainWindow();
    }
  };
  child.once('exit', (code) => {
    if (hideWindow) restore();
    if (modId && !trackServer) send('multiplayer:gameEnded', { modId, code });
  });
  child.once('error', (error) => {
    restore();
    if (trackServer && activeMultiplayerServer === child) {
      activeMultiplayerServer = null;
      activeMultiplayerServerModId = null;
    }
    if (modId) send('multiplayer:gameEnded', { modId, error: error.message });
  });
  if (trackServer) {
    activeMultiplayerServer = child;
    activeMultiplayerServerModId = modId;
    child.once('exit', (code) => {
      if (activeMultiplayerServer !== child) return;
      activeMultiplayerServer = null;
      activeMultiplayerServerModId = null;
      send('multiplayer:serverEnded', { modId, code });
    });
  }

  await waitForChildSpawn(child, `Démarrage impossible (${path.win32.basename(exePath)})`);
  child.unref();
  if (hideWindow && !ended && mainWindow && !mainWindow.isDestroyed()) {
    windowHidden = true;
    mainWindow.hide();
  }
  return { pid: child.pid, child };
}

async function stopMultiplayerServer() {
  if (multiplayerHostClientTimer) {
    clearTimeout(multiplayerHostClientTimer);
    multiplayerHostClientTimer = null;
  }
  const child = activeMultiplayerServer;
  activeMultiplayerServer = null;
  activeMultiplayerServerModId = null;
  if (!child || child.exitCode !== null) return true;
  try { child.kill('SIGTERM'); } catch { /* ignore */ }
  const exited = await new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.removeListener('exit', onExit);
      resolve(value);
    };
    const onExit = () => finish(true);
    const timer = setTimeout(() => finish(false), 2500);
    child.once('exit', onExit);
    if (child.exitCode !== null) finish(true);
  });
  if (!exited) {
    try { child.kill(); } catch { /* ignore */ }
  }
  return exited;
}

function partyEvent(event) {
  send('multiplayer:partyEvent', event);
  if (event && event.type === 'exit') send('multiplayer:partyState', party.getState());
}

function partyProgress(progress) {
  send('multiplayer:easytierProgress', progress);
}

ipcMain.handle('multiplayer:mods', async () => getMultiplayerLibrary());
ipcMain.handle('multiplayer:party:state', async () => party.getState());
ipcMain.handle('multiplayer:party:install', async () => {
  if (process.platform !== 'win32') return { error: ninogamesMultiplayer.NOT_SUPPORTED_MESSAGE };
  const result = await party.ensureEasyTierInstalled(partyProgress);
  send('multiplayer:partyState', party.getState());
  return result;
});
ipcMain.handle('multiplayer:party:host', async () => {
  if (process.platform !== 'win32') return { error: ninogamesMultiplayer.NOT_SUPPORTED_MESSAGE };
  const result = await party.hostParty(partyEvent, partyProgress);
  send('multiplayer:partyState', party.getState());
  return result;
});
ipcMain.handle('multiplayer:party:join', async (_e, code) => {
  if (process.platform !== 'win32') return { error: ninogamesMultiplayer.NOT_SUPPORTED_MESSAGE };
  const result = await party.joinParty(code, partyEvent, partyProgress);
  send('multiplayer:partyState', party.getState());
  return result;
});
ipcMain.handle('multiplayer:party:members', async () => {
  if (party.getState().status !== 'connected') return { ok: true, members: [] };
  return party.listMembers();
});
ipcMain.handle('multiplayer:party:leave', async () => {
  await stopMultiplayerServer();
  const result = await party.leaveParty();
  send('multiplayer:partyState', party.getState());
  return result;
});

ipcMain.handle('multiplayer:game:launch', async (_e, modId) => {
  const mod = getInstalledMultiplayerMod(modId);
  try {
    const { pid } = await launchMultiplayerExecutable(mod.exePath, [], mod.id === 'gtac'
      ? path.win32.dirname(mod.exePath)
      : mod.gameDir, { modId: mod.id });
    return { ok: true, pid };
  } catch (error) {
    throw new Error(`Impossible de lancer ${mod.name} : ${error.message}`);
  }
});

ipcMain.handle('multiplayer:game:host', async (_e, input = {}) => {
  const currentParty = party.getState();
  if (currentParty.status !== 'connected' || currentParty.role !== 'host') {
    return { error: 'Créez une party et attendez la connexion réseau avant d’héberger une partie.' };
  }
  let mod;
  let plan;
  try {
    mod = getInstalledMultiplayerMod(input.modId);
    plan = ninogamesMultiplayer.buildHostPlan(mod, input);
  } catch (error) {
    return { error: error.message };
  }

  try {
    if (plan.type === 'listen-server') {
      const { pid } = await launchMultiplayerExecutable(plan.exePath, plan.args, plan.cwd, { modId: mod.id });
      return { ok: true, pid, ip: currentParty.hostIp, port: plan.port, map: plan.map, hint: plan.hint };
    }

    await stopMultiplayerServer();
    const partyConfig = mod.party || {};
    if (mod.id === 'ragecoop') {
      const serverFields = ninogamesMultiplayer.buildRageCoopServerSettings(mod, input.fields || {});
      const settingsPath = path.win32.join(mod.serverDir, partyConfig.serverSettingsFile || 'Settings.xml');
      ninogamesMultiplayer.writeXmlFields(settingsPath, serverFields, 'Settings', fs);

      const presetPath = path.win32.resolve(mod.gameDir, ...String(partyConfig.presetFile).split(/[\\/]/));
      if (!ninogamesMultiplayer.isInsideDirectory(mod.gameDir, presetPath, path.win32)) {
        throw new Error('Chemin de configuration RageCoop invalide.');
      }
      ninogamesMultiplayer.writeXmlFields(presetPath, {
        [partyConfig.presetField || 'LastServerAddress']: `127.0.0.1:${plan.port}`,
      }, partyConfig.presetRoot || 'Settings', fs);
    } else if (mod.id === 'gtac') {
      const serverFile = path.win32.join(mod.serverDir, partyConfig.serverSettingsFile || 'server.xml');
      fs.mkdirSync(path.win32.dirname(serverFile), { recursive: true });
      fs.writeFileSync(serverFile, ninogamesMultiplayer.renderGtacServerXml(mod, input.fields || {}), 'utf8');
    }

    const { child, pid } = await launchMultiplayerExecutable(plan.exePath, plan.args, plan.cwd, {
      hideWindow: false,
      trackServer: true,
      modId: mod.id,
    });
    const serverChild = child;
    multiplayerHostClientTimer = setTimeout(async () => {
      multiplayerHostClientTimer = null;
      if (activeMultiplayerServer !== serverChild || serverChild.exitCode !== null) return;
      try {
        await launchMultiplayerExecutable(plan.clientExePath, plan.clientArgs, plan.clientCwd, { modId: mod.id });
        send('multiplayer:hostClientStarted', { modId: mod.id });
      } catch (error) {
        send('multiplayer:partyEvent', { type: 'error', message: `Le serveur tourne, mais le client hôte n’a pas démarré : ${error.message}` });
      }
    }, plan.warmupMs);
    multiplayerHostClientTimer.unref?.();
    return { ok: true, pid, ip: currentParty.hostIp, port: plan.port, server: true, hint: plan.hint };
  } catch (error) {
    await stopMultiplayerServer();
    return { error: error.message };
  }
});

ipcMain.handle('multiplayer:game:join', async (_e, modId) => {
  const currentParty = party.getState();
  if (currentParty.status !== 'connected') return { error: 'Rejoignez une party avant de lancer le jeu.' };
  if (currentParty.role === 'host') return { error: 'Vous hébergez cette party. Utilisez « Démarrer la partie ».' };

  let mod;
  let plan;
  try {
    mod = getInstalledMultiplayerMod(modId);
    plan = ninogamesMultiplayer.buildJoinPlan(mod);
    if (plan.type === 'preset') {
      ninogamesMultiplayer.writeXmlFields(plan.presetPath, {
        [plan.presetField]: plan.presetValue,
      }, plan.presetRoot, fs);
    }
    const { pid } = await launchMultiplayerExecutable(plan.exePath, plan.args, plan.cwd, { modId: mod.id });
    return { ok: true, pid, ip: currentParty.hostIp, port: plan.port, hint: plan.hint };
  } catch (error) {
    return { error: error.message };
  }
});

app.once('will-quit', () => {
  void stopMultiplayerServer();
  void party.leaveParty();
});

// ------------------------------------------------------------------ IPC power

ipcMain.handle('system:power', async (_e, action) => {
  const { spawn } = require('child_process');
  const run = (cmd, args) =>
    new Promise((resolve) => {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
      child.on('error', () => resolve(false));
      child.on('exit', (code) => resolve(code === 0));
      child.unref();
    });

  switch (action) {
    case 'poweroff': {
      if (process.platform !== 'linux') throw new Error('L’extinction du PC est disponible uniquement dans Plain OS live.');
      const ok = (await run('systemctl', ['poweroff'])) ||
        (await run('sudo', ['-n', '/usr/local/sbin/plain-os-power', 'poweroff']));
      return { ok };
    }
    case 'reboot': {
      if (process.platform !== 'linux') throw new Error('Le redémarrage du PC est disponible uniquement dans Plain OS live.');
      const ok = (await run('systemctl', ['reboot'])) ||
        (await run('sudo', ['-n', '/usr/local/sbin/plain-os-power', 'reboot']));
      return { ok };
    }
    case 'restart-ui':
      app.relaunch();
      app.exit(0);
      return { ok: true };
    case 'quit':
      app.quit();
      return { ok: true };
    default:
      throw new Error(`Action d'alimentation inconnue: ${action}`);
  }
});

// --------------------------------------------------------------------- cycle

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    startDevelopmentWatcher();
    app.once('will-quit', stopDevelopmentWatcher);
    powerBlocker = powerSaveBlocker.start('prevent-display-sleep');
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

// ------------------------------------------------------------- IPC Catalogue Local (Games.json)

const AdmZip = require('adm-zip'); // Ajoute ça en haut du fichier avec les autres require

// On pointe vers le fichier games.json à la racine
const CATALOG_JSON = path.join(__dirname, '..', 'catalog', 'games.json');
const DOWNLOAD_DIR = path.join(__dirname, '..', 'downloads');
const INSTALL_DIR = path.join(__dirname, '..', 'installed');

function slugify(str) {
  return str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function findExe(dir) {
  let best = null;
  let maxSize = 0;
  const walk = (d) => {
    try {
      const entries = fs.readdirSync(d, { withFileTypes: true });
      for (const e of entries) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.name.toLowerCase().endsWith('.exe')) {
          const s = fs.statSync(full).size;
          if (s > maxSize) { maxSize = s; best = full; }
        }
      }
    } catch (err) {}
  };
  walk(dir);
  return best;
}

// 1. Lire le catalogue
ipcMain.handle('get-games', async () => {
  try {
    if (!fs.existsSync(CATALOG_JSON)) return [];
    const games = JSON.parse(await fs.promises.readFile(CATALOG_JSON, 'utf8'));
    
    // On vérifie l'état réel des fichiers
    return games.map((g) => {
      const slug = slugify(g.title);
      const installedDir = path.join(INSTALL_DIR, slug);
      const zipPath = path.join(DOWNLOAD_DIR, `${slug}.zip`);
      let state = 'idle';
      if (fs.existsSync(installedDir)) state = 'installed';
      else if (fs.existsSync(zipPath)) state = 'downloaded';
      return { ...g, state };
    });
  } catch (err) {
    console.error('Erreur lecture catalogue:', err);
    return [];
  }
});

// 2. Lancer l'installation
ipcMain.handle('install-game', async (event, game) => {
  const slug = slugify(game.title);
  const zipPath = path.join(DOWNLOAD_DIR, `${slug}.zip`);

  if (fs.existsSync(zipPath)) {
    return { status: 'already-downloaded', path: zipPath };
  }

  if (!game.download_url) {
    return { status: 'no-url', message: 'Aucun lien de téléchargement dans le catalogue' };
  }

  return new Promise((resolve) => {
    // Lance ton scraper en mode single (il faudra ajouter le flag --single dans scraper.js)
    const proc = childProcess.spawn('node', [path.join(__dirname, '..', 'scripts', 'scraper.js'), '--single', game.url], {
      cwd: path.join(__dirname, '..'),
      windowsHide: true,
    });

    proc.stdout.on('data', (d) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('download-progress', d.toString());
      }
    });
    
    proc.on('close', async (code) => {
      if (code === 0 && fs.existsSync(zipPath)) {
        resolve({ status: 'downloaded', path: zipPath });
      } else {
        resolve({ status: 'error', message: `Le téléchargement a échoué (code ${code})` });
      }
    });
  });
});

// 3. Lancer le jeu (extraction + exécution)
ipcMain.handle('launch-game', async (event, game) => {
  const slug = slugify(game.title);
  const zipPath = path.join(DOWNLOAD_DIR, `${slug}.zip`);
  const gameDir = path.join(INSTALL_DIR, slug);

  if (!fs.existsSync(gameDir)) {
    if (!fs.existsSync(zipPath)) {
      return { status: 'error', message: 'Fichier zip introuvable.' };
    }
    try {
      const zip = new AdmZip(zipPath);
      zip.extractAllTo(gameDir, true);
    } catch (err) {
      return { status: 'error', message: `Extraction échouée: ${err.message}` };
    }
  }

  const exe = findExe(gameDir);
  if (!exe) return { status: 'error', message: 'Aucun .exe trouvé dans l’archive' };

  try {
    const child = childProcess.spawn(exe, [], {
      cwd: path.dirname(exe),
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return { status: 'launched', exe };
  } catch (err) {
    return { status: 'error', message: err.message };
  }
});

module.exports = { createWindow, send };
