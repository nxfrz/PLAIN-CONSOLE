'use strict';

/**
 * renderer.js — interface Plain OS (noir et blanc, usage téléviseur).
 *
 * Navigation : clavier (flèches + Entrée + Retour) et manette (API Gamepad).
 * Aucun Node dans ce fichier : tout passe par le pont `window.plain`.
 */

const plain = window.plain;

const TABS = [
  { id: 'catalog', label: 'Accueil', icon: '⌂' },
  { id: 'browse', label: 'Parcourir', icon: '⌕' },
  { id: 'library', label: 'Bibliothèque', icon: '▤' },
  { id: 'multiplayer', label: 'Multijoueur', icon: '♧' },
  { id: 'updates', label: 'Mises à jour', icon: '↻' },
  { id: 'settings', label: 'Paramètres', icon: '⚙' },
];

const state = {
  view: 'catalog',
  games: [],
  settings: {},
  settingsReady: false,
  ninogamesLibraryMessage: '',
  multiplayerMods: [],
  multiplayerSupported: false,
  multiplayerMessage: '',
  multiplayerLibraryFound: false,
  party: { status: 'idle', installed: false, role: null },
  partyMembers: [],
  partyActionBusy: false,
  partyMembersTimer: null,
  partyRefreshRevision: 0,
  multiplayerRefreshRevision: 0,
  easyTierProgress: null,
  selectedMultiplayerModId: null,
  catalog: [],
  catalogSources: {},
  catalogPage: 1,
  catalogLoading: false,
  featuredGameId: null,
  featuredGameChosen: false,
  featuredGame: null,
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

function firstVisibleFocusable(root) {
  if (!root) return null;
  return $$('[data-focusable]', root).find((node) => {
    if (node.disabled) return false;
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }) || null;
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
    if (cur.id === 'catalog-search') {
      showView('browse');
      setFocus(cur);
    } else if (cur.type === 'checkbox') {
      cur.click();
    }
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
    const btn = el(
      'button',
      {
        class: tab.id === state.view ? 'nav-item active' : 'nav-item',
        dataset: { focusable: '', tab: tab.id },
        'aria-label': tab.label,
        ...(tab.id === state.view ? { 'aria-current': 'page' } : {}),
        onclick: () => showView(tab.id),
      },
      [
        el('span', { class: 'nav-icon', text: tab.icon, 'aria-hidden': 'true' }),
        el('span', { class: 'nav-label', text: tab.label }),
      ]
    );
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
  for (const button of $$('#tabs [data-tab]')) {
    const active = button.dataset.tab === id;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  const page = TABS.find((tab) => tab.id === id);
  const pageLabel = $('#topbar-page-label');
  if (pageLabel && page) pageLabel.textContent = page.label;
  const view = $(`.view[data-view="${id}"]`);
  const first = firstVisibleFocusable(view);
  if (first) setFocus(first);
  if (id === 'catalog' || id === 'browse') {
    ensureCatalogLoaded();
    if (id === 'catalog') renderCatalogHome();
  }
  if (id === 'updates' && !state.updatesStarted) {
    state.updatesStarted = true;
    checkUpdates();
  }
  if (id === 'multiplayer') void refreshMultiplayer();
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
        'aria-label': game.ninogames ? `Jouer à ${game.title}` : game.title,
        onclick: () => launchGame(game.id),
      },
      [
        el('div', { class: 'tile-cover' }, [cover]),
        el('div', { class: 'tile-title', text: game.title }),
        el('div', {
          class: 'tile-meta',
          text: game.ninogames
            ? 'NinoGames · Cliquer pour jouer'
            : `${game.kind === 'appimage' ? 'AppImage' : game.kind === 'windows' ? 'Windows .exe' : 'Linux'}${game.playtime ? ` · ${Math.round(game.playtime / 60)} min` : ''}`,
        }),
      ]
    );
    grid.appendChild(tile);
  }
}

function setCatalogStatus(msg) {
  for (const status of $$('#catalog-status, #browse-catalog-status')) {
    status.textContent = msg || '';
  }
}

function createStoreCard(entry, onSelect) {
  const art = entry.cover
    ? el('img', { src: entry.cover, alt: '', loading: 'lazy' })
    : el('div', { class: 'placeholder', text: (entry.title[0] || '?').toUpperCase() });
  const sourceLabel = entry.ninogames ? 'NinoGames · prêt à jouer' : (entry.source || 'Catalogue');
  const meta = entry.version ? `${sourceLabel} · ${entry.version}` : sourceLabel;
  return el(
    'button',
    {
      class: 'store-card',
      dataset: { focusable: '', gameId: entry.id },
      'aria-label': entry.ninogames ? `Jouer à ${entry.title}` : `${entry.title} — ${meta}`,
      onclick: onSelect,
    },
    [
      el('div', { class: 'store-card-art' }, [art]),
      el('span', { class: 'store-card-title', text: entry.title }),
      el('span', { class: 'store-card-meta', text: meta }),
      entry.ninogames ? el('span', { class: 'store-card-action', text: 'Jouer' }) : null,
    ]
  );
}

