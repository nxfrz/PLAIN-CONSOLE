'use strict';

/**
 * renderer.js — interface Plain OS (noir et blanc, usage téléviseur).
 *
 * Navigation : clavier (flèches + Entrée + Retour) et manette (API Gamepad).
 * Aucun Node dans ce fichier : tout passe par le pont `window.plain`.
 */

const plain = window.plain;

const TABS = [
  { id: 'library', label: 'Bibliothèque' },
  { id: 'catalog', label: 'Catalogue' },
  { id: 'updates', label: 'Mises à jour' },
  { id: 'settings', label: 'Paramètres' },
];

const state = {
  view: 'catalog',
  games: [],
  settings: {},
  settingsReady: false,
  ninogamesLibraryMessage: '',
  catalog: [],
  catalogSources: {},
  catalogPage: 1,
  catalogLoading: false,
  focusedBeforeModal: null,
};

// --------------------------------------------------------------------- utilitaires

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function setStartupStatus(message) {
  const status = $('#startup-status');
  if (!status) return;
  status.textContent = message || '';
  status.hidden = !message;
}

function showStartupError(error) {
  const reason = error && error.message ? error.message : String(error);
  setStartupStatus(`Erreur d’initialisation : ${reason}`);
  console.error('Plain OS startup error:', error);
}

