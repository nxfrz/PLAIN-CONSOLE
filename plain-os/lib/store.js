'use strict';

/**
 * store.js — persistance de la bibliothèque et des réglages Plain OS.
 *
 * Ce module est volontairement sans dépendance et sans import Electron :
 * il peut donc être testé tel quel avec `node --test`.
 * Le chemin de données est configurable via la variable d'environnement
 * PLAIN_OS_DATA_DIR (utilisé par les tests et par l'ISO live).
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const SCHEMA_VERSION = 1;
const FILE_NAME = 'library.json';

const GAME_KINDS = ['linux', 'appimage', 'catalog', 'windows'];
const DEFAULT_SETTINGS = {
  catalogUrl: 'https://raw.githubusercontent.com/nxfrz/PLAIN-CONSOLE/main/catalog/manifest.json',
  updateUrl: 'https://raw.githubusercontent.com/nxfrz/PLAIN-CONSOLE/main/catalog/version.json',
  ninogamesRepo: 'nino-exe/ninogames',
  language: 'fr',
  gamesDir: '~/Games',
  ninogamesLibraryPath: '',
};

function defaultData() {
  return {
    version: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    games: [],
  };
}

function dataDir() {
  return (
    process.env.PLAIN_OS_DATA_DIR ||
    path.join(process.env.PLAIN_OS_HOME || process.env.HOME || '/tmp', '.plain-os')
  );
}

function file() {
  return path.join(dataDir(), FILE_NAME);
}

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isStringArray(v) {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

/**
 * Valide et normalise une entrée de jeu.
 * Retourne { ok, game, errors }.
 */
function validateGame(input) {
  const errors = [];
  if (!isObject(input)) return { ok: false, errors: ['entrée non objet'] };
  if (typeof input.id !== 'string' || input.id.length === 0) errors.push('id manquant');
  if (typeof input.title !== 'string' || input.title.trim().length === 0) {
    errors.push('title manquant');
  }
  if (!GAME_KINDS.includes(input.kind)) {
    errors.push(`kind invalide (attendu: ${GAME_KINDS.join(', ')})`);
  }
  if (typeof input.path !== 'string' || input.path.length === 0) {
    errors.push('path manquant');
  }
  if (input.args !== undefined && !isStringArray(input.args)) errors.push('args invalide');
  if (input.icon !== undefined && input.icon !== null && typeof input.icon !== 'string') {
    errors.push('icon invalide');
  }
  if (input.cover !== undefined && input.cover !== null && typeof input.cover !== 'string') {
    errors.push('cover invalide');
  }
  if (input.source !== undefined && typeof input.source !== 'string') errors.push('source invalide');
  if (input.addedAt !== undefined && typeof input.addedAt !== 'number') errors.push('addedAt invalide');
  if (input.lastPlayedAt !== undefined && input.lastPlayedAt !== null && typeof input.lastPlayedAt !== 'number') {
    errors.push('lastPlayedAt invalide');
  }
  if (input.playtime !== undefined && typeof input.playtime !== 'number') errors.push('playtime invalide');

  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    game: {
      id: input.id,
      title: input.title.trim(),
      kind: input.kind,
      path: input.path,
      args: input.args ? input.args.slice() : [],
      icon: input.icon || null,
      cover: input.cover || null,
      description: typeof input.description === 'string' ? input.description : '',
      source: input.source || 'local',
      addedAt: input.addedAt || Date.now(),
      lastPlayedAt: input.lastPlayedAt || null,
      playtime: input.playtime || 0,
    },
  };
}

function validateData(raw) {
  const errors = [];
  if (!isObject(raw)) return { ok: false, errors: ['racine non objet'] };
  if (raw.version !== SCHEMA_VERSION) errors.push(`version attendue ${SCHEMA_VERSION}`);
  if (!isObject(raw.settings)) errors.push('settings manquant');
  if (!Array.isArray(raw.games)) errors.push('games manquant');

  const games = [];
  if (Array.isArray(raw.games)) {
    for (const [i, g] of raw.games.entries()) {
      const v = validateGame(g);
      if (!v.ok) errors.push(`games[${i}]: ${v.errors.join(', ')}`);
      else games.push(v.game);
    }
  }
  return { ok: errors.length === 0, errors, games };
}