function renderStoreRow(rowId, entries, onSelect, limit = 12) {
  const row = $(`#${rowId}`);
  if (!row) return;
  row.innerHTML = '';
  const visible = entries.slice(0, limit);
  const section = row.closest('.store-section');
  if (section) section.hidden = visible.length === 0;
  for (const entry of visible) row.appendChild(createStoreCard(entry, () => onSelect(entry)));
}

function renderSidebarInstalled() {
  const list = $('#sidebar-installed-list');
  const count = $('#sidebar-installed-count');
  if (!list) return;
  list.innerHTML = '';
  if (count) count.textContent = String(state.games.length);
  for (const game of state.games.slice(0, 5)) {
    const art = game.cover
      ? el('img', { src: game.cover, alt: '', loading: 'lazy' })
      : el('span', { class: 'sidebar-game-placeholder', text: (game.title[0] || '?').toUpperCase() });
    list.appendChild(el('button', {
      class: 'sidebar-game',
      dataset: { focusable: '', gameId: game.id },
      'aria-label': `Lancer ${game.title}`,
      onclick: () => launchGame(game.id),
    }, [art, el('span', { class: 'sidebar-game-title', text: game.title })]));
  }
  if (state.games.length > 5) {
    list.appendChild(el('button', {
      class: 'sidebar-game sidebar-game-more',
      dataset: { focusable: '', action: 'open-library' },
      text: `Voir les ${state.games.length} jeux`,
    }));
  }
  if (state.platform === 'win32' && !state.games.some((game) => game.ninogames)) {
    list.appendChild(el('button', {
      class: 'sidebar-game sidebar-game-configure',
      dataset: { focusable: '', action: 'pick-ninogames-library' },
      text: 'Configurer NinoGames…',
    }));
  }
}