function withTimeout(operation, label, timeoutMs = 8000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} : délai dépassé (${timeoutMs / 1000} s)`)), timeoutMs);
  });
  return Promise.race([Promise.resolve().then(operation), timeout]).finally(() => clearTimeout(timer));
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

function expandHome(p) {
  if (typeof p !== 'string') return p;
  const home = state.home || '/home/plain';
  return p.replace(/^~\//, `${home}/`);
}

function basename(p) {
  return String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
}

let toastTimer = null;
function toast(msg) {
  const node = $('#toast');
  node.textContent = msg;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 2600);
}

function showOverlay(title, msg) {
  $('#overlay-title').textContent = title;
  $('#overlay-msg').textContent = msg || '';
  $('#overlay').hidden = false;
}

function hideOverlay() {
  $('#overlay').hidden = true;
}

// ------------------------------------------------------------------ navigation

function activeRoot() {
  if (!$('#modal').hidden) return $('#modal');
  if (!$('#power-menu').hidden) return $('#power-menu');
  return document;
}

function visibleFocusables() {
  return $$('[data-focusable]', activeRoot()).filter((node) => {
    if (node.disabled) return false;
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

function currentFocus() {
  return $('.focus[data-focusable]', activeRoot()) || null;
}

function setFocus(node) {
  if (!node) return;
  const all = $$('[data-focusable]');
  for (const n of all) n.classList.remove('focus');
  node.classList.add('focus');
  if (typeof node.focus === 'function') node.focus({ preventScroll: true });
  node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function moveFocus(dir) {
  const nodes = visibleFocusables();
  if (!nodes.length) return;
  const cur = currentFocus();
  if (!cur || !nodes.includes(cur)) {
    setFocus(nodes[0]);
    return;
  }
  const r = cur.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const node of nodes) {
    if (node === cur) continue;
    const b = node.getBoundingClientRect();
    const px = b.left + b.width / 2;
    const py = b.top + b.height / 2;
    const dx = px - cx;
    const dy = py - cy;
    let primary = 0;
    let cross = 0;
    if (dir === 'left') {
      if (dx > -4) continue;
      primary = -dx;
      cross = Math.abs(dy);
    } else if (dir === 'right') {
      if (dx < 4) continue;
      primary = dx;
      cross = Math.abs(dy);
    } else if (dir === 'up') {
      if (dy > -4) continue;
      primary = -dy;
      cross = Math.abs(dx);
    } else if (dir === 'down') {
      if (dy < 4) continue;
      primary = dy;
      cross = Math.abs(dx);
    } else {
      continue;
    }
    const score = primary + cross * 0.6;
    if (score < bestScore) {
      bestScore = score;
      best = node;
    }
  }
  if (best) setFocus(best);
}

function activateFocused() {
  const cur = currentFocus();
  if (!cur) return;
  if (cur.tagName === 'INPUT' || cur.tagName === 'TEXTAREA') {
    if (cur.type === 'checkbox') cur.click();
    return;
  }
  cur.click();
}

function handleAction(action) {
  switch (action) {
    case 'up':
      moveFocus('up');
      break;
    case 'down':
      moveFocus('down');
      break;
    case 'left':
      moveFocus('left');
      break;
    case 'right':
      moveFocus('right');
      break;
    case 'confirm':
      activateFocused();
      break;
    case 'back':
      goBack();
      break;
    case 'start':
      togglePower();
      break;
    case 'pageLeft':
      cycleTab(-1);
      break;
    case 'pageRight':
      cycleTab(1);
      break;
    default:
      break;
  }
}

function goBack() {
  if (!$('#power-menu').hidden) {
    closePower();
    return;
  }
  if (!$('#modal').hidden) {
    closeModal();
    return;
  }
  if (!$('#overlay').hidden) {
    hideOverlay();
    return;
  }
  if (state.view !== 'library') showView('library');
}

function cycleTab(delta) {
  const idx = TABS.findIndex((t) => t.id === state.view);
  const next = (idx + delta + TABS.length) % TABS.length;
  showView(TABS[next].id);
}

// ------------------------------------------------------------------------- vues

function buildTabs() {
  const nav = $('#tabs');
  nav.innerHTML = '';
  for (const tab of TABS) {
    const btn = el('button', {
      class: 'btn',
      dataset: { focusable: '', tab: tab.id },
      text: tab.label,
      onclick: () => showView(tab.id),
    });
    nav.appendChild(btn);
  }
}

function ensureCatalogLoaded() {
  if (!state.settingsReady || state.catalogTried) return;
  state.catalogTried = true;
  void refreshCatalog();
}

function showView(id) {
  state.view = id;
  for (const viewNode of $$('.view')) {
    const active = viewNode.dataset.view === id;
    viewNode.hidden = !active;
    viewNode.classList.toggle('active', active);
  }
  const view = $(`.view[data-view="${id}"]`);
  const first = view && view.querySelector('[data-focusable]');
  if (first) setFocus(first);
  if (id === 'catalog') ensureCatalogLoaded();
  if (id === 'updates' && !state.updatesStarted) {
    state.updatesStarted = true;
    checkUpdates();
  }
  if (id === 'settings') renderSettings();
}

function renderGames() {
  const grid = $('#games');
  grid.innerHTML = '';
  const empty = $('#library-empty');
  empty.hidden = state.games.length > 0;
  const ninoStatus = $('#ninogames-library-status');
  if (ninoStatus) {
    ninoStatus.textContent = state.ninogamesLibraryMessage;
    ninoStatus.hidden = !state.ninogamesLibraryMessage;
  }
  for (const game of state.games) {
    const cover = game.cover
      ? el('img', { src: game.cover, alt: '', loading: 'lazy' })
      : el('div', { class: 'placeholder', text: (game.title[0] || '?').toUpperCase() });
    const tile = el(
      'div',
      {
        class: 'tile',
        dataset: { focusable: '', gameId: game.id },
        role: 'button',
        tabindex: '-1',
        'aria-label': game.title,
        onclick: () => launchGame(game.id),
      },
      [
        el('div', { class: 'tile-cover' }, [cover]),
        el('div', { class: 'tile-title', text: game.title }),
        el('div', {
          class: 'tile-meta',
          text: `${game.ninogames ? 'NinoGames · ' : ''}${game.kind === 'appimage' ? 'AppImage' : game.kind === 'windows' ? 'Windows .exe' : 'Linux'}${game.playtime ? ` · ${Math.round(game.playtime / 60)} min` : ''}`,
        }),
      ]
    );
    grid.appendChild(tile);
  }
}

function setCatalogStatus(msg) {
  $('#catalog-status').textContent = msg || '';
}

const CATALOG_PAGE_SIZE = 30;

function catalogSourceKey(entry) {
  const source = String(entry.source || '').toLowerCase();
  if (source.includes('steamrip')) return 'steamrip';
  if (source.includes('ankergames')) return 'ankergames';
  return 'other';
}

function normalizeCatalogSearch(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('fr');
}

function renderCatalog() {
  const grid = $('#catalog');
  if (!grid) return;
  const previouslyFocused = currentFocus();
  const hadFocusedTile = Boolean(previouslyFocused && grid.contains(previouslyFocused));
  const search = normalizeCatalogSearch($('#catalog-search')?.value);
  const sourceFilter = $('#catalog-source-filter')?.value || 'all';
  const platformFiltered = state.catalog.filter((entry) =>
    state.platform === 'win32' ? entry.kind === 'windows' || entry.kind === 'external' : entry.kind !== 'windows'
  );
  const filtered = platformFiltered.filter((entry) => {
    if (sourceFilter !== 'all' && catalogSourceKey(entry) !== sourceFilter) return false;
    if (!search) return true;
    const text = normalizeCatalogSearch(`${entry.title} ${entry.source || ''} ${entry.description || ''}`);
    return text.includes(search);
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / CATALOG_PAGE_SIZE));
  state.catalogPage = Math.min(Math.max(1, state.catalogPage), totalPages);
  const pageStart = (state.catalogPage - 1) * CATALOG_PAGE_SIZE;
  const pageEntries = filtered.slice(pageStart, pageStart + CATALOG_PAGE_SIZE);

  grid.innerHTML = '';
  if (!pageEntries.length) {
    const message = state.catalog.length
      ? 'Aucun jeu ne correspond à ces filtres.'
      : 'Aucune fiche chargée. Vérifiez la connexion ou actualisez les sources.';
    grid.appendChild(el('p', { class: 'empty', text: message }));
  }

  for (const entry of pageEntries) {
    const cover = entry.cover
      ? el('img', { src: entry.cover, alt: '', loading: 'lazy' })
      : el('div', { class: 'placeholder', text: (entry.title[0] || '?').toUpperCase() });
    const meta = entry.kind === 'external'
      ? `${entry.source || 'Page externe'} · fiche web${entry.version ? ` · ${entry.version}` : ''}`
      : `${entry.kind === 'appimage' ? 'AppImage' : entry.kind === 'windows' ? 'Windows .exe' : 'Linux'} · ${entry.url ? 'fichier distant' : 'local'}`;
    const tile = el(
      'div',
      {
        class: 'tile',
        dataset: { focusable: '', catalogId: entry.id },
        role: 'button',
        tabindex: '-1',
        'aria-label': `${entry.title} — ${meta}`,
        onclick: () => activateCatalogEntry(entry),
      },
      [
        el('div', { class: 'tile-cover' }, [cover]),
        el('div', { class: 'tile-title', text: entry.title }),
        el('div', { class: 'tile-meta', text: meta }),
      ]
    );
    grid.appendChild(tile);
  }

  const results = $('#catalog-results');
  if (results) results.textContent = `${filtered.length} résultat(s)`;
  const pageStatus = $('#catalog-page-status');
  if (pageStatus) pageStatus.textContent = `Page ${state.catalogPage} / ${totalPages}`;
  const pagination = $('#catalog-pagination');
  if (pagination) pagination.hidden = totalPages <= 1;
  const previous = $('#catalog-prev');
  const next = $('#catalog-next');
  if (previous) previous.disabled = state.catalogPage <= 1;
  if (next) next.disabled = state.catalogPage >= totalPages;

  if (hadFocusedTile) {
    const firstTile = grid.querySelector('[data-focusable]');
    setFocus(firstTile || $('#catalog-search') || $('#catalog-source-filter'));
  }
}

function setUpdatesStatus(msg) {
  $('#updates-status').textContent = msg || '';
}

function renderUpdates(plainUpdate, nino) {
  const list = $('#updates-list');
  list.innerHTML = '';

  const plainCard = el('div', { class: 'card' }, [
    el('span', { class: 'tag', text: 'Plain OS' }),
    el('h3', { text: `Version installée : ${plainUpdate.current}` }),
  ]);
  if (plainUpdate.error) {
    plainCard.appendChild(el('p', { text: `Vérification impossible : ${plainUpdate.error}` }));
  } else if (plainUpdate.updateAvailable) {
    plainCard.appendChild(el('h3', { text: `Nouvelle version : ${plainUpdate.latest}` }));
    plainCard.appendChild(el('p', { text: plainUpdate.notes || 'Notes non fournies.' }));
    if (plainUpdate.url) {
      plainCard.appendChild(
        el('div', { class: 'actions' }, [
          el('button', {
            class: 'btn',
            dataset: { focusable: '', updateDownload: '' },
            text: 'Télécharger (expérimental)',
            onclick: () => downloadUpdate(plainUpdate),
          }),
        ])
      );
    }
    plainCard.appendChild(
      el('p', {
        text: "Sur la clé USB, la voie recommandée reste de reconstruire l'ISO (voir le guide).",
      })
    );
  } else {
    plainCard.appendChild(el('p', { text: 'Plain OS est à jour.' }));
  }
  list.appendChild(plainCard);

  if (nino && nino.status === 'fulfilled' && nino.value) {
    const v = nino.value;
    const card = el('div', { class: 'card' }, [
      el('span', { class: 'tag', text: 'Version du lanceur NinoGames' }),
      el('h3', { text: `Dernière version publiée : ${v.version}` }),
      el('p', { text: v.notes || 'Notes non fournies.' }),
      el('p', {
        text: 'Consultez la release pour voir si une mise à jour du lanceur est disponible. Plain OS ne modifie ni le lanceur ni les jeux.',
      }),
    ]);
    if (v.url) {
      card.appendChild(
        el('div', { class: 'actions' }, [
          el('button', {
            class: 'btn btn-ghost',
            dataset: { focusable: '', href: v.url },
            text: 'Consulter la release NinoGames',
            onclick: () => plain.openExternal(v.url),
          }),
        ])
      );
    }
    list.appendChild(card);
  } else if (nino && nino.status === 'rejected') {
    list.appendChild(
      el('div', { class: 'card' }, [
        el('span', { class: 'tag', text: 'NinoGames' }),
        el('p', { text: `Suivi indisponible : ${nino.reason && nino.reason.message ? nino.reason.message : nino.reason}` }),
      ])
    );
  }
}

function renderSettings() {
  for (const input of $$('[data-setting]')) {
    const key = input.dataset.setting;
    if (input.type === 'checkbox') input.checked = !!state.settings[key];
    else input.value = state.settings[key] ?? '';
  }
}

// ----------------------------------------------------------------------- modales

function openModal({ title, body, hint, actions, focusFirst = 'button' }) {
  state.focusedBeforeModal = currentFocus();
  $('#modal-title').textContent = title || '';
  const bodyNode = $('#modal-body');
  bodyNode.innerHTML = '';
  if (typeof body === 'string') bodyNode.innerHTML = body;
  else if (body) bodyNode.appendChild(body);
  if (hint) bodyNode.appendChild(el('p', { class: 'modal-hint', text: hint }));
  const actionNode = $('#modal-actions');
  actionNode.innerHTML = '';
  const modalActions = actions || [{ id: 'close', label: 'Fermer' }];
  for (const a of modalActions) {
    actionNode.appendChild(
      el('button', {
        class: `btn ${a.class || ''}`.trim(),
        dataset: { focusable: '', modalAction: a.id },
        text: a.label,
        onclick: () => {
          if (typeof a.onClick === 'function') a.onClick();
        },
      })
    );
  }
  $('#modal').hidden = false;
  const target =
    focusFirst === 'input' ? $('#modal-body input') : actionNode.querySelector('button');
  if (target) setFocus(target);
}

function closeModal() {
  $('#modal').hidden = true;
  if (state.focusedBeforeModal && document.contains(state.focusedBeforeModal)) {
    setFocus(state.focusedBeforeModal);
  } else {
    const first = visibleFocusables()[0];
    if (first) setFocus(first);
  }
}

function modalInputValue() {
  const input = $('#modal-body input');
  return input ? input.value : '';
}

// ------------------------------------------------------------------ alimentation

function togglePower() {
  if ($('#power-menu').hidden) {
    state.focusedBeforeModal = currentFocus();
    $('#power-menu').hidden = false;
    const first = $('#power-menu [data-focusable]');
    if (first) setFocus(first);
  } else {
    closePower();
  }
}

function closePower() {
  $('#power-menu').hidden = true;
  const first = visibleFocusables()[0];
  if (first) setFocus(first);
}

// ------------------------------------------------------------------------- jeux

let gamesRefreshRevision = 0;
async function refreshGames() {
  const revision = ++gamesRefreshRevision;
  const [plainResult, ninoResult] = await Promise.allSettled([
    plain.listGames(),
    typeof plain.listNinoGamesGames === 'function'
      ? plain.listNinoGamesGames()
      : Promise.resolve({ games: [], message: 'Le pont NinoGames doit être mis à jour.' }),
  ]);

  let games = [];
  let ninoMessage = '';
  if (plainResult.status === 'fulfilled' && Array.isArray(plainResult.value)) {
    games = plainResult.value;
  } else if (plainResult.status === 'rejected') {
    console.error('Lecture de la bibliothèque Plain OS impossible:', plainResult.reason);
  }

  if (ninoResult.status === 'fulfilled' && ninoResult.value) {
    const ninoGames = Array.isArray(ninoResult.value.games) ? ninoResult.value.games : [];
    ninoMessage = ninoResult.value.supported === false ? '' : (ninoResult.value.message || '');
    games = [...games, ...ninoGames];
  } else {
    ninoMessage = 'Impossible de lire la bibliothèque NinoGames.';
    if (ninoResult.status === 'rejected') console.error('Lecture de la bibliothèque NinoGames impossible:', ninoResult.reason);
  }

  if (revision !== gamesRefreshRevision) return;
  state.ninogamesLibraryMessage = ninoMessage;
  state.games = games;
  renderGames();
}

async function pickNinoGamesLibrary() {
  let filePath = null;
  try {
    filePath = await plain.pickFile({ kind: 'json' });
  } catch (error) {
    toast(`Sélection impossible : ${error.message}`);
    return;
  }
  if (!filePath) return;

  try {
    const settings = await plain.setSettings({ ninogamesLibraryPath: filePath });
    state.settings = { ...state.settings, ...settings };
    renderSettings();
    await refreshGames();
    toast('Bibliothèque NinoGames configurée');
  } catch (error) {
    toast(`Configuration impossible : ${error.message}`);
  }
}

async function launchGame(id) {
  const game = state.games.find((g) => g.id === id);
  if (!game) return;
  showOverlay('Lancement', game ? game.title : '');
  try {
    const res = game.ninogames
      ? await plain.launchNinoGamesGame(game.externalId)
      : await plain.launch(id);
    await refreshGames();
    toast(
      res && res.extractAndRun
        ? 'AppImage : extraction à la volée (FUSE absent)'
        : 'Jeu lancé'
    );
    setTimeout(hideOverlay, 1200);
  } catch (err) {
    showOverlay('Erreur', err && err.message ? err.message : String(err));
    setTimeout(hideOverlay, 4000);
  }
}

async function addGameFlow() {
  let filePath = null;
  try {
    filePath = await plain.pickFile({ kind: 'auto' });
  } catch (err) {
    toast(`Sélecteur indisponible : ${err.message}`);
    return;
  }
  if (!filePath) return;
  if (state.platform === 'win32' && !/\.exe$/i.test(filePath)) {
    toast('La version Windows accepte uniquement des applications .exe.');
    return;
  }
  if (state.platform !== 'win32' && /\.exe$/i.test(filePath)) {
    toast('Les applications .exe ne sont pas compatibles avec l’ISO Linux.');
    return;
  }
  const kind = /\.appimage$/i.test(filePath)
    ? 'appimage'
    : state.platform === 'win32'
      ? 'windows'
      : 'linux';
  const defaultTitle = basename(filePath).replace(/\.(?:appimage|exe)$/i, '');
  const input = el('input', {
    class: 'modal-input',
    type: 'text',
    value: defaultTitle,
    dataset: { focusable: '', modalInput: '' },
    'aria-label': 'Titre du jeu',
  });
  openModal({
    title: 'Ajouter un jeu',
    body: input,
    hint: `${kind === 'appimage' ? 'AppImage' : kind === 'windows' ? 'Application Windows' : 'Programme Linux'} — ${filePath}`,
    focusFirst: 'input',
    actions: [
      {
        id: 'add',
        label: 'Ajouter',
        onClick: async () => {
          const title = modalInputValue().trim() || defaultTitle;
          try {
            await plain.addGame({ title, kind, path: filePath, source: 'local' });
            await refreshGames();
            toast('Jeu ajouté');
          } catch (err) {
            toast(`Erreur : ${err.message}`);
          }
          closeModal();
        },
      },
      { id: 'cancel', label: 'Annuler', class: 'btn-ghost', onClick: closeModal },
    ],
  });
}

// --------------------------------------------------------------------- catalogue

function describeSourceStatus(source) {
  if (!source) return '';
  if (source.count === 0) return `${source.name} indisponible`;
  const cacheLabel = source.stale ? ' · cache ancien' : source.cached ? ' · cache' : '';
  const partialLabel = source.partial ? ' · liste partielle' : '';
  const errorLabel = source.error ? ' · actualisation impossible' : '';
  return `${source.name} : ${source.count} fiche(s)${cacheLabel}${partialLabel}${errorLabel}`;
}

async function refreshCatalog(url, force = false) {
  if (!url && !state.settingsReady) {
    setCatalogStatus('Chargement des paramètres…');
    return;
  }
  if (state.catalogLoading) return;
  const target = url || state.settings.catalogUrl;
  state.catalogLoading = true;
  state.catalogPage = 1;
  const refreshButton = $('[data-action="catalog-refresh"]');
  if (refreshButton) refreshButton.disabled = true;
  setCatalogStatus('Chargement des listes SteamRIP et AnkerGames…');

  const sourceRequest = typeof plain.fetchGameSources === 'function'
    ? Promise.resolve().then(() => plain.fetchGameSources({ force }))
    : Promise.resolve(null);
  const manifestRequest = target
    ? Promise.resolve().then(() => plain.fetchCatalog(target))
    : Promise.resolve(null);
  const [sourceResult, manifestResult] = await Promise.allSettled([sourceRequest, manifestRequest]);

  const sourceCatalog = sourceResult.status === 'fulfilled' ? sourceResult.value : null;
  const remoteManifest = manifestResult.status === 'fulfilled' ? manifestResult.value : null;
  state.catalogSources = sourceCatalog && sourceCatalog.sources ? sourceCatalog.sources : {};

  const merged = new Map();
  for (const entry of (sourceCatalog && Array.isArray(sourceCatalog.games) ? sourceCatalog.games : [])) {
    if (entry && entry.id) merged.set(entry.id, entry);
  }
  for (const entry of (remoteManifest && Array.isArray(remoteManifest.games) ? remoteManifest.games : [])) {
    if (entry && entry.id) merged.set(entry.id, entry);
  }
  state.catalog = Array.from(merged.values());
  renderCatalog();

  const statusParts = Object.values(state.catalogSources).map(describeSourceStatus).filter(Boolean);
  if (target) {
    if (remoteManifest) {
      statusParts.push(`${remoteManifest.name || 'Catalogue JSON'} : ${(remoteManifest.games || []).length} entrée(s)`);
    } else {
      statusParts.push('Catalogue JSON indisponible');
    }
  }
  if (sourceResult.status === 'rejected') statusParts.push('Sources de jeux indisponibles');
  if (!statusParts.length) statusParts.push('Aucune source de catalogue configurée.');
  setCatalogStatus(statusParts.join(' · '));

  state.catalogLoading = false;
  if (refreshButton) refreshButton.disabled = false;
}

async function importLocalManifest() {
  let filePath = null;
  try {
    filePath = await plain.pickFile({ kind: 'linux' });
  } catch {
    return;
  }
  if (!filePath) return;
  try {
    const manifest = await plain.importLocalManifest(filePath);
    state.catalog = manifest.games || [];
    setCatalogStatus(`${manifest.name || 'Catalogue local'} — ${state.catalog.length} jeu(x)`);
    renderCatalog();
  } catch (err) {
    setCatalogStatus(`Manifeste local invalide : ${err.message}`);
  }
}

async function activateCatalogEntry(entry) {
  if (entry.kind === 'external') {
    if (!entry.externalUrl) {
      toast('Fiche externe invalide');
      return;
    }
    const sourceName = entry.source || 'la source du catalogue';
    openModal({
      title: entry.title,
      body: el('div', {}, [
        el('p', { text: entry.description || `Fiche du jeu répertoriée par ${sourceName}.` }),
        el('p', { text: `Ce bouton ouvre une page web de ${sourceName}, pas un lien direct vers un fichier. Plain OS ne télécharge ni n’installe les jeux depuis ces fiches.` }),
        el('p', { text: 'Vérifiez les droits, la provenance des fichiers et les consignes de sécurité avant toute action sur le site.' }),
      ]),
      actions: [
        {
          id: 'open-game-page',
          label: 'Ouvrir la fiche web',
          onClick: async () => {
            closeModal();
            try {
              await plain.openExternal(entry.externalUrl);
            } catch (error) {
              toast(`Ouverture impossible : ${error.message}`);
            }
          },
        },
        { id: 'cancel', label: 'Fermer', class: 'btn-ghost', onClick: closeModal },
      ],
    });
    return;
  }

  if ((state.platform === 'win32' && entry.kind !== 'windows') ||
      (state.platform !== 'win32' && entry.kind === 'windows')) {
    toast(state.platform === 'win32'
      ? 'Ce catalogue contient un programme Linux ; utilisez un .exe dans la bibliothèque Windows.'
      : 'Ce catalogue contient un .exe Windows, incompatible avec l’ISO Linux.');
    return;
  }
  if (entry.path && !entry.url) {
    try {
      await plain.addGame({
        id: entry.id,
        title: entry.title,
        kind: entry.kind,
        path: entry.path,
        cover: entry.cover,
        description: entry.description,
        source: entry.source || 'catalog',
      });
      await refreshGames();
      toast('Jeu ajouté depuis le catalogue');
    } catch (err) {
      toast(`Erreur : ${err.message}`);
    }
    return;
  }

  if (!entry.url) return;
  openModal({
    title: entry.title,
    body: el('div', {}, [
      el('p', { text: entry.description || 'Aucune description.' }),
      el('p', { text: `Type : ${entry.kind === 'appimage' ? 'AppImage' : entry.kind === 'windows' ? 'Windows .exe' : 'Linux'}` }),
      el('p', { text: `Destination : ${expandHome(state.settings.gamesDir || '~/Games')}` }),
    ]),
    actions: [
      {
        id: 'download',
        label: 'Télécharger et ajouter',
        onClick: async () => {
          closeModal();
          showOverlay('Téléchargement', entry.title);
          try {
            const destDir = expandHome(state.settings.gamesDir || '~/Games');
            const target = await plain.installCatalogEntry(entry, destDir);
            await plain.addGame({
              id: entry.id,
              title: entry.title,
              kind: entry.kind,
              path: target,
              cover: entry.cover,
              description: entry.description,
              source: entry.source || 'catalog',
            });
            await refreshGames();
            hideOverlay();
            toast('Jeu installé');
          } catch (err) {
            hideOverlay();
            toast(`Échec : ${err.message}`);
          }
        },
      },
      { id: 'cancel', label: 'Annuler', class: 'btn-ghost', onClick: closeModal },
    ],
  });
}

// ------------------------------------------------------------------ mises à jour

async function checkUpdates() {
  setUpdatesStatus('Vérification des mises à jour…');
  const [plainResult, nino] = await Promise.allSettled([plain.checkUpdate(), plain.checkNinoGames()]);
  const plainUpdate = plainResult.status === 'fulfilled' ? plainResult.value : {
    current: '…',
    error: plainResult.reason && plainResult.reason.message ? plainResult.reason.message : String(plainResult.reason),
  };
  renderUpdates(plainUpdate, nino);
  setUpdatesStatus('');
}

async function downloadUpdate(update) {
  if (!update || !update.url) return;
  showOverlay('Téléchargement de la mise à jour', update.latest || '');
  try {
    const destDir = expandHome('~/.plain-os/updates');
    const target = await plain.downloadUpdate(update.url, destDir, update.sha256);
    hideOverlay();
    toast(`Archive téléchargée : ${basename(target)}`);
  } catch (err) {
    hideOverlay();
    toast(`Échec du téléchargement : ${err.message}`);
  }
}

// --------------------------------------------------------------------- divers

function startClock() {
  const node = $('#clock');
  const tick = () => {
    node.textContent = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  };
  tick();
  setInterval(tick, 1000);
}

function bindCatalogFilters() {
  const search = $('#catalog-search');
  if (search) {
    search.addEventListener('input', () => {
      state.catalogPage = 1;
      renderCatalog();
    });
  }
  const source = $('#catalog-source-filter');
  if (source) {
    source.addEventListener('change', () => {
      state.catalogPage = 1;
      renderCatalog();
    });
  }
}

function bindGlobalActions() {
  document.addEventListener('click', (event) => {
    const actionNode = event.target.closest('[data-action]');
    if (actionNode) {
      runAction(actionNode.dataset.action);
      return;
    }
    const powerNode = event.target.closest('[data-power]');
    if (powerNode) {
      runPower(powerNode.dataset.power);
    }
  });

  document.addEventListener('keydown', (event) => {
    const tag = (event.target.tagName || '').toLowerCase();
    const inField = tag === 'input' || tag === 'textarea' || tag === 'select';
    switch (event.key) {
      case 'ArrowLeft':
        if (inField) return;
        event.preventDefault();
        moveFocus('left');
        break;
      case 'ArrowRight':
        if (inField) return;
        event.preventDefault();
        moveFocus('right');
        break;
      case 'ArrowUp':
        if (inField) return;
        event.preventDefault();
        moveFocus('up');
        break;
      case 'ArrowDown':
        if (inField) return;
        event.preventDefault();
        moveFocus('down');
        break;
      case 'Enter':
        if (tag === 'select') return;
        if (inField) {
          event.target.blur();
          return;
        }
        event.preventDefault();
        activateFocused();
        break;
      case 'Escape':
      case 'Backspace':
        event.preventDefault();
        goBack();
        break;
      case 'F11':
        event.preventDefault();
        toggleFullscreen();
        break;
      default:
        break;
    }
  });

  // Sauvegarde des champs de paramètres.
  document.addEventListener('change', (event) => {
    const input = event.target.closest('[data-setting]');
    if (!input) return;
    const key = input.dataset.setting;
    const value = input.type === 'checkbox' ? input.checked : input.value;
    state.settings[key] = value;
    plain.setSettings({ [key]: value })
      .then(() => {
        if (key === 'ninogamesLibraryPath') return refreshGames();
        return undefined;
      })
      .catch(() => {});
  });
}

function runAction(action) {
  switch (action) {
    case 'add-game':
      addGameFlow();
      break;
    case 'library-refresh':
      refreshGames();
      break;
    case 'pick-ninogames-library':
      pickNinoGamesLibrary();
      break;
    case 'open-catalog':
      showView('catalog');
      break;
    case 'catalog-refresh':
      refreshCatalog(undefined, true);
      break;
    case 'catalog-prev':
      state.catalogPage = Math.max(1, state.catalogPage - 1);
      renderCatalog();
      break;
    case 'catalog-next':
      state.catalogPage += 1;
      renderCatalog();
      break;
    case 'catalog-pick':
      importLocalManifest();
      break;
    case 'updates-check':
      checkUpdates();
      break;
    case 'open-power':
      togglePower();
      break;
    case 'close-power':
      closePower();
      break;
    default:
      break;
  }
}

async function runPower(action) {
  try {
    if (action === 'restart-ui' || action === 'quit') {
      closePower();
    }
    const result = await plain.power(action);
    if (result && result.ok === false) throw new Error('Action système refusée');
    if (action === 'poweroff' || action === 'reboot') {
      closePower();
      showOverlay('Extinction', 'Le système va s’éteindre…');
    }
  } catch (err) {
    toast(`Action impossible : ${err.message}`);
  }
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    /* ignorer */
  }
}

// ------------------------------------------------------------------ manette

function startGamepadPoller() {
  const gp = window.PlainGamepad;
  if (!gp || typeof gp.createPoller !== 'function') return;
  gp.createPoller({ onAction: handleAction }).start();
}

function initializeShell() {
  buildTabs();
  bindGlobalActions();
  bindCatalogFilters();
  startClock();
  startGamepadPoller();

  // Le catalogue est déjà visible dans le HTML ; son chargement attend les paramètres.
  const firstCatalogAction = $('#view-catalog [data-focusable]');
  if (firstCatalogAction) setFocus(firstCatalogAction);
}

initializeShell();

// --------------------------------------------------------------------- init

(async function init() {
  try {
    if (
      !plain ||
      typeof plain.info !== 'function' ||
      typeof plain.getSettings !== 'function' ||
      typeof plain.listGames !== 'function' ||
      typeof plain.onGameEnded !== 'function'
    ) {
      throw new Error('Le pont Electron est indisponible. Vérifiez l’installation de Plain OS.');
    }

    plain.onGameEnded(() => {
      void refreshGames().catch((error) => console.error('Erreur de rafraîchissement :', error));
    });

    const [infoResult, settingsResult] = await Promise.allSettled([
      withTimeout(() => plain.info(), 'Lecture des informations'),
      withTimeout(() => plain.getSettings(), 'Lecture des paramètres'),
    ]);

    const startupWarnings = [];
    const info = infoResult.status === 'fulfilled' && infoResult.value
      ? infoResult.value
      : {};
    if (infoResult.status === 'rejected') {
      console.error('Informations de démarrage indisponibles:', infoResult.reason);
      const reason = infoResult.reason && infoResult.reason.message
        ? infoResult.reason.message
        : String(infoResult.reason);
      startupWarnings.push(`Informations système indisponibles : ${reason}`);
    }
    state.platform = info.platform || (/Windows/i.test(navigator.userAgent) ? 'win32' : 'linux');
    state.home = info.home || (state.platform === 'win32' ? '' : '/home/plain');
    state.version = info.version || '?';

    state.settings = settingsResult.status === 'fulfilled' && settingsResult.value
      ? settingsResult.value
      : {};
    state.settingsReady = true;
    if (settingsResult.status === 'rejected') {
      console.error('Paramètres de démarrage indisponibles:', settingsResult.reason);
      const reason = settingsResult.reason && settingsResult.reason.message
        ? settingsResult.reason.message
        : String(settingsResult.reason);
      startupWarnings.push(`Paramètres indisponibles : ${reason}`);
    }
    if (startupWarnings.length) {
      setStartupStatus(`${startupWarnings.join(' ; ')}. Le catalogue reste accessible.`);
    }
    ensureCatalogLoaded();
    renderSettings();

    const platformName = state.platform === 'win32' ? 'Windows' : state.platform || 'Linux';
    $('#settings-version').textContent =
      `Plain OS ${state.version} — ${platformName} — ` +
      (navigator.userAgent.includes('Electron') ? 'Electron' : 'navigateur');
    for (const button of $$('[data-action=add-game]')) {
      button.textContent = state.platform === 'win32' ? 'Ajouter une application .exe' : 'Ajouter un jeu';
    }
    if (state.platform !== 'win32') {
      const libraryPathField = $('[data-setting="ninogamesLibraryPath"]');
      if (libraryPathField) libraryPathField.closest('.field').hidden = true;
      for (const button of $$('[data-action=pick-ninogames-library]')) button.hidden = true;
    }
    if (state.platform !== 'linux') {
      for (const button of $$('[data-power=reboot], [data-power=poweroff]')) button.hidden = true;
    }

    // La lecture du stockage ne doit pas bloquer l’affichage du catalogue.
    void refreshGames().catch((error) => console.error('Erreur de chargement de la bibliothèque :', error));
  } catch (error) {
    showStartupError(error);
  }
})();
