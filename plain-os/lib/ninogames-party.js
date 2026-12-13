'use strict';

/**
 * Transport de party NinoGames adapté à Plain OS : EasyTier relie les membres
 * à un LAN privé. Plain OS n'intègre ni ne télécharge de jeu, de mod ou de
 * serveur de jeu; seul le binaire officiel EasyTier peut être récupéré à la
 * demande dans les releases GitHub du projet EasyTier.
 *
 * Différences volontaires par rapport au lanceur NinoGames : le core est lancé
 * directement par l’utilisateur courant, sans Start-Process -Verb RunAs,
 * élévation UAC, taskkill global, ni suppression d’un EasyTier tiers. PowerShell
 * n’est utilisé que pour Expand-Archive, sans privilèges, sur Windows.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const HOST_IP = '10.244.244.1';
const SUBNET_PREFIX = '10.244.244.';
const RPC_PORTAL = '127.0.0.1:15888';
const PUBLIC_RELAYS = ['tcp://225284.xyz:11010'];
const GITHUB_LATEST_API = 'https://api.github.com/repos/EasyTier/EasyTier/releases/latest';
const CORE_READY_TIMEOUT_MS = 45000;
const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024;

function randHex(bytes, cryptoDep = crypto) {
  return cryptoDep.randomBytes(bytes).toString('hex');
}

function generatePartyCode(cryptoDep = crypto) {
  const networkName = randHex(4, cryptoDep);
  const networkSecret = randHex(6, cryptoDep);
  return { networkName, networkSecret, code: `${networkName}-${networkSecret}` };
}

function parsePartyCode(value) {
  const code = String(value || '').trim();
  const match = /^([a-f0-9]{8})-([a-f0-9]{12})$/i.exec(code);
  if (!match) return null;
  return { networkName: match[1].toLowerCase(), networkSecret: match[2].toLowerCase() };
}

function randomClientIp(exclude = [], cryptoDep = crypto) {
  const taken = new Set(exclude);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const host = 2 + (cryptoDep.randomBytes(2).readUInt16BE(0) % 249);
    const address = `${SUBNET_PREFIX}${host}`;
    if (!taken.has(address)) return address;
  }
  return `${SUBNET_PREFIX}${2 + (cryptoDep.randomBytes(2).readUInt16BE(0) % 249)}`;
}

function hasExited(proc) {
  return Boolean(proc) && proc.exitCode !== null && proc.exitCode !== undefined;
}

function createPartyService(options = {}) {
  const app = options.app || null;
  const net = options.net || null;
  const fsDep = options.fs || fs;
  const pathDep = options.path || path;
  const osDep = options.os || os;
  const cryptoDep = options.crypto || crypto;
  const spawnDep = options.spawn || spawn;
  const platform = options.platform || process.platform;
  const arch = options.arch || osDep.arch();
  const env = options.env || process.env;
  const setTimeoutDep = options.setTimeout || setTimeout;
  const clearTimeoutDep = options.clearTimeout || clearTimeout;
  const setIntervalDep = options.setInterval || setInterval;
  const clearIntervalDep = options.clearInterval || clearInterval;
  const bundledDir = options.bundledDir || (() => {
    if (!app) return '';
    return app.isPackaged
      ? pathDep.join(process.resourcesPath, 'easytier')
      : pathDep.join(__dirname, '..', 'resources', 'easytier');
  })();
  const userDataDir = options.userDataDir || (() => {
    try { return app && app.getPath('userData'); } catch { return ''; }
  })();
  const tempDir = options.tempDir || (() => {
    try { return app && app.getPath('temp'); } catch { return osDep.tmpdir(); }
  })();

  let coreProc = null;
  let installingPromise = null;
  let logPollTimer = null;
  let state = freshState();

  function freshState() {
    return {
      role: null,
      networkName: null,
      networkSecret: null,
      code: null,
      selfIp: null,
      status: 'idle',
      log: [],
      error: null,
    };
  }

  function binaryNames() {
    const suffix = platform === 'win32' ? '.exe' : '';
    return { core: `easytier-core${suffix}`, cli: `easytier-cli${suffix}` };
  }

  function directoryHasBinaries(dir) {
    if (!dir) return false;
    const names = binaryNames();
    const isExecutableFile = (filePath) => {
      try {
        if (!fsDep.existsSync(filePath)) return false;
        return typeof fsDep.statSync === 'function' ? fsDep.statSync(filePath).isFile() : true;
      } catch {
        return false;
      }
    };
    return isExecutableFile(pathDep.join(dir, names.core)) && isExecutableFile(pathDep.join(dir, names.cli));
  }

  function getDownloadedDir() {
    return userDataDir ? pathDep.join(userDataDir, 'easytier') : '';
  }

  function getSystemEasyTierDir() {
    const searchPath = String(env.PATH || '').split(pathDep.delimiter || path.delimiter).filter(Boolean);
    return searchPath.find((directory) => directoryHasBinaries(directory)) || '';
  }

  function getEasyTierDir() {
    if (directoryHasBinaries(bundledDir)) return bundledDir;
    const downloaded = getDownloadedDir();
    if (directoryHasBinaries(downloaded)) return downloaded;
    return getSystemEasyTierDir() || downloaded;
  }

  function getCorePath() {
    return pathDep.join(getEasyTierDir(), binaryNames().core);
  }

  function getCliPath() {
    return pathDep.join(getEasyTierDir(), binaryNames().cli);
  }

  function isEasyTierInstalled() {
    return directoryHasBinaries(getEasyTierDir());
  }

  function emitProgress(onProgress, phase, extra = {}) {
    if (typeof onProgress === 'function') onProgress({ phase, ...extra });
  }

  function requestJson(url) {
    return new Promise((resolve, reject) => {
      if (!net || typeof net.request !== 'function') {
        reject(new Error('Le transport réseau Electron est indisponible.'));
        return;
      }
      const req = net.request({ url, method: 'GET', redirect: 'follow' });
      req.setHeader('User-Agent', 'PlainOS-NinoGames-Multiplayer');
      req.setHeader('Accept', 'application/vnd.github+json');
      let body = '';
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      req.on('response', (res) => {
        if (res.statusCode >= 400) {
          fail(new Error(`GitHub a répondu HTTP ${res.statusCode}.`));
          return;
        }
        res.on('data', (chunk) => { body += chunk.toString('utf8'); });
        res.on('end', () => {
          if (settled) return;
          try {
            const parsed = JSON.parse(body);
            settled = true;
            resolve(parsed);
          } catch (error) {
            fail(new Error(`Réponse EasyTier invalide : ${error.message}`));
          }
        });
        res.on('error', fail);
      });
      req.on('error', fail);
      req.end();
    });
  }

  function downloadFile(url, destination, onProgress) {
    return new Promise((resolve, reject) => {
      if (!net || typeof net.request !== 'function') {
        reject(new Error('Le transport réseau Electron est indisponible.'));
        return;
      }
      fsDep.mkdirSync(pathDep.dirname(destination), { recursive: true });
      const file = fsDep.createWriteStream(destination);
      const req = net.request({ url, method: 'GET', redirect: 'follow' });
      req.setHeader('User-Agent', 'PlainOS-NinoGames-Multiplayer');
      let received = 0;
      let total = 0;
      let settled = false;
      let fileFinished = false;

      const cleanup = (error) => {
        if (settled) return;
        settled = true;
        try { req.abort(); } catch { /* request may already be closed */ }
        try { file.destroy(); } catch { /* ignore */ }
        try { fsDep.unlinkSync(destination); } catch { /* ignore */ }
        reject(error);
      };
      file.on('error', cleanup);
      req.on('error', cleanup);
      req.on('response', (res) => {
        if (res.statusCode >= 400) {
          cleanup(new Error(`Téléchargement EasyTier impossible (HTTP ${res.statusCode}).`));
          return;
        }
        const rawTotal = res.headers && res.headers['content-length'];
        total = Number(Array.isArray(rawTotal) ? rawTotal[0] : rawTotal) || 0;
        if (total > MAX_DOWNLOAD_BYTES) {
          cleanup(new Error('Archive EasyTier trop volumineuse (limite 100 Mio).'));
          return;
        }
        res.on('data', (chunk) => {
          if (settled) return;
          received += chunk.length;
          if (received > MAX_DOWNLOAD_BYTES) {
            cleanup(new Error('Archive EasyTier trop volumineuse (limite 100 Mio).'));
            return;
          }
          if (!file.write(chunk) && typeof res.pause === 'function') {
            res.pause();
            file.once('drain', () => res.resume && res.resume());
          }
          if (typeof onProgress === 'function') onProgress(received, total);
        });
        res.on('end', () => {
          if (settled) return;
          if (!received) {
            cleanup(new Error('Le téléchargement EasyTier est vide.'));
            return;
          }
          file.end(() => {
            fileFinished = true;
            if (settled) return;
            settled = true;
            resolve({ received, total });
          });
        });
        res.on('error', cleanup);
      });
      req.end();
      // A file error after the response has completed should not reject twice.
      file.on('close', () => { if (!fileFinished && !settled) cleanup(new Error('Écriture de l’archive EasyTier interrompue.')); });
    });
  }

  function extractArchive(zipPath, destination) {
    const command = platform === 'win32' ? 'powershell.exe' : 'unzip';
    const args = platform === 'win32'
      ? [
          '-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
          `try { $ErrorActionPreference = 'Stop'; Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destination.replace(/'/g, "''")}' -Force; exit 0 } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }`,
        ]
      : ['-o', zipPath, '-d', destination];
    return new Promise((resolve, reject) => {
      let proc;
      let stderr = '';
      try {
        proc = spawnDep(command, args, {
          windowsHide: true,
          stdio: ['ignore', 'ignore', 'pipe'],
        });
      } catch (error) {
        reject(new Error(`Impossible d’extraire EasyTier : ${error.message}`));
        return;
      }
      const timer = setTimeoutDep(() => {
        try { proc.kill(); } catch { /* ignore */ }
        reject(new Error('Délai dépassé pendant l’extraction d’EasyTier.'));
      }, 60000);
      if (proc.stderr) proc.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
      proc.once('error', (error) => {
        clearTimeoutDep(timer);
        reject(new Error(`Outil d’extraction indisponible : ${error.message}`));
      });
      proc.once('close', (code) => {
        clearTimeoutDep(timer);
        if (code === 0) resolve();
        else reject(new Error(stderr.trim() || `Échec de l’extraction EasyTier (code ${code}).`));
      });
    });
  }

  function findBinaryDirectory(root, names) {
    const pending = [{ dir: root, depth: 0 }];
    while (pending.length) {
      const { dir, depth } = pending.shift();
      let entries;
      try { entries = fsDep.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      const files = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name.toLowerCase()));
      if (files.has(names.core.toLowerCase()) && files.has(names.cli.toLowerCase())) return dir;
      if (depth >= 5) continue;
      for (const entry of entries) {
        if (entry.isDirectory()) pending.push({ dir: pathDep.join(dir, entry.name), depth: depth + 1 });
      }
    }
    return null;
  }

  async function ensureEasyTierInstalled(onProgress) {
    if (isEasyTierInstalled()) return { ok: true, alreadyInstalled: true };
    if (installingPromise) return installingPromise;

    installingPromise = (async () => {
      const emit = (phase, extra) => emitProgress(onProgress, phase, extra);
      let workDir = '';
      try {
        if (!['win32', 'linux', 'darwin'].includes(platform)) {
          throw new Error(`EasyTier n’est pas disponible pour la plateforme ${platform}.`);
        }
        if (!userDataDir || !tempDir) throw new Error('Dossier de données Plain OS indisponible.');
        emit('checking', { msg: 'Vérification de la dernière version officielle EasyTier…' });
        const release = await requestJson(GITHUB_LATEST_API);
        const systemName = platform === 'win32' ? 'windows' : platform === 'darwin' ? 'macos' : 'linux';
        const architecture = arch === 'arm64' ? (platform === 'win32' ? 'arm64' : 'aarch64') : 'x86_64';
        const pattern = new RegExp(`^easytier-${systemName}-${architecture}-v.*\\.zip$`, 'i');
        const assets = Array.isArray(release && release.assets) ? release.assets : [];
        const asset = assets.find((item) => item && pattern.test(String(item.name || '')));
        if (!asset || typeof asset.browser_download_url !== 'string' ||
            !/^https:\/\/github\.com\/EasyTier\/EasyTier\/releases\/download\//i.test(asset.browser_download_url)) {
          throw new Error(`Aucune archive EasyTier officielle pour ${platform}/${arch}. Téléchargez-la depuis https://github.com/EasyTier/EasyTier/releases.`);
        }

        fsDep.mkdirSync(userDataDir, { recursive: true });
        fsDep.mkdirSync(tempDir, { recursive: true });
        workDir = fsDep.mkdtempSync(pathDep.join(tempDir, 'plain-os-easytier-'));
        const zipPath = pathDep.join(workDir, 'easytier.zip');
        const extractedDir = pathDep.join(workDir, 'extracted');
        const installDir = getDownloadedDir();
        const stagingDir = pathDep.join(workDir, 'install');
        emit('downloading', { msg: `Téléchargement de ${asset.name}…`, pct: 0 });
        let lastPct = -1;
        await downloadFile(asset.browser_download_url, zipPath, (received, total) => {
          const pct = total > 0 ? Math.min(100, Math.round(received / total * 100)) : null;
          if (pct !== lastPct) {
            lastPct = pct;
            emit('downloading', { msg: `Téléchargement de ${asset.name}…`, pct, received, total });
          }
        });

        emit('extracting', { msg: 'Vérification et extraction de l’archive EasyTier…' });
        fsDep.mkdirSync(extractedDir, { recursive: true });
        await extractArchive(zipPath, extractedDir);
        const names = binaryNames();
        const binaryDir = findBinaryDirectory(extractedDir, names);
        if (!binaryDir) throw new Error('L’archive officielle ne contient pas easytier-core et easytier-cli.');
        fsDep.mkdirSync(stagingDir, { recursive: true });
        fsDep.cpSync(binaryDir, stagingDir, { recursive: true, force: true });
        if (platform !== 'win32') {
          fsDep.chmodSync(pathDep.join(stagingDir, names.core), 0o755);
          fsDep.chmodSync(pathDep.join(stagingDir, names.cli), 0o755);
        }
        fsDep.rmSync(installDir, { recursive: true, force: true });
        fsDep.renameSync(stagingDir, installDir);
        if (!isEasyTierInstalled()) throw new Error('EasyTier a été extrait, mais ses exécutables ne sont pas accessibles.');
        emit('done', { msg: `EasyTier ${release.tag_name || ''} prêt.` });
        return { ok: true, version: String(release.tag_name || '') };
      } catch (error) {
        emit('error', { msg: error.message });
        return { error: error.message };
      } finally {
        if (workDir) {
          try { fsDep.rmSync(workDir, { recursive: true, force: true }); } catch { /* nettoyage best-effort */ }
        }
        installingPromise = null;
      }
    })();

    return installingPromise;
  }

  function pushLog(line, onEvent) {
    state.log.push(String(line));
    if (state.log.length > 200) state.log.shift();
    if (typeof onEvent === 'function') onEvent({ type: 'log', line: String(line) });
  }

  function runCli(args, timeoutMs = 5000) {
    return new Promise((resolve) => {
      const cli = getCliPath();
      if (!fsDep.existsSync(cli)) {
        resolve({ code: -1, stdout: '', stderr: 'easytier-cli introuvable' });
        return;
      }
      let proc;
      let stdout = '';
      let stderr = '';
      let settled = false;
      let timer = null;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeoutDep(timer);
        resolve(result);
      };
      try {
        proc = spawnDep(cli, args, {
          cwd: pathDep.dirname(cli),
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (error) {
        finish({ code: -1, stdout, stderr: error.message });
        return;
      }
      timer = setTimeoutDep(() => {
        try { proc.kill(); } catch { /* ignore */ }
        finish({ code: -1, stdout, stderr: stderr || 'délai RPC dépassé' });
      }, timeoutMs);
      if (proc.stdout) proc.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
      if (proc.stderr) proc.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
      proc.once('error', (error) => finish({ code: -1, stdout, stderr: error.message }));
      proc.once('close', (code) => finish({ code, stdout, stderr }));
    });
  }

  async function probeCoreIp() {
    const result = await runCli(['-p', RPC_PORTAL, '-o', 'json', 'node'], 4000);
    if (result.code !== 0) return null;
    try {
      const info = JSON.parse(result.stdout);
      const address = info && (info.ipv4_addr || info.node?.ipv4_addr);
      return typeof address === 'string' ? address.split('/')[0] : null;
    } catch {
      return null;
    }
  }

  async function waitForCore(expectedIp, proc, timeoutMs, onEvent) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (coreProc !== proc || hasExited(proc)) return false;
      const currentIp = await probeCoreIp();
      if (currentIp === expectedIp && coreProc === proc && !hasExited(proc)) return true;
      if (coreProc !== proc || hasExited(proc)) return false;
      await new Promise((resolve) => setTimeoutDep(resolve, 700));
    }
    pushLog('Délai de démarrage EasyTier dépassé.', onEvent);
    return false;
  }

  async function stopOwnedCore() {
    if (logPollTimer) {
      clearIntervalDep(logPollTimer);
      logPollTimer = null;
    }
    const proc = coreProc;
    coreProc = null;
    if (!proc || hasExited(proc)) return true;
    try { proc.kill('SIGTERM'); } catch { /* ignore */ }
    const exited = await new Promise((resolve) => {
      let done = false;
      const timer = setTimeoutDep(() => finish(false), 5000);
      function finish(value) {
        if (done) return;
        done = true;
        clearTimeoutDep(timer);
        proc.removeListener('exit', onExit);
        resolve(value);
      }
      const onExit = () => finish(true);
      proc.once('exit', onExit);
      if (hasExited(proc)) finish(true);
    });
    if (!exited) {
      try { proc.kill(); } catch { /* ignore */ }
    }
    return exited;
  }

  async function startCore({ networkName, networkSecret, ip, onEvent }) {
    if (!isEasyTierInstalled()) throw new Error('EasyTier n’est pas installé.');
    const stopped = await stopOwnedCore();
    if (!stopped) throw new Error('Le processus EasyTier précédent ne s’est pas arrêté.');
    const corePath = getCorePath();
    const cliPath = getCliPath();
    const args = [
      '-i', `${ip}/24`,
      '--network-name', networkName,
      '--network-secret', networkSecret,
      '--private-mode', 'true',
      '-r', RPC_PORTAL,
      '--multi-thread', 'true',
      '--latency-first', 'true',
    ];
    for (const relay of PUBLIC_RELAYS) args.push('-p', relay);
    pushLog(`Démarrage EasyTier (${platform}/${arch}) sur ${ip}/24.`, onEvent);

    let proc;
    try {
      proc = spawnDep(corePath, args, {
        cwd: pathDep.dirname(corePath),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...env },
      });
    } catch (error) {
      throw new Error(`Impossible de démarrer EasyTier : ${error.message}`);
    }
    coreProc = proc;
    let stderr = '';
    if (proc.stdout) proc.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      text.split(/\r?\n/).filter(Boolean).forEach((line) => pushLog(line, onEvent));
    });
    if (proc.stderr) proc.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stderr += text;
      text.split(/\r?\n/).filter(Boolean).forEach((line) => pushLog(line, onEvent));
    });
    proc.once('error', (error) => {
      if (coreProc === proc) {
        coreProc = null;
        state.status = 'error';
        state.error = `Impossible de démarrer EasyTier : ${error.message}`;
      }
      if (typeof onEvent === 'function') onEvent({ type: 'exit', error: error.message });
    });
    proc.once('exit', (code) => {
      if (coreProc !== proc) return;
      coreProc = null;
      if (logPollTimer) {
        clearIntervalDep(logPollTimer);
        logPollTimer = null;
      }
      if (state.status !== 'idle') {
        const privilegeHint = platform === 'win32'
          ? ' Sur Windows, l’adaptateur EasyTier peut nécessiter des droits déjà accordés; Plain OS ne déclenche pas d’invite UAC.'
          : '';
        state.status = 'error';
        state.error = stderr.trim() || `EasyTier s’est arrêté (code ${code}).${privilegeHint}`;
      }
      if (typeof onEvent === 'function') onEvent({ type: 'exit', code });
    });

    await new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        proc.removeListener('spawn', onSpawn);
        proc.removeListener('error', onError);
      };
      const onSpawn = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      const onError = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      proc.once('spawn', onSpawn);
      proc.once('error', onError);
    });

    const ready = await waitForCore(ip, proc, CORE_READY_TIMEOUT_MS, onEvent);
    if (!ready || coreProc !== proc || hasExited(proc)) {
      const detail = state.error || stderr.trim();
      await stopOwnedCore();
      if (detail) throw new Error(detail);
      if (platform === 'win32') {
        throw new Error('EasyTier ne répond pas. Vérifiez que l’adaptateur virtuel peut démarrer; Plain OS ne demande pas d’élévation UAC.');
      }
      throw new Error('EasyTier ne répond pas sur son interface RPC.');
    }
    return true;
  }

  async function listMembers() {
    if (!isEasyTierInstalled()) return { ok: false, members: [], error: 'EasyTier n’est pas installé.' };
    const result = await runCli(['-p', RPC_PORTAL, '-o', 'json', 'peer', 'list'], 5000);
    if (result.code !== 0 || !result.stdout.trim()) {
      return { ok: false, members: [], error: result.stderr || 'Liste des membres indisponible.' };
    }
    try {
      const parsed = JSON.parse(result.stdout);
      let items = Array.isArray(parsed) ? parsed : [];
      if (items.length && items.every((item) => Array.isArray(item && item.result))) {
        items = items.flatMap((item) => item.result);
      }
      const members = items
        .filter((item) => item && typeof item.ipv4 === 'string' && item.ipv4.startsWith(SUBNET_PREFIX))
        .map((item) => ({
          ip: item.ipv4,
          hostname: String(item.hostname || '').trim() || null,
          isSelf: item.cost === 'Local',
          latencyMs: item.lat_ms && item.lat_ms !== '-' ? item.lat_ms : null,
        }));
      return { ok: true, members };
    } catch (error) {
      return { ok: false, members: [], error: `Réponse EasyTier invalide : ${error.message}` };
    }
  }

  async function hasIpConflict(address) {
    const result = await listMembers();
    return result.ok && result.members.some((member) => member.ip === address && !member.isSelf);
  }

  async function hostParty(onEvent, onProgress) {
    if (state.status === 'connected' || state.status === 'connecting') {
      return { error: 'Quittez d’abord la party en cours.' };
    }
    const installed = await ensureEasyTierInstalled(onProgress);
    if (!installed.ok) return { error: installed.error };
    const party = generatePartyCode(cryptoDep);
    state = freshState();
    state.role = 'host';
    state.networkName = party.networkName;
    state.networkSecret = party.networkSecret;
    state.code = party.code;
    state.selfIp = HOST_IP;
    state.status = 'connecting';
    try {
      await startCore({ ...party, ip: HOST_IP, onEvent });
      state.status = 'connected';
      state.error = null;
      return { ok: true, code: party.code, ip: HOST_IP };
    } catch (error) {
      state.status = 'error';
      state.error = error.message;
      return { error: error.message };
    }
  }

  async function joinParty(code, onEvent, onProgress) {
    const parsed = parsePartyCode(code);
    if (!parsed) return { error: 'Code invalide : format attendu abcd1234-ef56ab78cdef.' };
    if (state.status === 'connected' || state.status === 'connecting') {
      return { error: 'Quittez d’abord la party en cours.' };
    }
    const installed = await ensureEasyTierInstalled(onProgress);
    if (!installed.ok) return { error: installed.error };
    state = freshState();
    state.role = 'client';
    state.networkName = parsed.networkName;
    state.networkSecret = parsed.networkSecret;
    state.status = 'connecting';
    const tried = [];

    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const ip = randomClientIp(tried, cryptoDep);
        tried.push(ip);
        state.selfIp = ip;
        await startCore({ ...parsed, ip, onEvent });
        await new Promise((resolve) => setTimeoutDep(resolve, 1800));
        if (!(await hasIpConflict(ip))) {
          state.status = 'connected';
          state.error = null;
          return { ok: true, ip, hostIp: HOST_IP };
        }
        pushLog(`Adresse ${ip} déjà utilisée dans cette party; nouvelle tentative.`, onEvent);
      }
      throw new Error('Aucune adresse EasyTier libre n’a pu être choisie après trois tentatives.');
    } catch (error) {
      await stopOwnedCore();
      state.status = 'error';
      state.error = error.message;
      return { error: error.message };
    }
  }

  async function leaveParty() {
    const stopped = await stopOwnedCore();
    state = freshState();
    return stopped ? { ok: true } : { error: 'Le processus EasyTier lancé par Plain OS ne s’est pas arrêté.' };
  }

  function getState() {
    const { networkSecret: _secret, ...safeState } = state;
    return {
      ...safeState,
      hostIp: HOST_IP,
      installed: isEasyTierInstalled(),
      installing: Boolean(installingPromise),
    };
  }

  return {
    HOST_IP,
    SUBNET_PREFIX,
    getEasyTierDir,
    getCorePath,
    getCliPath,
    isEasyTierInstalled,
    ensureEasyTierInstalled,
    hostParty,
    joinParty,
    leaveParty,
    listMembers,
    getState,
  };
}

module.exports = {
  HOST_IP,
  SUBNET_PREFIX,
  RPC_PORTAL,
  PUBLIC_RELAYS,
  generatePartyCode,
  parsePartyCode,
  randomClientIp,
  createPartyService,
};