function renderCatalogHome() {
  const hero = $('#hero-title');
  if (!hero) return;

  const sourceGames = state.catalog.filter((entry) => ['steamrip', 'ankergames'].includes(catalogSourceKey(entry)));
  const installedNino = state.games.filter((game) => game.ninogames);
  const remoteSourceUnavailable = state.catalogTried && !state.catalogLoading &&
    ['steamrip', 'ankergames'].some((sourceId) => {
      const source = state.catalogSources[sourceId];
      return !source || !(Number(source.count) > 0) || source.stale || source.partial || Boolean(source.error);
    });
  // Les jeux NinoGames restent directement jouables depuis l’accueil, même si
  // les listes web répondent : ce sont des exécutables déjà installés localement.
  const useNinoFallback = installedNino.length > 0 && (
    remoteSourceUnavailable || (state.catalogLoading && sourceGames.length === 0)
  );
  const installedSection = $('#home-nino-installed');
  if (installedSection) installedSection.hidden = installedNino.length === 0;
  const installedMessage = $('#home-nino-installed-message');
  if (installedMessage) {
    installedMessage.textContent = remoteSourceUnavailable
      ? 'Les listes web sont indisponibles ou partielles. Sélectionne un jeu NinoGames installé pour le lancer; ses fichiers restent inchangés.'
      : state.catalogLoading
        ? 'Sélectionne une carte pour lancer un jeu déjà installé pendant le chargement des listes web.'
        : 'Sélectionne une carte pour lancer un jeu déjà installé. Plain OS ne modifie pas ses fichiers.';
  }
  const showNinoSetup = state.platform === 'win32' && remoteSourceUnavailable &&
    sourceGames.length === 0 && installedNino.length === 0;
  const setupSection = $('#home-nino-setup');
  if (setupSection) setupSection.hidden = !showNinoSetup;
  const setupMessage = $('#home-nino-setup-message');
  if (setupMessage) {
    setupMessage.textContent = state.ninogamesLibraryMessage ||
      'Aucun jeu installé n’a été détecté dans la bibliothèque NinoGames configurée.';
  }

  const useInstalledFeature = installedNino.length > 0 && (
    remoteSourceUnavailable || sourceGames.length === 0 || !state.featuredGameChosen
  );
  let featured = useInstalledFeature
    ? installedNino.find((game) => game.id === state.featuredGameId) || installedNino[0] || null
    : state.catalog.find((entry) => entry.id === state.featuredGameId) ||
      state.catalog.find((entry) => entry.cover) ||
      state.catalog[0] || null;
  if (!featured && useNinoFallback) {
    featured = installedNino.find((game) => game.id === state.featuredGameId) || installedNino[0] || null;
  }
  state.featuredGame = featured;
  if (featured) state.featuredGameId = featured.id;

  const eyebrow = $('#hero-eyebrow');
  const description = $('#hero-description');
  const meta = $('#hero-meta');
  const background = $('#hero-background');
  const action = $('#featured-open');
  const isInstalled = Boolean(featured && featured.ninogames);
  const installedFeatureDescription = remoteSourceUnavailable
    ? 'Une ou plusieurs listes web sont indisponibles ou partielles. Ce jeu NinoGames est déjà installé et prêt à être lancé.'
    : state.catalogLoading
      ? 'Chargement des listes web… Ce jeu déjà installé reste jouable.'
      : 'Jeu déjà installé dans NinoGames. Lance-le ici sans modifier ses fichiers.';

  if (eyebrow) eyebrow.textContent = isInstalled ? 'JEUX DÉJÀ INSTALLÉS · NINOGAMES' : featured ? (featured.source || 'FICHE DU CATALOGUE').toUpperCase() : 'CATALOGUE';
  hero.textContent = featured ? featured.title : 'Explore les jeux';
  if (description) {
    description.textContent = isInstalled
      ? installedFeatureDescription
      : featured
        ? (featured.description || `Retrouve la fiche de ce jeu sur ${featured.source || 'la source du catalogue'}.`)
        : state.catalogLoading
          ? 'Chargement des listes SteamRIP et AnkerGames…'
          : !state.catalogTried
            ? 'Préparation du catalogue…'
            : 'Les listes SteamRIP et AnkerGames se chargeront ici dès qu’une connexion sera disponible.';
  }
  if (meta) {
    meta.innerHTML = '';
    if (featured) {
      const source = isInstalled ? 'Déjà installé' : (featured.source || 'Catalogue');
      meta.appendChild(el('span', { text: source }));
      if (featured.version) meta.appendChild(el('span', { text: featured.version }));
      if (!isInstalled && featured.kind === 'external') meta.appendChild(el('span', { text: 'Fiche web' }));
    } else {
      meta.appendChild(el('span', { text: 'Sources SteamRIP · AnkerGames' }));
    }
  }
  if (background) {
    background.innerHTML = '';
    if (featured && featured.cover) background.appendChild(el('img', { src: featured.cover, alt: '', loading: 'eager' }));
  }
  if (action) {
    action.hidden = !featured;
    action.textContent = isInstalled ? 'Lancer le jeu' : featured && featured.kind === 'external' ? 'Ouvrir la fiche' : 'Voir le jeu';
  }

  const picks = $('#hero-picks');
  if (picks) {
    picks.innerHTML = '';
    const candidates = state.catalog.slice(0, 4);
    picks.hidden = candidates.length < 2 || (isInstalled && remoteSourceUnavailable);
    for (const entry of candidates) {
      const art = entry.cover
        ? el('img', { src: entry.cover, alt: '', loading: 'lazy' })
        : el('span', { text: entry.title });
      picks.appendChild(el('button', {
        class: `hero-pick${entry.id === state.featuredGameId ? ' active' : ''}`,
        dataset: { focusable: '', gameId: entry.id },
        'aria-label': `Mettre ${entry.title} à la une`,
        onclick: () => {
          state.featuredGameId = entry.id;
          state.featuredGameChosen = true;
          renderCatalogHome();
        },
      }, [art]));
    }
  }

  const anker = state.catalog.filter((entry) => catalogSourceKey(entry) === 'ankergames');
  const steamrip = state.catalog.filter((entry) => catalogSourceKey(entry) === 'steamrip');
  const other = state.catalog.filter((entry) => catalogSourceKey(entry) === 'other');
  renderStoreRow('home-anker-row', anker, (entry) => activateCatalogEntry(entry));
  renderStoreRow('home-steamrip-row', steamrip, (entry) => activateCatalogEntry(entry));
  renderStoreRow('home-other-row', other, (entry) => activateCatalogEntry(entry));
  renderStoreRow('home-nino-row', installedNino, (game) => launchGame(game.id));

  const sourceFilter = $('#catalog-source-filter')?.value || 'all';
  for (const chip of $$('.source-chip[data-source]')) {
    chip.classList.toggle('active', chip.dataset.source === sourceFilter);
  }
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
    const message = state.catalogLoading
      ? 'Chargement des fiches du catalogue…'
      : !state.catalogTried
        ? 'Préparation des sources du catalogue…'
        : state.catalog.length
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
  renderSidebarInstalled();
  renderCatalogHome();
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
    await refreshMultiplayer();
    toast('Bibliothèque NinoGames configurée');
  } catch (error) {
    toast(`Configuration impossible : ${error.message}`);
  }
}

const PARTY_CODE_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{12}$/i;

function setPartyActionError(message) {
  const node = $('#party-action-error');
  if (!node) return;
  node.textContent = message || '';
  node.hidden = !message;
}

function currentMultiplayerMod() {
  return state.multiplayerMods.find((mod) => mod.id === state.selectedMultiplayerModId) ||
    state.multiplayerMods.find((mod) => mod.installed) || null;
}

