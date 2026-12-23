// language: JavaScript, file: main.js, target: Electron (main process), Windows
'use strict';

const { app, BrowserWindow, ipcMain, shell, session, dialog,
        globalShortcut, Tray, Menu, nativeImage, Notification, net } = require('electron');
const path = require('path');
const fs = require('fs');
const cp = require('child_process');
const http = require('http');
const os = require('os');

// ═══════════════════════════════════════════════════════════════
// BRANDING
// ═══════════════════════════════════════════════════════════════
const APP_NAME     = 'PlainOS';
const APP_ID       = 'com.plainos.app';
const APP_DATA_DIR = 'PlainOSData';
const LS_PRICE     = 'plainos-price-cache';
const APP_UA       = 'PlainOS/1.1.6';

// ── Mode portable ──────────────────────────────────────────────
const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
if (portableDir) {
  app.setPath('userData', path.join(portableDir, APP_DATA_DIR));
}

// ── Instance unique ────────────────────────────────────────────
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); process.exit(0); }

// ═══════════════════════════════════════════════════════════════
// ÉTAT GLOBAL
// ═══════════════════════════════════════════════════════════════
let mainWindow = null;
let splashWindow = null;
let bigPictureWindow = null;
let onboardingWindow = null;
let trailerWindow = null;
let tray = null;
let trayHintShown = false;
let downloadPaused = false;

const activeDownloads = new Map();  // gameId → { proc, url, filename }
const activePlaytime  = new Map();  // gameId → { pid, startedAt, title }

const store   = require('./store');
const tracker = require('./tracker');
const party   = require('./party');

// ── Serveur local pour iframes de trailers ─────────────────────
let trailerServerPort = 0;
const rendererDir = path.join(__dirname, 'renderer');
const trailerServer = http.createServer((req, res) => {
  const clean = decodeURIComponent(req.url.split('?')[0]);
  const filePath = path.join(rendererDir, clean);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const mime = {
      '.html': 'text/html; charset=utf-8',
      '.js':   'text/javascript; charset=utf-8',
      '.css':  'text/css; charset=utf-8',
    }[path.extname(filePath)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  });
});
trailerServer.listen(0, '127.0.0.1', () => {
  trailerServerPort = trailerServer.address().port;
});

// ═══════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════
const sleep = ms => new Promise(r => setTimeout(r, ms));

