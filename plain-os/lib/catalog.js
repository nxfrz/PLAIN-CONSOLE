'use strict';

/**
 * catalog.js — lecture d'un catalogue de jeux distant (manifeste JSON).
 *
 * Format attendu (voir catalog/manifest.json du dépôt) :
 * {
 *   "name": "Catalogue Plain",
 *   "version": "1",
 *   "games": [
 *     { "id": "...", "title": "...", "kind": "appimage",
 *       "url": "https://…/AppImage", "sha256": "…", "cover": "https://…" }
 *   ]
 * }
 *
 * Un jeu peut aussi être décrit par un `path` local ; dans ce cas il est
 * simplement ajouté à la bibliothèque, sans téléchargement.
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { streamResponseToFile } = require('./transfer');

const KINDS = ['linux', 'appimage', 'catalog', 'windows', 'external'];
const DEFAULT_TIMEOUT_MS = 15000;

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Valide un manifeste brut. Retourne { ok, errors, manifest }. */
function validateManifest(raw) {
  const errors = [];
  if (!isObject(raw)) return { ok: false, errors: ['manifeste non objet'], manifest: null };
  if (typeof raw.name !== 'string' || raw.name.trim() === '') errors.push('name manquant');
  if (!Array.isArray(raw.games)) {
    errors.push('games manquant');
    return { ok: false, errors, manifest: null };
  }

  const games = [];
  raw.games.forEach((g, i) => {
    if (!isObject(g)) {
      errors.push(`games[${i}] : non objet`);
      return;
    }
    if (typeof g.id !== 'string' || g.id.trim() === '') errors.push(`games[${i}].id manquant`);
    if (typeof g.title !== 'string' || g.title.trim() === '') {
      errors.push(`games[${i}].title manquant`);
    }
    const kind = KINDS.includes(g.kind) ? g.kind : 'linux';
    const hasUrl = typeof g.url === 'string' && g.url.length > 0;
    const hasPath = typeof g.path === 'string' && g.path.length > 0;
    const hasExternalUrl = typeof g.externalUrl === 'string' && g.externalUrl.length > 0;
    if (kind === 'external') {
      if (!hasExternalUrl) {
        errors.push(`games[${i}].externalUrl manquant`);
      } else {
        try {
          const external = new URL(g.externalUrl);
          if (external.protocol !== 'https:' || external.username || external.password) {
            errors.push(`games[${i}].externalUrl doit être une URL HTTPS publique`);
          }
        } catch {
          errors.push(`games[${i}].externalUrl invalide`);
        }
      }
    } else if (!hasUrl && !hasPath) {
      errors.push(`games[${i}] : ni url ni path`);
    }
    if (g.sha256 !== undefined && !/^[0-9a-fA-F]{64}$/.test(String(g.sha256))) {
      errors.push(`games[${i}].sha256 invalide`);
    }
    if (errors.some((e) => e.startsWith(`games[${i}]`))) return;
    games.push({
      id: String(g.id).trim(),
      title: String(g.title).trim(),
      kind,
      url: hasUrl ? g.url : null,
      path: hasPath ? g.path : null,
      externalUrl: kind === 'external' ? g.externalUrl : null,
      sha256: g.sha256 ? String(g.sha256).toLowerCase() : null,
      cover: typeof g.cover === 'string' ? g.cover : null,
      description: typeof g.description === 'string' ? g.description : '',
      source: typeof g.source === 'string' ? g.source : 'catalog',
      version: typeof g.version === 'string' ? g.version : null,
    });
  });

  const manifest = {
    name: typeof raw.name === 'string' ? raw.name : 'Catalogue',
    version: typeof raw.version === 'string' ? raw.version : '1',
    updated: typeof raw.updated === 'string' ? raw.updated : null,
    games,
  };
  return { ok: errors.length === 0, errors, manifest };
}

/** Normalise un manifeste (legacy toléré : tableau simple de jeux). */
function normalizeManifest(raw) {
  if (Array.isArray(raw)) return validateManifest({ name: 'Catalogue', version: '1', games: raw });
  return validateManifest(raw);
}

async function fetchJson(url, opts = {}) {
  const fetchImpl = opts.fetch || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('fetch indisponible dans cet environnement');
  const timeout = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { accept: 'application/json', 'user-agent': 'PlainOS/0.1' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} pour ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchManifest(url, opts = {}) {
  const raw = await fetchJson(url, opts);
  const v = normalizeManifest(raw);
  if (!v.ok) throw new Error(`Catalogue invalide: ${v.errors.join(', ')}`);
  return v.manifest;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function sanitizeFilename(name) {
  const base = path.basename(String(name || 'game'));
  return base.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'game';
}

/**
 * Télécharge une entrée de catalogue vers `destDir`.
 * Retourne le chemin final. Vérifie le sha256 si présent.
 */
async function installFromUrl(entry, destDir, opts = {}) {
  if (entry && entry.kind === 'external') {
    throw new Error('Cette entrée ouvre une fiche externe et ne peut pas être téléchargée depuis Plain OS');
  }
  if (!entry || typeof entry.url !== 'string' || !entry.url) throw new Error('Entrée sans url');
  if (!KINDS.includes(entry.kind)) throw new Error(`Type de jeu invalide: ${entry.kind}`);
  if (entry.sha256 !== undefined && entry.sha256 !== null && !/^[0-9a-f]{64}$/i.test(entry.sha256)) {
    throw new Error('Empreinte SHA-256 invalide');
  }
  const parsedUrl = new URL(entry.url);
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('Seules les URL HTTP(S) sont prises en charge');
  }
  const fetchImpl = opts.fetch || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('fetch indisponible');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 300000);
  let tmp = null;
  try {
    const res = await fetchImpl(parsedUrl, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} pour ${parsedUrl.href}`);
    if (!res.body) throw new Error('Réponse sans corps (streaming indisponible)');

    let urlName = path.basename(parsedUrl.pathname);
    try {
      urlName = decodeURIComponent(urlName);
    } catch {
      /* le nom reste encodé si le pourcentage est mal formé */
    }
    let fileName = sanitizeFilename(urlName || entry.title);
    if (entry.kind === 'appimage' && !/\.appimage$/i.test(fileName)) fileName += '.AppImage';
    const target = path.join(destDir, fileName);
    await fsp.mkdir(destDir, { recursive: true });
    tmp = `${target}.part-${process.pid}-${crypto.randomUUID()}`;
    const result = await streamResponseToFile(res.body, tmp, { onProgress: opts.onProgress });
    if (entry.sha256 && result.sha256 !== entry.sha256.toLowerCase()) {
      throw new Error(`Empreinte SHA-256 incohérente pour ${entry.title}`);
    }
    await fsp.rename(tmp, target);
    tmp = null;
    if (entry.kind === 'appimage') {
      try {
        await fsp.chmod(target, 0o755);
      } catch {
        /* ignorer */
      }
    }
    return target;
  } catch (err) {
    if (tmp) await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Convertit une entrée de catalogue en jeu prêt pour la bibliothèque. */
function toGame(entry, localPath, extra = {}) {
  return {
    id: entry.id,
    title: entry.title,
    kind: entry.kind,
    path: localPath,
    args: [],
    icon: null,
    cover: entry.cover || null,
    description: entry.description || '',
    source: entry.source || 'catalog',
    addedAt: Date.now(),
    lastPlayedAt: null,
    playtime: 0,
    ...extra,
  };
}

module.exports = {
  KINDS,
  validateManifest,
  normalizeManifest,
  fetchJson,
  fetchManifest,
  installFromUrl,
  sha256File,
  toGame,
  sanitizeFilename,
};