function renderEasyTierStatus() {
  const badge = $('#party-network-badge');
  const message = $('#party-network-message');
  const installButton = $('[data-action="easytier-install"]');
  const hostButton = $('[data-action="party-host"]');
  const joinRow = $('.multiplayer-join-row');
  const connected = state.party.status === 'connected';
  const supported = state.multiplayerSupported;

  if (badge) {
    badge.classList.toggle('is-online', connected);
    badge.classList.toggle('is-error', state.party.status === 'error');
    badge.textContent = !supported
      ? 'Windows uniquement'
      : connected
        ? 'Party connectée'
        : state.party.status === 'connecting'
          ? 'Connexion…'
          : state.party.installed
            ? 'EasyTier prêt'
            : 'EasyTier absent';
  }
  if (message) {
    message.textContent = !supported
      ? state.multiplayerMessage || 'Le multijoueur NinoGames nécessite des exécutables Windows.'
      : connected
        ? state.party.role === 'host'
          ? 'Votre réseau privé est actif. Partagez le code affiché avec les autres joueurs.'
          : 'Vous êtes connecté au réseau privé de l’hôte.'
        : state.party.status === 'connecting'
          ? 'Démarrage du réseau privé et vérification de l’adresse EasyTier…'
          : state.party.status === 'error'
            ? state.party.error || 'EasyTier n’a pas pu démarrer.'
            : state.party.installed
              ? 'EasyTier est présent. Créez une party ou saisissez le code partagé par l’hôte.'
              : 'EasyTier sera téléchargé depuis sa release GitHub officielle, uniquement après votre action.';
  }
  if (installButton) {
    installButton.hidden = !supported || state.party.installed;
    installButton.disabled = state.partyActionBusy || Boolean(state.party.installing);
    installButton.textContent = state.party.installing || state.partyActionBusy && state.easyTierProgress
      ? 'Préparation…'
      : 'Préparer EasyTier';
  }
  if (hostButton) {
    hostButton.hidden = !supported || connected;
    hostButton.disabled = !supported || !state.party.installed || state.partyActionBusy;
  }
  if (joinRow) joinRow.hidden = !supported || connected;
  const joinButton = $('[data-action="party-join"]');
  if (joinButton) joinButton.disabled = !supported || !state.party.installed || state.partyActionBusy;

  const progress = $('#easytier-progress');
  const progressMessage = $('#easytier-progress-message');
  const progressBar = $('#easytier-progress-bar');
  if (progress) progress.hidden = !state.easyTierProgress;
  if (progressMessage) progressMessage.textContent = state.easyTierProgress?.msg || '';
  if (progressBar) {
    progressBar.style.width = state.easyTierProgress && Number.isFinite(state.easyTierProgress.pct)
      ? `${Math.max(0, Math.min(100, state.easyTierProgress.pct))}%`
      : state.easyTierProgress?.phase === 'extracting'
        ? '100%'
        : '0%';
  }
}

function makeMultiplayerField(label, control, hintText = '') {
  const field = el('label', { class: 'field multiplayer-field' }, [
    el('span', { text: label }),
    control,
  ]);
  if (hintText) field.appendChild(el('small', { class: 'hint', text: hintText }));
  return field;
}

function renderMultiplayerGameSettings(mod) {
  const wrap = $('#multiplayer-game-settings');
  if (!wrap) return;
  wrap.innerHTML = '';
  if (!mod || state.party.role !== 'host') return;

  const partyConfig = mod.party || {};
  if (partyConfig.launchMode === 'devmap') {
    const mapSelect = el('select', { dataset: { focusable: '', mpField: 'map' } });
    for (const map of (partyConfig.maps || [])) {
      mapSelect.appendChild(el('option', { value: map.id, text: map.name || map.id }));
    }
    mapSelect.value = partyConfig.defaultMap || (partyConfig.maps?.[0]?.id || '');
    wrap.appendChild(makeMultiplayerField('Carte', mapSelect));

    for (const [key, label, fallback, max] of [
      ['timelimit', 'Limite de temps (minutes)', partyConfig.defaultTimelimit ?? 0, 999],
      ['scorelimit', 'Limite de score', partyConfig.defaultScorelimit ?? 250, 99999],
    ]) {
      const input = el('input', {
        type: 'number', min: '0', max: String(max), step: '1', value: String(fallback),
        dataset: { focusable: '', mpField: key },
      });
      wrap.appendChild(makeMultiplayerField(label, input));
    }
    return;
  }

  const schema = partyConfig.hostFields || partyConfig.serverFields || [];
  for (const rawDef of schema) {
    const def = typeof rawDef === 'string' ? { key: rawDef, label: rawDef, type: 'number' } : rawDef;
    if (!def || typeof def.key !== 'string') continue;
    if (def.type === 'bool') {
      const input = el('input', {
        type: 'checkbox',
        dataset: { focusable: '', mpField: def.key, mpType: 'bool' },
      });
      input.checked = def.default !== false;
      const field = el('label', { class: 'field field-check multiplayer-field' }, [
        input,
        el('span', { text: def.label || def.key }),
      ]);
      if (def.hint) field.appendChild(el('small', { class: 'hint', text: def.hint }));
      wrap.appendChild(field);
    } else {
      const input = el('input', {
        type: 'number',
        min: String(def.min ?? 0),
        max: String(def.max ?? 999999),
        step: String(def.step || 1),
        value: String(def.default ?? 0),
        dataset: { focusable: '', mpField: def.key, mpType: 'number' },
      });
      wrap.appendChild(makeMultiplayerField(def.label || def.key, input, def.hint || ''));
    }
  }
}