function newId() {
  return crypto.randomUUID();
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

/** Écriture atomique : fichier temporaire puis renommage. */
async function atomicWrite(filePath, contents) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  await fsp.writeFile(tmp, contents, 'utf8');
  await fsp.rename(tmp, filePath);
}

async function load() {
  const filePath = file();
  let raw;
  try {
    raw = JSON.parse(await fsp.readFile(filePath, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') {
      const data = defaultData();
      await save(data);
      return clone(data);
    }
    // Fichier corrompu : on repart d'un état sain plutôt que de planter.
    const data = defaultData();
    await save(data);
    return clone(data);
  }

  const v = validateData(raw);
  const data = defaultData();
  if (v.ok) {
    data.settings = { ...DEFAULT_SETTINGS, ...raw.settings };
    data.games = v.games;
  } else {
    // Tentative de récupération partielle si les jeux sont valides.
    if (Array.isArray(raw.games)) {
      data.games = raw.games
        .map((g) => validateGame(g))
        .filter((r) => r.ok)
        .map((r) => r.game);
    }
    if (isObject(raw.settings)) data.settings = { ...DEFAULT_SETTINGS, ...raw.settings };
  }
  await save(data);
  return clone(data);
}

async function save(data) {
  const v = validateData(data);
  if (!v.ok) throw new Error(`Données invalides: ${v.errors.join(', ')}`);
  const payload = {
    version: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS, ...data.settings },
    games: v.games,
  };
  await atomicWrite(file(), JSON.stringify(payload, null, 2));
  return clone(payload);
}

async function listGames() {
  const data = await load();
  return clone(data.games);
}

async function getGame(id) {
  const games = await listGames();
  return games.find((g) => g.id === id) || null;
}

async function addGame(input) {
  const data = await load();
  const game = validateGame({
    id: newId(),
    addedAt: Date.now(),
    args: [],
    ...input,
  });
  if (!game.ok) throw new Error(`Jeu invalide: ${game.errors.join(', ')}`);
  data.games.push(game.game);
  await save(data);
  return clone(game.game);
}

async function updateGame(id, patch) {
  const data = await load();
  const idx = data.games.findIndex((g) => g.id === id);
  if (idx === -1) throw new Error(`Jeu introuvable: ${id}`);
  const merged = { ...data.games[idx], ...patch, id };
  const v = validateGame(merged);
  if (!v.ok) throw new Error(`Jeu invalide: ${v.errors.join(', ')}`);
  data.games[idx] = v.game;
  await save(data);
  return clone(v.game);
}

async function removeGame(id) {
  const data = await load();
  const next = data.games.filter((g) => g.id !== id);
  if (next.length === data.games.length) throw new Error(`Jeu introuvable: ${id}`);
  data.games = next;
  await save(data);
  return true;
}

async function recordPlay(id) {
  const data = await load();
  const game = data.games.find((g) => g.id === id);
  if (!game) return null;
  game.lastPlayedAt = Date.now();
  await save(data);
  return clone(game);
}

async function addPlaytime(id, seconds) {
  const duration = Number(seconds);
  if (!Number.isFinite(duration) || duration < 0) {
    throw new Error('Durée de jeu invalide');
  }
  const data = await load();
  const game = data.games.find((g) => g.id === id);
  if (!game) return null;
  // Une session interrompue ne peut pas ajouter une durée absurde au compteur.
  game.playtime = (game.playtime || 0) + Math.min(Math.floor(duration), 24 * 60 * 60);
  await save(data);
  return clone(game);
}

function getSettings() {
  // Synchrone : utilisée par le processus principal au démarrage.
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return { ...DEFAULT_SETTINGS, ...(isObject(raw.settings) ? raw.settings : {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

module.exports = {
  SCHEMA_VERSION,
  GAME_KINDS,
  DEFAULT_SETTINGS,
  dataDir,
  file,
  defaultData,
  validateGame,
  validateData,
  load,
  save,
  listGames,
  getGame,
  addGame,
  updateGame,
  removeGame,
  recordPlay,
  addPlaytime,
  getSettings,
};