function sendMain(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

function sendBP(channel, data) {
  if (bigPictureWindow && !bigPictureWindow.isDestroyed()) {
    bigPictureWindow.webContents.send(channel, data);
  }
}

function fmtBytes(bytes) {
  if (!bytes || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = bytes;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return v.toFixed(1) + ' ' + units[i];
}

function toWin(p) { return p.replace(/\//g, '\\'); }

// ── Chemins binaires ──────────────────────────────────────────
function resPath(sub, bin) {
  const base = app.isPackaged ? process.resourcesPath : path.join(__dirname, 'resources');
  return path.join(base, sub, bin);
}
const getAria2Path   = () => resPath('aria2',   process.platform === 'win32' ? 'aria2c.exe' : 'aria2c');
const get7zaPath     = () => resPath('7zip',    process.platform === 'win32' ? '7za.exe'    : '7za');
const get7zPath      = () => resPath('7zip',    process.platform === 'win32' ? '7z.exe'     : '7z');
const getYtDlpPath   = () => resPath('yt-dlp',  process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
const getEasyTierPath= () => resPath('easytier',process.platform === 'win32' ? 'easytier-core.exe' : 'easytier-core');
const getGoldbergDir = () => resPath('goldberg', '');

const getArchiveDir = () => path.join(app.getPath('userData'), 'archives');
const getTempDir    = () => path.join(app.getPath('userData'), 'temp');
const getLogsDir    = () => path.join(app.getPath('userData'), 'logs');

function getDefaultGamesDir() {
  return app.isPackaged ? path.join(app.getPath('home'), APP_NAME) : path.join(__dirname, 'games');
}

// ═══════════════════════════════════════════════════════════════
// SCRAPING
// ═══════════════════════════════════════════════════════════════
function fetchPage(url, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const req = net.request({
      url, method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        ...extraHeaders,
      },
    });
    let body = '', statusCode = 200;
    req.on('response', res => {
      statusCode = res.statusCode;
      res.on('data', c => { body += c.toString(); });
      res.on('end', () => resolve({ statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

function decodeHTMLEntities(str) {
  return str
    .replace(/(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&/g, '&').replace(/</g, '<').replace(/>/g, '>')
    .replace(/"/g, '"').replace(/'/g, "'").replace(/&nbsp;/g, ' ')
    .trim();
}

function gameIdFromUrl(url) {
  const su = url.match(/steamunlocked\.org\/([^/?#]+)/);
  if (su) return su[1].replace(/-free-download.*$/, '').replace(/-+$/, '');
  const sr = url.match(/steamrip\.com\/([^/?#]+)/);
  if (sr) return 'sr-' + sr[1].replace(/-free-download.*$/, '').replace(/-+$/, '');
  const ag = url.match(/ankergames\.net\/game\/([^/?#]+)/);
  if (ag) return 'ag-' + ag[1].replace(/-+$/, '');
  return url;
}

function parseGames(html) {
  const games = [];
  const parts = html.includes('cover-item')
    ? html.split('<div class="cover-item')
    : html.split('<div class="cover-item-content');
  for (let i = 1; i < parts.length; i++) {
    const chunk = parts[i];
    const hrefM  = chunk.match(/href="(https?:\/\/steamunlocked\.org\/[^"]+)"/);
    const titleM = chunk.match(/cover-item-content__title">\s*([^<]+)/)
                || chunk.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
    const imgAbsM = chunk.match(/src="(https:\/\/steamunlocked\.org\/wp-content\/uploads\/[^"]+)"/);
    const srcsetM = chunk.match(/srcset="(https:\/\/steamunlocked\.org\/wp-content\/uploads\/[^\s"]+)/);
    const imgM    = chunk.match(/<img[^>]+src="([^"]+)"/);
    const image = (imgAbsM && imgAbsM[1]) || (srcsetM && srcsetM[1]) || (imgM && imgM[1]) || null;
    if (hrefM && titleM) {
      const raw = decodeHTMLEntities(titleM[1].trim());
      const verM = raw.match(/^(.*?)\s*(\([^)]+\))\s*$/);
      games.push({
        url: hrefM[1],
        title: verM ? verM[1].trim() : raw,
        version: verM ? verM[2] : null,
        image,
        source: 'steamunlocked',
      });
    }
  }
  return games;
}

function parseAnkerGames(html) {
  const games = [];
  const parts = html.split('<div class="game-card');
  for (let i = 1; i < parts.length; i++) {
    const chunk = parts[i];
    const hrefM  = chunk.match(/href="(https?:\/\/ankergames\.net\/game\/[^"]+)"/);
    const titleM = chunk.match(/<h3[^>]*>([^<]+)<\/h3>/);
    const imgM   = chunk.match(/<img[^>]+src="([^"]+)"/);
    const genreM = chunk.match(/class="[^"]*opacity-70[^"]*">([^<]+)<\/p>/);
    const metaM  = chunk.match(/class="[^"]*opacity-60[^"]*">([^<]+)<\/p>/);
    if (hrefM && titleM) {
      games.push({
        url: hrefM[1],
        title: decodeHTMLEntities(titleM[1].trim()),
        version: null,
        image: imgM ? imgM[1] : null,
        genre: genreM ? genreM[1].trim() : null,
        meta:  metaM  ? metaM[1].trim()  : null,
        source: 'ankergames',
      });
    }
  }
  return games;
}

function parseSteamUnlockedHome(html) {
  function parseSection(section) {
    const games = [];
    const parts = section.split('<div class="cover-item');
    for (let i = 1; i < parts.length; i++) {
      const chunk = parts[i];
      const hrefM  = chunk.match(/href="(https?:\/\/steamunlocked\.org\/[^"]+)"/);
      const titleM = chunk.match(/cover-item-content__title">\s*([^<]+)/);
      const dateM  = chunk.match(/cover-item-content__date">\s*([^<]*)/);
      const imgAbsM = chunk.match(/src="(https:\/\/steamunlocked\.org\/wp-content\/uploads\/[^"]+)"/);
      const srcsetM = chunk.match(/srcset="(https:\/\/steamunlocked\.org\/wp-content\/uploads\/[^\s"]+)/);
      const image = (imgAbsM && imgAbsM[1]) || (srcsetM && srcsetM[1]) || null;
      if (!hrefM || !titleM) continue;
      const rawTitle = decodeHTMLEntities(titleM[1].trim());
      const verM = rawTitle.match(/^(.*?)\s+\(([^)]+)\)\s*$/);
      games.push({
        url: hrefM[1],
        title: verM ? verM[1].trim() : rawTitle,
        version: verM ? verM[2] : null,
        date: dateM ? dateM[1].trim() : '',
        image,
        source: 'steamunlocked',
      });
    }
    return games;
  }
  const raIdx = html.indexOf('Recently Added');
  const popIdx = html.indexOf('Popular');
  const recentlyAdded = raIdx !== -1
    ? parseSection(html.slice(raIdx, popIdx !== -1 ? popIdx : html.length))
    : [];
  const popular = popIdx !== -1 ? parseSection(html.slice(popIdx)) : [];
  return [...recentlyAdded, ...popular];
}

// ═══════════════════════════════════════════════════════════════
// INSPECTION D'ARCHIVE
// ═══════════════════════════════════════════════════════════════
function inspectArchive(archivePath, expectedSize) {
  let size = 0;
  try { size = fs.statSync(archivePath).size; }
  catch { return { ok: false, junk: true, reason: 'the downloaded file is missing.' }; }
  if (size === 0) return { ok: false, junk: true, reason: 'the downloaded file is empty.' };

  let head = Buffer.alloc(8);
  try {
    const fd = fs.openSync(archivePath, 'r');
    fs.readSync(fd, head, 0, 8, 0);
    fs.closeSync(fd);
  } catch { return { ok: false, junk: true, reason: 'cannot read the downloaded file.' }; }

  const magic = head.toString('hex');
  const isZip   = magic.startsWith('504b');
  const isRar   = magic.startsWith('52617221');
  const is7z    = magic.startsWith('377abcaf');
  const isGzip  = magic.startsWith('1f8b');
  const isXz    = magic.startsWith('fd377a585a');
  const isBzip  = magic.startsWith('425a68');
  const isExe   = magic.startsWith('4d5a');
  const isHtml  = head.toString('utf8', 0, 8).toLowerCase().includes('<');

  if (isHtml) return { ok: false, junk: true, reason: 'server returned an HTML page instead of an archive.' };
  if (!isZip && !isRar && !is7z && !isGzip && !isXz && !isBzip && !isExe) {
    return { ok: false, junk: true, reason: 'unrecognised file signature.' };
  }
  if (expectedSize > 0 && size < expectedSize * 0.98) {
    return { ok: false, truncated: true, reason: `only ${fmtBytes(size)} of ${fmtBytes(expectedSize)} received.` };
  }
  return { ok: true };
}

// ═══════════════════════════════════════════════════════════════
// ARIA2 + EXTRACTION
// ═══════════════════════════════════════════════════════════════
function aria2Download({ fileUrl, destDir, filename, refererUrl, cookies, gameId, title }) {
  return new Promise((resolve, reject) => {
    const aria2Path = getAria2Path();
    if (!fs.existsSync(aria2Path)) {
      return reject(new Error(`aria2c not found at ${aria2Path}. Place the binary in resources/aria2/`));
    }
    fs.mkdirSync(destDir, { recursive: true });
    const destPath = path.join(destDir, filename);
    let partialBytes = 0;
    try { partialBytes = fs.existsSync(destPath) ? fs.statSync(destPath).size : 0; } catch {}

    const args = [
      fileUrl,
      '--dir', destDir,
      '--out', filename,
      '--continue=true',
      '--max-connection-per-server=4',
      '--split=4',
      '--min-split-size=1M',
      '--max-tries=5',
      '--retry-wait=3',
      '--auto-file-renaming=false',
      '--allow-overwrite=true',
      '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      '--console-log-level=warn',
      '--summary-interval=1',
    ];
    if (refererUrl) args.push('--referer', refererUrl);
    if (cookies)    args.push('--header', `Cookie: ${cookies}`);

    const proc = cp.spawn(aria2Path, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const entry = activeDownloads.get(gameId);
    if (entry) entry.proc = proc;

    let stderr = '';
    let lastPct = 0;

    proc.stdout.on('data', d => {
      const text = d.toString();
      const m = text.match(/\((\d+)%\)/);
      if (m) {
        const pct = parseInt(m[1], 10);
        if (pct !== lastPct) {
          lastPct = pct;
          sendMain('download-progress', { gameId, title, pct, downloaded: partialBytes });
        }
      }
    });
    proc.stderr.on('data', d => { stderr += d.toString(); });

    proc.on('close', code => {
      if (code === 0) resolve({ ok: true, path: destPath });
      else reject(new Error(`aria2c exited with code ${code}: ${stderr.slice(-500)}`));
    });
    proc.on('error', reject);
  });
}

function extractArchive(archivePath, destDir) {
  return new Promise((resolve, reject) => {
    const sevenZip = get7zaPath();
    fs.mkdirSync(destDir, { recursive: true });

    if (fs.existsSync(sevenZip)) {
      const proc = cp.spawn(sevenZip, ['x', archivePath, `-o${destDir}`, '-y'], {
        stdio: ['ignore', 'pipe', 'pipe']
      });
      let err = '';
      proc.stdout.on('data', d => {
        const t = d.toString();
        const m = t.match(/(\d+)%/);
        if (m) sendMain('extraction-progress', { pct: parseInt(m[1], 10) });
      });
      proc.stderr.on('data', d => { err += d.toString(); });
      proc.on('close', code => {
        if (code === 0) resolve({ ok: true });
        else reject(new Error(`7za exited with ${code}: ${err.slice(-400)}`));
      });
      proc.on('error', reject);
    } else {
      const ps = `Expand-Archive -LiteralPath '${archivePath}' -DestinationPath '${destDir}' -Force`;
      const proc = cp.spawn('powershell', ['-NoProfile', '-Command', ps], {
        stdio: ['ignore', 'pipe', 'pipe']
      });
      let err = '';
      proc.stderr.on('data', d => { err += d.toString(); });
      proc.on('close', code => {
        if (code === 0) resolve({ ok: true });
        else reject(new Error(`PowerShell extraction failed: ${err.slice(-400)}`));
      });
      proc.on('error', reject);
    }
  });
}

// ═══════════════════════════════════════════════════════════════
// LANCEMENT JEU + PLAYTIME
// ═══════════════════════════════════════════════════════════════
function launchExecutable(exePath, args, cwd, gameId, title) {
  return new Promise((resolve, reject) => {
    try {
      const proc = cp.spawn(exePath, args || [], {
        cwd: cwd || path.dirname(exePath),
        detached: true,
        stdio: 'ignore',
      });
      proc.on('error', reject);
      proc.unref();

      activePlaytime.set(gameId, {
        pid: proc.pid,
        startedAt: Date.now(),
        title,
      });
      tracker.watch(gameId, proc.pid);
      sendMain('game-launched', { gameId, title, pid: proc.pid });
      resolve({ ok: true, pid: proc.pid });
    } catch (err) {
      reject(err);
    }
  });
}

function listExecutables(dir) {
  const exes = [];
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isFile() && /\.exe$/i.test(e.name)) {
        exes.push({ name: e.name, path: path.join(dir, e.name) });
      }
    }
  } catch {}
  return exes;
}

// ═══════════════════════════════════════════════════════════════
// STEAM SHORTCUTS
// ═══════════════════════════════════════════════════════════════
function getSteamDir() {
  const home = app.getPath('home');
  const candidates = [
    path.join(home, 'AppData', 'Roaming', 'Steam'),
    path.join(home, 'AppData', 'Local', 'Steam'),
  ];
  for (const p of candidates) if (fs.existsSync(p)) return p;
  return null;
}

function getSteamShortcutsPath() {
  const dir = getSteamDir();
  if (!dir) return null;
  const userdata = path.join(dir, 'userdata');
  if (!fs.existsSync(userdata)) return null;
  const accounts = fs.readdirSync(userdata).filter(n => /^\d+$/.test(n));
  for (const acc of accounts) {
    const shortcuts = path.join(userdata, acc, 'config', 'shortcuts.vdf');
    if (fs.existsSync(shortcuts)) return shortcuts;
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Fenêtre
// ═══════════════════════════════════════════════════════════════
ipcMain.on('win-minimize', () => mainWindow?.minimize());
ipcMain.on('win-maximize', () => mainWindow?.isMaximized() ? mainWindow.unmaximize() : mainWindow?.maximize());
ipcMain.on('win-close', () => {
  const s = store.getSettings();
  if (s.closeToTray !== false) {
    mainWindow?.hide();
    if (!trayHintShown) {
      trayHintShown = true;
      new Notification({ title: APP_NAME, body: 'Still running in the tray.' }).show();
    }
  } else {
    app.quit();
  }
});
ipcMain.on('win-toggle-fullscreen', () => mainWindow?.setFullScreen(!mainWindow.isFullScreen()));
ipcMain.on('win-set-always-on-top', (_e, v) => mainWindow?.setAlwaysOnTop(!!v));
ipcMain.on('win-set-bounds', (_e, b) => mainWindow?.setBounds(b));
ipcMain.on('win-set-title', (_e, t) => mainWindow?.setTitle(t));
ipcMain.on('win-set-progress', (_e, v) => mainWindow?.setProgressBar(Number(v) || -1));
ipcMain.on('win-flash', () => mainWindow?.flashFrame(true));
ipcMain.handle('win-get-bounds', () => mainWindow?.getBounds() || null);

ipcMain.on('open-external', (_e, url) => { try { shell.openExternal(url); } catch {} });
ipcMain.on('open-path', (_e, p) => { try { shell.openPath(p); } catch {} });

ipcMain.handle('open-trailer', async (_e, { videoId, title }) => {
  if (trailerWindow && !trailerWindow.isDestroyed()) trailerWindow.close();
  trailerWindow = new BrowserWindow({
    width: 960, height: 600,
    title: `Trailer — ${title}`,
    backgroundColor: '#0a0a0a',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  trailerWindow.loadURL(`http://127.0.0.1:${trailerServerPort}/trailer.html?video=${encodeURIComponent(videoId)}&title=${encodeURIComponent(title)}`);
  trailerWindow.on('closed', () => { trailerWindow = null; });
  return { ok: true };
});

ipcMain.handle('get-trailer-port', () => trailerServerPort);

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — App / système
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('get-app-info', () => ({ name: APP_NAME, id: APP_ID, version: app.getVersion() }));
ipcMain.handle('get-app-version', () => app.getVersion());
ipcMain.handle('get-locale', () => app.getLocale());
ipcMain.handle('get-timezone', () => Intl.DateTimeFormat().resolvedOptions().timeZone);
ipcMain.handle('get-hostname', () => os.hostname());
ipcMain.handle('get-username', () => os.userInfo().username);
ipcMain.handle('get-home-dir', () => app.getPath('home'));
ipcMain.handle('get-temp-dir', () => app.getPath('temp'));
ipcMain.handle('get-app-path', () => app.getAppPath());
ipcMain.handle('get-user-data-path', () => app.getPath('userData'));
ipcMain.handle('get-logs-path', () => getLogsDir());
ipcMain.handle('get-resources-path', () => app.isPackaged ? process.resourcesPath : path.join(__dirname, 'resources'));
ipcMain.handle('get-executable-path', () => process.execPath);

ipcMain.on('open-logs', () => shell.openPath(getLogsDir()));
ipcMain.on('open-user-data', () => shell.openPath(app.getPath('userData')));
ipcMain.on('open-app-path', () => shell.openPath(app.getAppPath()));
ipcMain.on('open-resources', () => shell.openPath(app.isPackaged ? process.resourcesPath : path.join(__dirname, 'resources')));

ipcMain.on('restart-app', () => { app.relaunch(); app.quit(); });
ipcMain.on('relaunch-app', () => { app.relaunch(); app.quit(); });
ipcMain.on('quit-app', () => app.quit());

ipcMain.on('toggle-dev-tools', () => mainWindow?.webContents.toggleDevTools());
ipcMain.on('open-dev-tools', () => mainWindow?.webContents.openDevTools({ mode: 'detach' }));
ipcMain.on('reload-window', () => mainWindow?.webContents.reload());
ipcMain.on('force-reload-window', () => mainWindow?.webContents.reloadIgnoringCache());

ipcMain.on('set-zoom-factor', (_e, f) => mainWindow?.webContents.setZoomFactor(Number(f) || 1));
ipcMain.handle('get-zoom-factor', () => mainWindow?.webContents.getZoomFactor() || 1);

ipcMain.handle('show-notification', (_e, opts) => {
  if (!Notification.isSupported()) return false;
  const n = new Notification({ title: opts.title || APP_NAME, body: opts.body || '', icon: opts.icon });
  n.on('click', () => sendMain('notification-click', opts.data));
  n.show();
  return true;
});

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Recherche / infos jeu
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('search', async (_e, { query, page = 1, source = 'both' }) => {
  try {
    const results = [];
    const q = encodeURIComponent(query);

    if (source === 'both' || source === 'ankergames') {
      const url = `https://ankergames.net/?s=${q}${page > 1 ? `&page=${page}` : ''}`;
      const r = await fetchPage(url);
      if (r.statusCode === 200) {
        results.push(...parseAnkerGames(r.body));
      }
    }
    if (source === 'both' || source === 'steamunlocked' || source === 'steamrip') {
      const url = `https://steamunlocked.org/?s=${q}`;
      const r = await fetchPage(url);
      if (r.statusCode === 200) {
        results.push(...parseGames(r.body));
      }
    }
    return { ok: true, results };
  } catch (err) {
    return { ok: false, error: err.message, results: [] };
  }
});

ipcMain.handle('get-game-page', async (_e, url) => {
  try {
    const r = await fetchPage(url);
    if (r.statusCode !== 200) return { ok: false, error: `HTTP ${r.statusCode}` };

    const html = r.body;
    const titleM = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
    const title = titleM ? decodeHTMLEntities(titleM[1].replace(/<[^>]+>/g, '').trim()) : '';

    // Liens de téléchargement — patterns spécifiques par source
    const links = [];
    const bzzhr = [...html.matchAll(/href="(https?:\/\/(?:bzzhr|drive|mega|1fichier|pixeldrain)[^"]+)"/g)];
    for (const m of bzzhr) links.push(m[1]);

    return { ok: true, title, html, links, url };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('get-trailer-video-id', async (_e, url) => {
  try {
    const r = await fetchPage(url);
    const m = r.body.match(/(?:youtube\.com\/embed\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    return { ok: true, videoId: m ? m[1] : null };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('fetch-upcoming', async () => {
  try {
    const r = await fetchPage('https://steamunlocked.org/');
    return { ok: true, games: parseSteamUnlockedHome(r.body).slice(0, 20) };
  } catch (err) { return { ok: false, error: err.message, games: [] }; }
});

ipcMain.handle('fetch-gotd', async () => {
  try {
    const r = await fetchPage('https://ankergames.net/');
    return { ok: true, games: parseAnkerGames(r.body).slice(0, 12) };
  } catch (err) { return { ok: false, error: err.message, games: [] }; }
});

ipcMain.handle('fetch-discovery', async (_e, page = 1) => {
  try {
    const urls = [
      `https://steamunlocked.org/page/${page}/`,
      'https://ankergames.net/',
    ];
    const all = [];
    for (const u of urls) {
      const r = await fetchPage(u);
      if (r.statusCode === 200) {
        all.push(...(u.includes('ankergames') ? parseAnkerGames(r.body) : parseSteamUnlockedHome(r.body)));
      }
    }
    return { ok: true, games: all };
  } catch (err) { return { ok: false, error: err.message, games: [] }; }
});

ipcMain.handle('fetch-discovery-all', async () => {
  try {
    const all = [];
    for (let p = 1; p <= 3; p++) {
      const r = await fetchPage(`https://steamunlocked.org/page/${p}/`);
      if (r.statusCode === 200) all.push(...parseSteamUnlockedHome(r.body));
    }
    const ag = await fetchPage('https://ankergames.net/');
    if (ag.statusCode === 200) all.push(...parseAnkerGames(ag.body));
    return { ok: true, games: all };
  } catch (err) { return { ok: false, error: err.message, games: [] }; }
});

ipcMain.handle('fetch-games-list', async (_e, opts = {}) => {
  try {
    const src = opts.source || 'ankergames';
    const url = src === 'ankergames'
      ? 'https://ankergames.net/'
      : 'https://steamunlocked.org/';
    const r = await fetchPage(url);
    const games = src === 'ankergames' ? parseAnkerGames(r.body) : parseSteamUnlockedHome(r.body);
    return { ok: true, games };
  } catch (err) { return { ok: false, error: err.message, games: [] }; }
});

ipcMain.handle('fetch-page-cover', async (_e, url) => {
  try {
    const r = await fetchPage(url);
    const m = r.body.match(/<meta property="og:image" content="([^"]+)"/);
    return { ok: true, cover: m ? m[1] : null };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('resolve-bzzhr', async (_e, url) => {
  try {
    const r = await fetchPage(url, { Referer: 'https://steamunlocked.org/' });
    const m = r.body.match(/href="(https?:\/\/[^\s"]+\.(?:zip|rar|7z)[^"]*)"/i);
    return { ok: true, directUrl: m ? m[1] : null };
  } catch (err) { return { ok: false, error: err.message }; }
});

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Bibliothèque
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('get-library', () => ({ ok: true, library: store.getLibrary() }));

ipcMain.handle('get-library-entry', (_e, id) => ({ ok: true, entry: store.getLibraryEntry(id) }));

ipcMain.handle('get-library-size', async () => {
  let total = 0;
  const lib = store.getLibrary();
  for (const g of lib) {
    if (g.installPath && fs.existsSync(g.installPath)) {
      try { total += getDirSize(g.installPath); } catch {}
    }
  }
  return { ok: true, size: total, formatted: fmtBytes(total) };
});

function getDirSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    try {
      for (const e of fs.readdirSync(current, { withFileTypes: true })) {
        const p = path.join(current, e.name);
        if (e.isDirectory()) stack.push(p);
        else { try { total += fs.statSync(p).size; } catch {} }
      }
    } catch {}
  }
  return total;
}

ipcMain.handle('scan-library', async () => {
  const gamesDir = store.getSettings().gamesDir || getDefaultGamesDir();
  const lib = store.getLibrary();
  const known = new Map(lib.map(g => [g.id, g]));
  const found = [];

  if (fs.existsSync(gamesDir)) {
    for (const entry of fs.readdirSync(gamesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const folder = path.join(gamesDir, entry.name);
      if (known.has(entry.name)) continue;
      const exes = listExecutables(folder);
      if (exes.length === 0) {
        // Check one level deeper
        for (const sub of fs.readdirSync(folder, { withFileTypes: true })) {
          if (sub.isDirectory()) {
            const subExes = listExecutables(path.join(folder, sub.name));
            if (subExes.length) { exes.push(...subExes); break; }
          }
        }
      }
      if (exes.length > 0) {
        found.push({
          id: entry.name,
          title: entry.name.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
          installPath: folder,
          status: 'installed',
          exePath: exes[0].path,
          addedAt: fs.statSync(folder).mtimeMs,
        });
      }
    }
  }
  return { ok: true, found };
});

ipcMain.handle('remove-game', (_e, id) => {
  store.removeLibrary(id);
  sendMain('library-update', store.getLibrary());
  return { ok: true };
});

ipcMain.handle('uninstall-game', async (_e, id) => {
  const entry = store.getLibraryEntry(id);
  if (!entry) return { ok: false, error: 'Not found' };
  if (entry.installPath && fs.existsSync(entry.installPath)) {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Delete', 'Cancel'],
      defaultId: 1,
      title: 'Uninstall',
      message: `Delete "${entry.title}"?`,
      detail: `This will permanently remove ${entry.installPath}`,
    });
    if (response === 0) {
      fs.rmSync(entry.installPath, { recursive: true, force: true });
    } else {
      return { ok: false, cancelled: true };
    }
  }
  store.removeLibrary(id);
  sendMain('library-update', store.getLibrary());
  return { ok: true };
});

ipcMain.handle('launch-game', async (_e, id) => {
  const entry = store.getLibraryEntry(id);
  if (!entry) return { ok: false, error: 'Not found' };

  let exePath = entry.exePath;
  if (!exePath || !fs.existsSync(exePath)) {
    const exes = listExecutables(entry.installPath);
    if (exes.length === 0) return { ok: false, error: 'No executable found' };
    exePath = exes[0].path;
  }

  const args = (entry.launchArgs || '').split(' ').filter(Boolean);
  try {
    const res = await launchExecutable(exePath, args, path.dirname(exePath), id, entry.title);
    return { ok: true, ...res };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('launch-game-now', (_e, id) => {
  // Lance immédiatement sans config additionnelle
  return ipcMain.emit ? null : null;
});

ipcMain.handle('list-exes', (_e, dir) => ({ ok: true, exes: listExecutables(dir) }));

ipcMain.handle('pick-exe', async () => {
  const { filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Select executable',
    properties: ['openFile'],
    filters: [{ name: 'Executables', extensions: ['exe', 'bat', 'cmd'] }],
  });
  return { ok: filePaths.length > 0, path: filePaths[0] || null };
});

ipcMain.handle('set-launch-config', (_e, opts) => {
  store.upsertLibrary(opts.id, {
    exePath: opts.exePath,
    launchArgs: opts.args || '',
  });
  sendMain('library-update', store.getLibrary());
  return { ok: true };
});

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Wishlist
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('get-wishlist', () => ({ ok: true, wishlist: store.getWishlist() }));
ipcMain.handle('is-wishlisted', (_e, id) => ({ ok: true, wishlisted: store.isWishlisted(id) }));
ipcMain.handle('toggle-wishlist', (_e, game) => {
  const now = store.toggleWishlist(game);
  return { ok: true, wishlisted: now };
});

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Téléchargements
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('start-download', async (_e, opts) => {
  const { gameId, title, fileUrl, filename, destDir, refererUrl, cookies } = opts;
  const finalDir = destDir || store.getSettings().gamesDir || getDefaultGamesDir();

  store.upsertLibrary(gameId, {
    title,
    status: 'downloading',
    statusMsg: 'Starting…',
    fileUrl,
    filename,
    zipPath: path.join(finalDir, filename),
    addedAt: Date.now(),
  });

  try {
    await aria2Download({ fileUrl, destDir: finalDir, filename, refererUrl, cookies, gameId, title });

    store.upsertLibrary(gameId, { status: 'extracting', statusMsg: 'Extracting…' });
    sendMain('library-update', store.getLibrary());

    const check = inspectArchive(path.join(finalDir, filename));
    if (!check.ok) {
      store.upsertLibrary(gameId, {
        status: check.truncated ? 'paused' : 'failed',
        statusMsg: check.reason,
      });
      sendMain('library-update', store.getLibrary());
      return { ok: false, reason: check.reason };
    }

    await extractArchive(path.join(finalDir, filename), finalDir);
    store.upsertLibrary(gameId, { status: 'installed', statusMsg: 'Ready', installPath: finalDir });

    // Suppression de l'archive après extraction
    if (store.getSettings().deleteArchiveAfterExtract !== false) {
      try { fs.unlinkSync(path.join(finalDir, filename)); } catch {}
    }
    sendMain('library-update', store.getLibrary());
    return { ok: true };
  } catch (err) {
    store.upsertLibrary(gameId, { status: 'failed', statusMsg: err.message });
    sendMain('library-update', store.getLibrary());
    return { ok: false, reason: err.message };
  }
});

ipcMain.handle('cancel-download', (_e, id) => {
  const entry = activeDownloads.get(id);
  if (entry && entry.proc) {
    try { entry.proc.kill(); } catch {}
    activeDownloads.delete(id);
  }
  store.upsertLibrary(id, { status: 'cancelled', statusMsg: 'Cancelled' });
  sendMain('library-update', store.getLibrary());
  return { ok: true };
});

ipcMain.handle('pause-download', (_e, id) => {
  const entry = activeDownloads.get(id);
  if (entry && entry.proc) {
    try { entry.proc.kill('SIGSTOP'); } catch {}
    store.upsertLibrary(id, { status: 'paused', statusMsg: 'Paused' });
    sendMain('library-update', store.getLibrary());
  }
  return { ok: true };
});

ipcMain.handle('resume-download', async (_e, id) => {
  const entry = store.getLibraryEntry(id);
  if (!entry) return { ok: false, error: 'Not found' };
  const opts = {
    gameId: id, title: entry.title,
    fileUrl: entry.fileUrl,
    filename: entry.filename,
    destDir: path.dirname(entry.zipPath),
  };
  return ipcMain.emit ? null : null; // délégué à start-download via renderer
});

ipcMain.handle('retry-extract', async (_e, id) => {
  const entry = store.getLibraryEntry(id);
  if (!entry) return { ok: false, error: 'Not found' };
  if (!fs.existsSync(entry.zipPath)) return { ok: false, error: 'Archive not found' };

  store.upsertLibrary(id, { status: 'extracting', statusMsg: 'Extracting…' });
  sendMain('library-update', store.getLibrary());

  try {
    await extractArchive(entry.zipPath, path.dirname(entry.zipPath));
    store.upsertLibrary(id, { status: 'installed', statusMsg: 'Ready', installPath: path.dirname(entry.zipPath) });
    sendMain('library-update', store.getLibrary());
    return { ok: true };
  } catch (err) {
    store.upsertLibrary(id, { status: 'extract-failed', statusMsg: err.message });
    sendMain('library-update', store.getLibrary());
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('get-download-queue', () => {
  return { ok: true, queue: store.getLibrary().filter(g => ['downloading', 'paused', 'extracting', 'preparing'].includes(g.status)) };
});

ipcMain.handle('clear-download-queue', () => {
  const lib = store.getLibrary();
  for (const g of lib) {
    if (['downloading', 'paused', 'extracting', 'preparing', 'failed'].includes(g.status)) {
      const entry = activeDownloads.get(g.id);
      if (entry && entry.proc) try { entry.proc.kill(); } catch {}
      store.removeLibrary(g.id);
    }
  }
  sendMain('library-update', store.getLibrary());
  return { ok: true };
});

ipcMain.handle('get-download-history', () => ({ ok: true, history: store.getLibrary() }));

ipcMain.handle('get-archive-info', (_e, p) => {
  try {
    const s = fs.statSync(p);
    return { ok: true, size: s.size, formatted: fmtBytes(s.size), modified: s.mtimeMs };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('validate-archive', (_e, p) => inspectArchive(p, 0));

ipcMain.handle('get-free-space', (_e, dir) => {
  try {
    const stats = fs.statfsSync(dir);
    const free = stats.bavail * stats.bsize;
    return { ok: true, free, formatted: fmtBytes(free) };
  } catch (err) { return { ok: false, error: err.message }; }
});

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Réglages
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('get-settings', () => ({ ok: true, settings: store.getSettings() }));
ipcMain.handle('save-settings', (_e, patch) => ({ ok: true, settings: store.saveSettings(patch) }));
ipcMain.handle('reset-settings', () => ({ ok: true, settings: store.saveSettings({}) }));

ipcMain.handle('pick-folder', async () => {
  const { filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Select folder',
    properties: ['openDirectory', 'createDirectory'],
  });
  return { ok: filePaths.length > 0, path: filePaths[0] || null };
});

ipcMain.handle('uninstall-app', async (_e, opts) => {
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    buttons: ['Uninstall', 'Cancel'],
    defaultId: 1,
    title: 'Uninstall PlainOS',
    message: 'Uninstall PlainOS?',
    detail: opts?.keepData ? 'Library and settings will be kept.' : 'All data will be removed.',
  });
  if (response !== 0) return { ok: false, cancelled: true };
  if (!opts?.keepData) {
    try { fs.rmSync(app.getPath('userData'), { recursive: true, force: true }); } catch {}
  }
  app.quit();
  return { ok: true };
});

ipcMain.handle('get-theme', () => ({ ok: true, theme: store.getSettings().theme || 'carbon' }));
ipcMain.handle('set-theme', (_e, t) => {
  store.saveSettings({ theme: t });
  sendMain('theme-change', t);
  return { ok: true };
});
ipcMain.handle('get-themes', () => ({ ok: true, themes: ['carbon', 'midnight', 'aurora', 'sunset', 'ocean', 'candy', 'galaxy'] }));

ipcMain.handle('get-language', () => ({ ok: true, language: store.getSettings().language || 'en' }));
ipcMain.handle('set-language', (_e, l) => {
  store.saveSettings({ language: l });
  sendMain('language-change', l);
  return { ok: true };
});
ipcMain.handle('get-languages', () => ({ ok: true, languages: ['en', 'fr', 'es', 'de', 'pt', 'it'] }));

ipcMain.handle('get-accent-color', () => ({ ok: true, color: store.getSettings().accent || '#60CDFF' }));
ipcMain.handle('set-accent-color', (_e, c) => { store.saveSettings({ accent: c }); return { ok: true }; });

// Continue pour les autres getters/setters de réglages (fontSize, sidebar, alwaysOnTop, etc.)
['fontSize', 'sidebarWidth', 'alwaysOnTop', 'minimizeToTray', 'closeToTray',
 'startMinimized', 'autoStart', 'autoUpdate', 'updateChannel', 'betaUpdates',
 'telemetry', 'analytics', 'crashReports', 'logLevel'].forEach(key => {
  ipcMain.handle(`get-${key.replace(/([A-Z])/g, '-$1').toLowerCase()}`, () => ({
    ok: true,
    value: store.getSettings()[key],
  }));
  ipcMain.handle(`set-${key.replace(/([A-Z])/g, '-$1').toLowerCase()}`, (_e, v) => {
    store.saveSettings({ [key]: v });
    return { ok: true };
  });
});

ipcMain.handle('get-logs', () => {
  try {
    const files = fs.readdirSync(getLogsDir()).filter(f => f.endsWith('.log'));
    return { ok: true, files };
  } catch { return { ok: true, files: [] }; }
});
ipcMain.handle('clear-logs', () => {
  try {
    for (const f of fs.readdirSync(getLogsDir())) {
      fs.unlinkSync(path.join(getLogsDir(), f));
    }
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Actions jeu (Steam, redists, Goldberg)
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('add-to-steam', async (_e, opts) => {
  const shortcuts = getSteamShortcutsPath();
  if (!shortcuts) return { ok: false, error: 'Steam not found' };
  try {
    const editor = require('steam-shortcut-editor');
    const data = editor.parseFileSync(shortcuts);
    const appId = opts.appId || Math.floor(Date.now() / 1000);
    data.shortcuts = data.shortcuts || {};
    data.shortcuts[appId] = {
      AppName: opts.name,
      exe: `"${opts.exePath}"`,
      StartDir: `"${path.dirname(opts.exePath)}"`,
      icon: opts.iconPath || opts.exePath,
      ShortcutPath: '',
      LaunchOptions: opts.args || '',
      IsHidden: 0,
      AllowDesktopConfig: 1,
      AllowOverlay: 1,
      OpenVR: 0,
      Devkit: 0,
      DevkitGameID: '',
      DevkitOverrideAppID: 0,
      LastPlayTime: 0,
      FlatpakAppID: '',
      tags: ['PlainOS'],
    };
    editor.writeFileSync(shortcuts, data);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('add-to-steam-external', () => {
  shell.openExternal('steam://addnonsteamgame');
  return { ok: true };
});

ipcMain.handle('add-to-steam-lib', ipcMain.handlers?.['add-to-steam'] || (() => ({ ok: false })));
ipcMain.handle('remove-from-steam', () => ({ ok: false, error: 'not implemented' }));
ipcMain.handle('list-steam-shortcuts', () => {
  const shortcuts = getSteamShortcutsPath();
  if (!shortcuts) return { ok: false, shortcuts: [] };
  try {
    const editor = require('steam-shortcut-editor');
    const data = editor.parseFileSync(shortcuts);
    return { ok: true, shortcuts: Object.values(data.shortcuts || {}) };
  } catch (err) {
    return { ok: false, error: err.message, shortcuts: [] };
  }
});

ipcMain.handle('create-shortcut', async (_e, opts) => {
  const { filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Create shortcut',
    defaultPath: path.join(app.getPath('desktop'), `${opts.name}.lnk`),
    filters: [{ name: 'Shortcut', extensions: ['lnk'] }],
  });
  if (!filePath) return { ok: false, cancelled: true };
  const ps = `
    $ws = New-Object -ComObject WScript.Shell
    $s = $ws.CreateShortcut('${filePath}')
    $s.TargetPath = '${opts.exePath}'
    $s.WorkingDirectory = '${path.dirname(opts.exePath)}'
    $s.IconLocation = '${opts.iconPath || opts.exePath}'
    $s.Save()
  `;
  try {
    cp.execSync(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`);
    return { ok: true, path: filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('install-redists', async () => {
  const redists = ['vcredist_x64.exe', 'vcredist_x86.exe', 'dxwebsetup.exe'];
  const installed = [];
  for (const r of redists) {
    const p = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, 'resources'), 'redists', r);
    if (fs.existsSync(p)) {
      try {
        cp.spawn(p, ['/install', '/quiet', '/norestart'], { detached: true, stdio: 'ignore' }).unref();
        installed.push(r);
      } catch {}
    }
  }
  return { ok: true, installed };
});

ipcMain.handle('get-redists', () => {
  const dir = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, 'resources'), 'redists');
  const list = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  return { ok: true, redists: list };
});

ipcMain.handle('install-redist', async (_e, name) => {
  const p = path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, 'resources'), 'redists', name);
  if (!fs.existsSync(p)) return { ok: false, error: 'not found' };
  cp.spawn(p, ['/install', '/quiet', '/norestart'], { detached: true, stdio: 'ignore' }).unref();
  return { ok: true };
});

// Goldberg config
ipcMain.handle('get-goldberg-config', (_e, id) => {
  const entry = store.getLibraryEntry(id);
  const cfgPath = path.join(entry?.installPath || '', 'steam_settings', 'configs.main.ini');
  if (!fs.existsSync(cfgPath)) return { ok: false };
  return { ok: true, config: fs.readFileSync(cfgPath, 'utf8') };
});

ipcMain.handle('set-goldberg-config', (_e, { id, cfg }) => {
  const entry = store.getLibraryEntry(id);
  const cfgPath = path.join(entry?.installPath || '', 'steam_settings', 'configs.main.ini');
  fs.writeFileSync(cfgPath, cfg);
  return { ok: true };
});

// Achievements
ipcMain.handle('get-achievements', (_e, id) => {
  const entry = store.getLibraryEntry(id);
  const achPath = path.join(entry?.installPath || '', 'steam_settings', 'achievements.json');
  if (!fs.existsSync(achPath)) return { ok: false, achievements: [] };
  try {
    const data = JSON.parse(fs.readFileSync(achPath, 'utf8'));
    return { ok: true, achievements: data };
  } catch { return { ok: false, achievements: [] }; }
});

ipcMain.handle('get-achievement-stats', (_e, id) => {
  const entry = store.getLibraryEntry(id);
  const statsPath = path.join(entry?.installPath || '', 'steam_settings', 'stats.json');
  if (!fs.existsSync(statsPath)) return { ok: false };
  return { ok: true, stats: JSON.parse(fs.readFileSync(statsPath, 'utf8')) };
});

ipcMain.handle('unlock-achievement', (_e, { id, achId }) => {
  // Délégué à tracker
  return tracker.unlockAchievement(id, achId);
});

ipcMain.handle('get-playtime', (_e, id) => {
  const entry = store.getLibraryEntry(id);
  return { ok: true, playtime: entry?.playtime || 0 };
});

ipcMain.handle('reset-playtime', (_e, id) => {
  store.upsertLibrary(id, { playtime: 0 });
  return { ok: true };
});

// Save backup
ipcMain.handle('get-game-save-path', (_e, id) => {
  const entry = store.getLibraryEntry(id);
  const saveDir = path.join(entry?.installPath || '', 'save');
  return { ok: true, path: fs.existsSync(saveDir) ? saveDir : null };
});

ipcMain.handle('backup-game-save', async (_e, id) => {
  const entry = store.getLibraryEntry(id);
  const saveDir = path.join(entry?.installPath || '', 'save');
  if (!fs.existsSync(saveDir)) return { ok: false, error: 'No save folder' };
  const dest = path.join(getArchiveDir(), 'saves', `${id}-${Date.now()}.zip`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    cp.execSync(`"${get7zPath()}" a -tzip "${dest}" "${saveDir}\\*"`);
    return { ok: true, path: dest };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Party (EasyTier)
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('party-create', async (_e, opts) => party.create(opts));
ipcMain.handle('party-join', async (_e, opts) => party.join(opts));
ipcMain.handle('party-leave', async () => party.leave());
ipcMain.handle('party-state', () => ({ ok: true, state: party.state() }));
ipcMain.handle('party-get-members', () => ({ ok: true, members: party.members() }));
ipcMain.handle('party-kick-member', (_e, id) => party.kick(id));
ipcMain.handle('party-send-chat', (_e, msg) => party.chat(msg));
ipcMain.handle('party-get-invite', () => ({ ok: true, invite: party.invite() }));
ipcMain.handle('party-accept-invite', (_e, inv) => party.join(inv));
ipcMain.handle('party-decline-invite', () => ({ ok: true }));
ipcMain.handle('party-get-settings', () => ({ ok: true, settings: party.getSettings() }));
ipcMain.handle('party-save-settings', (_e, s) => party.saveSettings(s));
ipcMain.handle('party-get-network-interfaces', () => {
  const ifaces = os.networkInterfaces();
  const result = [];
  for (const [name, addrs] of Object.entries(ifaces)) {
    for (const a of addrs || []) {
      if (!a.internal && a.family === 'IPv4') result.push({ name, address: a.address, mac: a.mac });
    }
  }
  return { ok: true, interfaces: result };
});
ipcMain.handle('party-get-public-ip', async () => {
  try {
    const r = await fetchPage('https://api.ipify.org?format=json');
    const data = JSON.parse(r.body);
    return { ok: true, ip: data.ip };
  } catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('party-get-easytier-status', () => ({ ok: true, status: party.easyTierStatus() }));
ipcMain.handle('party-start-easytier', () => party.startEasyTier());
ipcMain.handle('party-stop-easytier', () => party.stopEasyTier());

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Tracking
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('get-tracking', () => ({ ok: true, tracking: tracker.getAll() }));
ipcMain.handle('kill-tracked-game', () => { tracker.killAll(); return { ok: true }; });
ipcMain.on('confirm-close', () => { app.quit(); });

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Updates
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('check-for-updates', async () => {
  try {
    const r = await fetchPage('https://raw.githubusercontent.com/plainos/plainos/main/version.json');
    const data = JSON.parse(r.body);
    const current = app.getVersion();
    if (data.version && data.version !== current) {
      sendMain('update-available', { version: data.version, notes: data.notes, url: data.url });
      return { ok: true, available: true, version: data.version };
    }
    return { ok: true, available: false };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('download-update', async () => {
  return { ok: false, error: 'Update download handled by external updater.exe' };
});
ipcMain.handle('install-update', () => {
  const updater = resPath('updater', 'updater.exe');
  if (fs.existsSync(updater)) {
    cp.spawn(updater, [], { detached: true, stdio: 'ignore' }).unref();
    app.quit();
    return { ok: true };
  }
  return { ok: false, error: 'updater.exe not found' };
});

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Big Picture / onboarding / trailers
// ═══════════════════════════════════════════════════════════════
ipcMain.on('open-big-picture', () => {
  if (bigPictureWindow && !bigPictureWindow.isDestroyed()) {
    bigPictureWindow.focus();
    return;
  }
  bigPictureWindow = new BrowserWindow({
    width: 1280, height: 720,
    fullscreen: true,
    backgroundColor: '#000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  bigPictureWindow.loadFile(path.join(__dirname, 'renderer', 'bigpicture.html'));
  bigPictureWindow.on('closed', () => { bigPictureWindow = null; sendMain('big-picture-state', { open: false }); });
  sendMain('big-picture-state', { open: true });
});

ipcMain.on('close-big-picture', () => {
  if (bigPictureWindow && !bigPictureWindow.isDestroyed()) bigPictureWindow.close();
});

ipcMain.handle('get-big-picture-state', () => ({ open: !!(bigPictureWindow && !bigPictureWindow.isDestroyed()) }));

ipcMain.handle('complete-onboarding', (_e, opts) => {
  store.saveSettings({ onboardingComplete: true, ...opts });
  if (onboardingWindow && !onboardingWindow.isDestroyed()) onboardingWindow.close();
  return { ok: true };
});

ipcMain.handle('is-onboarding-complete', () => ({ complete: !!store.getSettings().onboardingComplete }));

ipcMain.on('open-onboarding', () => {
  if (onboardingWindow && !onboardingWindow.isDestroyed()) { onboardingWindow.focus(); return; }
  onboardingWindow = new BrowserWindow({
    width: 800, height: 600,
    resizable: false, frame: false,
    backgroundColor: '#1A1A1A',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  onboardingWindow.loadFile(path.join(__dirname, 'renderer', 'onboarding.html'));
  onboardingWindow.on('closed', () => { onboardingWindow = null; });
});

// ═══════════════════════════════════════════════════════════════
// IPC HANDLERS — Utilitaires
// ═══════════════════════════════════════════════════════════════
ipcMain.handle('clear-cache', async () => {
  await session.defaultSession.clearCache();
  return { ok: true };
});

ipcMain.handle('get-cache-size', async () => {
  const size = await session.defaultSession.getCacheSize();
  return { ok: true, size, formatted: fmtBytes(size) };
});

ipcMain.handle('clear-temp', () => {
  try { fs.rmSync(getTempDir(), { recursive: true, force: true }); } catch {}
  return { ok: true };
});

ipcMain.handle('get-temp-size', () => {
  try { return { ok: true, size: getDirSize(getTempDir()) }; }
  catch { return { ok: true, size: 0 }; }
});

ipcMain.handle('export-config', async () => {
  const { filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export configuration',
    defaultPath: path.join(app.getPath('desktop'), 'plainos-config.json'),
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (!filePath) return { ok: false, cancelled: true };
  try {
    fs.writeFileSync(filePath, JSON.stringify(store.get(), null, 2));
    return { ok: true, path: filePath };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('import-config', async (_e, p) => {
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'));
    Object.assign(store.get(), data);
    store.save();
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('backup-data', async () => {
  const dest = path.join(app.getPath('desktop'), `plainos-backup-${Date.now()}.zip`);
  try {
    cp.execSync(`"${get7zPath()}" a -tzip "${dest}" "${app.getPath('userData')}\\*"`);
    return { ok: true, path: dest };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('restore-data', async (_e, p) => {
  try {
    cp.execSync(`"${get7zPath()}" x "${p}" -o"${app.getPath('userData')}" -y`);
    return { ok: true };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('get-system-info', () => ({
  ok: true,
  platform: process.platform,
  arch: process.arch,
  cpus: os.cpus().length,
  cpuModel: os.cpus()[0]?.model || '',
  totalMem: os.totalmem(),
  freeMem: os.freemem(),
  hostname: os.hostname(),
  release: os.release(),
  uptime: os.uptime(),
}));

ipcMain.handle('get-disk-space', () => {
  try {
    const stats = fs.statfsSync(app.getPath('userData'));
    return {
      ok: true,
      total: stats.blocks * stats.bsize,
      free: stats.bavail * stats.bsize,
      used: (stats.blocks - stats.bavail) * stats.bsize,
    };
  } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('get-battery-status', () => {
  try {
    const { execSync } = cp;
    const out = execSync('powershell -Command "(Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining, BatteryStatus | ConvertTo-Json -Compress)"').toString().trim();
    return { ok: true, battery: JSON.parse(out) };
  } catch (err) { return { ok: false, error: err.message }; }
});

// ═══════════════════════════════════════════════════════════════
// CRÉATION DE LA FENÊTRE PRINCIPALE
// ═══════════════════════════════════════════════════════════════
function createMainWindow() {
  const saved = store.getSettings().windowBounds;

  mainWindow = new BrowserWindow({
    width: saved?.width || 1280,
    height: saved?.height || 800,
    x: saved?.x, y: saved?.y,
    minWidth: 900, minHeight: 600,
    frame: false,
    backgroundColor: '#1A1A1A',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => {
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    mainWindow.show();
  });

  mainWindow.on('maximize', () => sendMain('window-state', { maximized: true }));
  mainWindow.on('unmaximize', () => sendMain('window-state', { maximized: false }));
  mainWindow.on('focus', () => sendMain('window-focus'));
  mainWindow.on('blur', () => sendMain('window-blur'));
  mainWindow.on('close', e => {
    const s = store.getSettings();
    if (s.closeToTray !== false && !app.isQuiting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('resize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      store.saveSettings({ windowBounds: mainWindow.getBounds() });
    }
  });
}

function createSplash() {
  splashWindow = new BrowserWindow({
    width: 400, height: 300,
    frame: false, resizable: false,
    backgroundColor: '#1A1A1A',
    webPreferences: { contextIsolation: true },
  });
  splashWindow.loadFile(path.join(__dirname, 'renderer', 'splash.html'));
}

function createTray() {
  const iconPath = path.join(__dirname, 'resources', 'icon.ico');
  const icon = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : nativeImage.createEmpty();
  tray = new Tray(icon.resize({ width: 16, height: 16 }));

  const menu = Menu.buildFromTemplate([
    { label: 'Show PlainOS', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { type: 'separator' },
    { label: 'Big Picture', click: () => ipcMain.emit('open-big-picture') },
    { label: 'Check updates', click: () => ipcMain.emit('check-for-updates') },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuiting = true; app.quit(); } },
  ]);
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(menu);
  tray.on('click', () => { mainWindow?.show(); mainWindow?.focus(); });
}

// ═══════════════════════════════════════════════════════════════
// LIFECYCLE
// ═══════════════════════════════════════════════════════════════
app.whenReady().then(() => {
  store.resetInterrupted();
  createSplash();

  // Init modules lourds après le splash
  setTimeout(() => {
    createMainWindow();
    createTray();
    tracker.start();
    party.init();
  }, 600);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('before-quit', () => {
  app.isQuiting = true;
  tracker.stop();
  party.leave();
  for (const [, entry] of activeDownloads) {
    if (entry.proc) try { entry.proc.kill(); } catch {}
  }
  try { trailerServer.close(); } catch {}
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});