function renderMultiplayerGameSelector() {
  const select = $('#multiplayer-game-select');
  const action = $('#multiplayer-game-action');
  if (!select || !action) return;
  const installed = state.multiplayerMods.filter((mod) => mod.installed && mod.supported !== false);
  select.innerHTML = '';
  if (!installed.length) {
    select.appendChild(el('option', { value: '', text: 'Aucun mod compatible détecté' }));
    select.disabled = true;
    state.selectedMultiplayerModId = null;
    renderMultiplayerGameSettings(null);
    action.disabled = true;
    action.textContent = state.party.role === 'host' ? 'Démarrer la partie' : 'Rejoindre le jeu';
    return;
  }

  select.disabled = false;
  if (!installed.some((mod) => mod.id === state.selectedMultiplayerModId)) {
    state.selectedMultiplayerModId = installed[0].id;
  }
  for (const mod of installed) {
    select.appendChild(el('option', { value: mod.id, text: `${mod.name} — ${mod.gameTitle}` }));
  }
  select.value = state.selectedMultiplayerModId;
  select.onchange = () => {
    state.selectedMultiplayerModId = select.value;
    renderMultiplayerGameSelector();
  };

  const mod = currentMultiplayerMod();
  renderMultiplayerGameSettings(mod);
  const isHost = state.party.role === 'host';
  action.textContent = isHost ? 'Démarrer la partie' : 'Rejoindre le jeu';
  action.disabled = state.partyActionBusy || !mod || (isHost ? !mod.hostAvailable : !mod.joinAvailable);
  const hint = $('#multiplayer-game-hint');
  if (hint && mod && isHost && !mod.hostAvailable) hint.textContent = mod.hostMissingReason || 'Le serveur hôte déjà installé est introuvable.';
  else if (hint && mod && !isHost) hint.textContent = 'Choisissez le même jeu que l’hôte. Certains jeux ouvrent leur menu réseau avec l’adresse déjà renseignée.';
  else if (hint) hint.textContent = '';
}

function renderMultiplayerMembers() {
  const list = $('#party-member-list');
  const count = $('#party-member-count');
  const empty = $('#party-member-empty');
  if (!list || !count || !empty) return;
  list.innerHTML = '';
  const members = state.partyMembers.slice().sort((a, b) => {
    const hostIp = state.party.hostIp || '10.244.244.1';
    if (a.ip === hostIp && b.ip !== hostIp) return -1;
    if (b.ip === hostIp && a.ip !== hostIp) return 1;
    return String(a.ip).localeCompare(String(b.ip));
  });
  count.textContent = String(members.length);
  empty.hidden = members.length > 0;
  for (const member of members) {
    const isHost = member.ip === (state.party.hostIp || '10.244.244.1');
    const isSelf = Boolean(member.isSelf) || member.ip === state.party.selfIp;
    const name = member.hostname || (isSelf ? 'Cet appareil' : 'Joueur');
    const meta = el('div', { class: 'multiplayer-member-meta' }, [
      el('strong', { text: name }),
      el('span', { text: member.ip || '—' }),
    ]);
    const badges = el('div', { class: 'multiplayer-member-badges' });
    if (isHost) badges.appendChild(el('span', { class: 'multiplayer-member-badge', text: 'Hôte' }));
    if (isSelf) badges.appendChild(el('span', { class: 'multiplayer-member-badge is-self', text: 'Vous' }));
    list.appendChild(el('div', { class: 'multiplayer-member' }, [
      el('span', { class: 'multiplayer-member-avatar', text: (name[0] || 'J').toUpperCase() }),
      meta,
      badges,
      member.latencyMs ? el('span', { class: 'multiplayer-member-ping', text: `${member.latencyMs} ms` }) : null,
    ]));
  }
}

function ensurePartyMemberPolling() {
  const connected = state.party.status === 'connected' && typeof plain.getPartyMembers === 'function';
  if (connected && !state.partyMembersTimer) {
    state.partyMembersTimer = setInterval(() => { void refreshPartyMembers(); }, 3000);
    void refreshPartyMembers();
  } else if (!connected && state.partyMembersTimer) {
    clearInterval(state.partyMembersTimer);
    state.partyMembersTimer = null;
    state.partyMembers = [];
  }
}

async function refreshPartyMembers() {
  if (state.party.status !== 'connected') return;
  try {
    const result = await plain.getPartyMembers();
    state.partyMembers = result && Array.isArray(result.members) ? result.members : [];
  } catch {
    state.partyMembers = [];
  }
  renderMultiplayerMembers();
}

