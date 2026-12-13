'use strict';

/**
 * ninogames.js — pont d'information avec le projet nino-exe/ninogames.
 *
 * NinoGames est un lanceur Electron **Windows** qui indexe des sources tierces.
 * Ce module gère uniquement le suivi de version du lanceur et la conversion de
 * manifestes ; il ne télécharge pas les jeux. Un pont séparé lit en lecture
 * seule la bibliothèque locale NinoGames et peut lancer ses exécutables déjà
 * installés dans l'édition Windows de Plain OS.
 */

const DEFAULT_REPO = 'nino-exe/ninogames';
const RAW_BASE = (repo) => `https://raw.githubusercontent.com/${repo}/main`;

function releasePageUrl(downloadUrl, repo = DEFAULT_REPO) {
  if (typeof downloadUrl === 'string') {
    try {
      const url = new URL(downloadUrl);
      const marker = '/releases/download/';
      const index = url.pathname.indexOf(marker);
      if (url.protocol === 'https:' && index >= 0) {
        const tag = url.pathname.slice(index + marker.length).split('/')[0];
        if (tag) {
          url.pathname = `${url.pathname.slice(0, index)}/releases/tag/${tag}`;
          url.search = '';
          url.hash = '';
          return url.href;
        }
      }
    } catch {
      /* lien non exploitable : repli vers la page des releases du dépôt */
    }
  }
  return `https://github.com/${repo}/releases`;
}

async function fetchRepoVersion(repo = DEFAULT_REPO, opts = {}) {
  if (typeof repo !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error('Dépôt GitHub invalide (format attendu : propriétaire/dépôt)');
  }
  const fetchImpl = opts.fetch || globalThis.fetch;
  const base = opts.baseUrl || RAW_BASE(repo);
  const url = `${base.replace(/\/$/, '')}/version.json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 15000);
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { accept: 'application/json', 'user-agent': 'PlainOS/0.1' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} pour ${url}`);
    const raw = await res.json();
    if (!raw || typeof raw.version !== 'string') throw new Error('version.json NinoGames invalide');
    return {
      repo,
      version: raw.version,
      notes: typeof raw.notes === 'string' ? raw.notes : '',
      url: releasePageUrl(typeof raw.url === 'string' ? raw.url : null, repo),
      fetchedAt: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Convertit une liste simple de jeux en manifeste Plain.
 * Chaque élément : { id, title, kind, path?, url?, sha256?, cover?, description? }
 */
function toPlainManifest(name, games) {
  return {
    name: name || 'Catalogue importé',
    version: '1',
    updated: new Date().toISOString().slice(0, 10),
    games: games.map((g, i) => ({
      id: g.id || `import-${i + 1}`,
      title: String(g.title || g.id || `Jeu ${i + 1}`),
      kind: ['linux', 'appimage', 'catalog'].includes(g.kind) ? g.kind : 'linux',
      url: g.url || null,
      path: g.path || null,
      sha256: g.sha256 || null,
      cover: g.cover || null,
      description: g.description || '',
      source: g.source || 'import',
    })),
  };
}

module.exports = {
  DEFAULT_REPO,
  RAW_BASE,
  releasePageUrl,
  fetchRepoVersion,
  toPlainManifest,
};