function renderMultiplayerMods() {
  const list = $('#multiplayer-mod-list');
  if (!list) return;
  list.innerHTML = '';
  for (const mod of state.multiplayerMods) {
    const statusText = mod.supported === false
      ? 'Windows uniquement'
      : mod.installed
        ? 'Détecté · déjà installé'
        : 'Non détecté';
    const status = el('span', {
      class: `multiplayer-mod-status${mod.installed ? ' is-ready' : ''}`,
      text: statusText,
    });
    const mapCount = (mod.party?.maps || []).length;
    const detail = mod.installed
      ? `${mapCount ? `${mapCount} cartes` : 'Mode réseau'}${mod.party?.port ? ` · port ${mod.party.port}` : ''}`
      : (mod.missingReason || state.multiplayerMessage || 'Mod non détecté.');
    const card = el('article', { class: `multiplayer-mod-card${mod.installed ? ' is-ready' : ''}` }, [
      el('div', { class: 'multiplayer-mod-card-top' }, [
        el('div', {}, [el('h3', { text: mod.name }), el('p', { class: 'multiplayer-mod-game', text: mod.gameTitle })]),
        status,
      ]),
      el('p', { class: 'multiplayer-mod-tagline', text: mod.tagline || '' }),
      el('p', { class: mod.installed ? 'multiplayer-mod-detail' : 'multiplayer-mod-missing', text: detail }),
    ]);
    if (mod.installed && mod.supported !== false) {
      card.appendChild(el('button', {
        class: 'btn btn-ghost multiplayer-mod-launch',
        dataset: { focusable: '', action: 'multiplayer-mod-launch', modId: mod.id },
        text: 'Lancer le mod',
      }));
      if (mod.hostMissingReason) card.appendChild(el('p', { class: 'multiplayer-mod-missing', text: mod.hostMissingReason }));
    }
    list.appendChild(card);
  }
  if (!state.multiplayerMods.length) {
    list.appendChild(el('p', { class: 'empty', text: state.multiplayerMessage || 'Aucun jeu multijoueur configuré.' }));
  }
}

function renderMultiplayer() {
  const platformWarning = $('#multiplayer-platform-warning');
  const libraryMessage = $('#multiplayer-library-message');
  const configureButton = $('#multiplayer-configure-library');
  const supported = state.multiplayerSupported;
  if (platformWarning) {
    platformWarning.textContent = supported ? '' : state.multiplayerMessage;
    platformWarning.hidden = supported;
  }
  if (libraryMessage) {
    libraryMessage.textContent = !supported || (state.multiplayerLibraryFound && !state.multiplayerMessage)
      ? ''
      : (state.multiplayerMessage || 'Bibliothèque NinoGames introuvable. Sélectionnez sudata.json pour détecter vos jeux locaux.');
    libraryMessage.hidden = !libraryMessage.textContent;
  }
  if (configureButton) configureButton.hidden = !supported || (state.multiplayerLibraryFound && !state.multiplayerMessage);
  renderEasyTierStatus();

  const connectedPanel = $('#party-connected-panel');
  const connected = state.party.status === 'connected';
  if (connectedPanel) connectedPanel.hidden = !connected;
  const roleLabel = $('#party-role-label');
  const hostAddress = $('#party-host-address');
  const codeWrap = $('#party-code-wrap');
  const codeValue = $('#party-code-value');
  if (roleLabel) roleLabel.textContent = state.party.role === 'host' ? 'Hôte' : 'Joueur';
  if (hostAddress) hostAddress.textContent = `${state.party.hostIp || '10.244.244.1'}:${currentMultiplayerMod()?.party?.port || 'LAN'}`;
  if (codeWrap) codeWrap.hidden = !connected || state.party.role !== 'host';
  if (codeValue) codeValue.textContent = state.party.code || 'Code indisponible';
  renderMultiplayerGameSelector();
  renderMultiplayerMembers();
  ensurePartyMemberPolling();
  renderMultiplayerMods();
}

let multiplayerRefreshInProgress = false;
async function refreshMultiplayer() {
  if (multiplayerRefreshInProgress || typeof plain.getMultiplayerMods !== 'function') return;
  multiplayerRefreshInProgress = true;
  const revision = ++state.multiplayerRefreshRevision;
  try {
    const [modsResult, partyResult] = await Promise.allSettled([
      plain.getMultiplayerMods(),
      typeof plain.getPartyState === 'function' ? plain.getPartyState() : Promise.resolve(null),
    ]);
    if (revision !== state.multiplayerRefreshRevision) return;
    if (modsResult.status === 'fulfilled' && modsResult.value) {
      state.multiplayerMods = Array.isArray(modsResult.value.mods) ? modsResult.value.mods : [];
      state.multiplayerSupported = modsResult.value.supported === true;
      state.multiplayerMessage = modsResult.value.message || '';
      state.multiplayerLibraryFound = Boolean(modsResult.value.libraryFound);
    } else if (modsResult.status === 'rejected') {
      state.multiplayerMessage = `Détection impossible : ${modsResult.reason?.message || modsResult.reason}`;
    }
    if (partyResult.status === 'fulfilled' && partyResult.value) state.party = partyResult.value;
    else if (partyResult.status === 'rejected') console.error('État EasyTier indisponible:', partyResult.reason);
    renderMultiplayer();
  } finally {
    multiplayerRefreshInProgress = false;
  }
}

function updatePartyState(partyState) {
  if (!partyState || typeof partyState !== 'object') return;
  state.party = partyState;
  renderMultiplayer();
}

function updateEasyTierProgress(progress) {
  state.easyTierProgress = progress || null;
  renderEasyTierStatus();
  if (progress && ['done', 'error'].includes(progress.phase)) {
    setTimeout(() => {
      if (state.easyTierProgress === progress) {
        state.easyTierProgress = null;
        void refreshMultiplayer();
      }
    }, 1800);
  }
}

async function prepareEasyTier() {
  setPartyActionError('');
  state.partyActionBusy = true;
  renderMultiplayer();
  try {
    const result = await plain.installEasyTier();
    if (result && result.error) throw new Error(result.error);
    state.party = await plain.getPartyState();
    toast('EasyTier prêt.');
  } catch (error) {
    setPartyActionError(error.message || String(error));
  } finally {
    state.partyActionBusy = false;
    await refreshMultiplayer();
  }
}

async function createMultiplayerParty() {
  setPartyActionError('');
  state.partyActionBusy = true;
  state.party = { ...state.party, status: 'connecting' };
  renderMultiplayer();
  try {
    const result = await plain.hostParty();
    state.party = await plain.getPartyState();
    if (result && result.error) throw new Error(result.error);
    setPartyActionError('');
    toast('Party créée. Partagez le code affiché.');
  } catch (error) {
    state.party = await plain.getPartyState().catch(() => state.party);
    setPartyActionError(error.message || String(error));
  } finally {
    state.partyActionBusy = false;
    renderMultiplayer();
  }
}

async function joinMultiplayerParty() {
  const input = $('#party-join-code');
  const code = input ? input.value.trim() : '';
  if (!PARTY_CODE_PATTERN.test(code)) {
    setPartyActionError('Code invalide. Format attendu : abcd1234-ef56ab78cdef.');
    return;
  }
  setPartyActionError('');
  state.partyActionBusy = true;
  state.party = { ...state.party, status: 'connecting' };
  renderMultiplayer();
  try {
    const result = await plain.joinParty(code);
    state.party = await plain.getPartyState();
    if (result && result.error) throw new Error(result.error);
    if (input) input.value = '';
    toast('Connecté à la party.');
  } catch (error) {
    state.party = await plain.getPartyState().catch(() => state.party);
    setPartyActionError(error.message || String(error));
  } finally {
    state.partyActionBusy = false;
    renderMultiplayer();
  }
}

async function leaveMultiplayerParty() {
  setPartyActionError('');
  state.partyActionBusy = true;
  renderMultiplayer();
  try {
    const result = await plain.leaveParty();
    if (result && result.error) throw new Error(result.error);
    state.party = await plain.getPartyState();
    state.partyMembers = [];
    $('#multiplayer-game-hint').textContent = '';
    toast('Party quittée.');
  } catch (error) {
    setPartyActionError(error.message || String(error));
  } finally {
    state.partyActionBusy = false;
    await refreshMultiplayer();
  }
}

function readMultiplayerGameOptions(mod) {
  const input = { modId: mod.id };
  const wrap = $('#multiplayer-game-settings');
  if (!wrap) return input;
  for (const field of $$('[data-mp-field]', wrap)) {
    const key = field.dataset.mpField;
    if (key === 'map') input.map = field.value;
    else if (field.type === 'checkbox' || field.dataset.mpType === 'bool') {
      (input.fields ||= {})[key] = Boolean(field.checked);
    } else {
      (input.fields ||= {})[key] = Number(field.value);
      if (mod.party?.launchMode === 'devmap') input[key] = Number(field.value);
    }
  }
  return input;
}

async function runMultiplayerGameAction() {
  const mod = currentMultiplayerMod();
  if (!mod) return;
  setPartyActionError('');
  state.partyActionBusy = true;
  renderMultiplayerGameSelector();
  const options = readMultiplayerGameOptions(mod);
  try {
    const result = state.party.role === 'host'
      ? await plain.hostMultiplayerGame(options)
      : await plain.joinMultiplayerGame(mod.id);
    if (result && result.error) throw new Error(result.error);
    const hint = $('#multiplayer-game-hint');
    if (hint) hint.textContent = result.hint || (state.party.role === 'host'
      ? `Serveur actif sur ${result.ip || state.party.hostIp}:${result.port || mod.party?.port}.`
      : `Lancement de ${mod.name} vers l’hôte ${result.ip || state.party.hostIp}:${result.port || mod.party?.port}.`);
    toast(state.party.role === 'host' ? 'Partie démarrée.' : 'Jeu lancé vers l’hôte.');
  } catch (error) {
    setPartyActionError(error.message || String(error));
  } finally {
    state.partyActionBusy = false;
    renderMultiplayerGameSelector();
  }
}

async function launchMultiplayerMod(modId) {
  const mod = state.multiplayerMods.find((entry) => entry.id === modId);
  if (!mod || !mod.installed) return;
  try {
    await plain.launchMultiplayerGame(modId);
    toast(`${mod.name} lancé.`);
  } catch (error) {
    setPartyActionError(error.message || String(error));
    showView('multiplayer');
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
  state.catalogTried = true;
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
  const searchInput = $('#catalog-search');
  if (searchInput) searchInput.placeholder = `Rechercher parmi ${state.catalog.length} jeux`;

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
  renderCatalogHome();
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
    state.catalogPage = 1;
    setCatalogStatus(`${manifest.name || 'Catalogue local'} — ${state.catalog.length} jeu(x)`);
    renderCatalog();
    renderCatalogHome();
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
      if (state.view !== 'browse') {
        showView('browse');
        setFocus(search);
      }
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
      runAction(actionNode.dataset.action, actionNode);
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
    if (event.key === 'Enter' && event.target.id === 'party-join-code') {
      event.preventDefault();
      void joinMultiplayerParty();
      return;
    }
    if (event.ctrlKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      setFocus($('#catalog-search'));
      return;
    }
    if (event.key === 'Enter' && event.target.id === 'catalog-search') {
      event.preventDefault();
      showView('browse');
      setFocus($('#catalog-search'));
      return;
    }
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
        if (key === 'ninogamesLibraryPath') return Promise.all([refreshGames(), refreshMultiplayer()]);
        return undefined;
      })
      .catch(() => {});
  });
}

function runAction(action, actionNode = null) {
  switch (action) {
    case 'add-game':
      addGameFlow();
      break;
    case 'library-refresh':
      Promise.all([refreshGames(), refreshMultiplayer()]);
      break;
    case 'pick-ninogames-library':
      pickNinoGamesLibrary();
      break;
    case 'multiplayer-refresh':
      refreshMultiplayer();
      break;
    case 'easytier-install':
      prepareEasyTier();
      break;
    case 'party-host':
      createMultiplayerParty();
      break;
    case 'party-join':
      joinMultiplayerParty();
      break;
    case 'party-leave':
      leaveMultiplayerParty();
      break;
    case 'multiplayer-game-action':
      runMultiplayerGameAction();
      break;
    case 'multiplayer-mod-launch':
      if (actionNode) launchMultiplayerMod(actionNode.dataset.modId);
      break;
    case 'open-catalog':
      showView('catalog');
      break;
    case 'open-browse':
      showView('browse');
      break;
    case 'open-library':
      showView('library');
      break;
    case 'catalog-source': {
      const sourceFilter = $('#catalog-source-filter');
      if (sourceFilter) sourceFilter.value = (actionNode && actionNode.dataset.source) || 'all';
      state.catalogPage = 1;
      showView('browse');
      renderCatalog();
      break;
    }
    case 'featured-open':
      if (state.featuredGame) {
        if (state.featuredGame.ninogames) launchGame(state.featuredGame.id);
        else activateCatalogEntry(state.featuredGame);
      }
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

  // Remplace l’HTML provisoire avant le premier appel IPC, parfois lent au démarrage.
  renderCatalogHome();
  renderCatalog();
  setCatalogStatus('Préparation du catalogue…');

  const firstCatalogAction = firstVisibleFocusable($('#view-catalog'));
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
    if (typeof plain.onPartyState === 'function') plain.onPartyState(updatePartyState);
    if (typeof plain.onPartyEvent === 'function') {
      plain.onPartyEvent((event) => {
        if (event && event.type === 'error' && event.message) setPartyActionError(event.message);
        if (event && event.type === 'exit') void refreshMultiplayer();
      });
    }
    if (typeof plain.onEasyTierProgress === 'function') plain.onEasyTierProgress(updateEasyTierProgress);
    if (typeof plain.onMultiplayerGameEnded === 'function') {
      plain.onMultiplayerGameEnded((event) => {
        if (event && event.error) setPartyActionError(`Le jeu s’est fermé avec une erreur : ${event.error}`);
      });
    }
    if (typeof plain.onMultiplayerServerEnded === 'function') {
      plain.onMultiplayerServerEnded((event) => {
        if (event && state.party.status === 'connected') {
          setPartyActionError('Le serveur dédié de la party s’est arrêté.');
        }
      });
    }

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
    void refreshMultiplayer().catch((error) => console.error('Erreur de détection multijoueur :', error));
  } catch (error) {
    showStartupError(error);
  }
})();
