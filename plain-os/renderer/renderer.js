'use strict';

/**
 * renderer.js — interface Plain OS (noir et blanc, usage téléviseur).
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
    if (dir === 'left') { if (dx > -4) continue; primary = -dx; cross = Math.abs(dy); }
    else if (dir === 'right') { if (dx < 4) continue; primary = dx; cross = Math.abs(dy); }
    else if (dir === 'up') { if (dy > -4) continue; primary = -dy; cross = Math.abs(dx); }
    else if (dir === 'down') { if (dy < 4) continue; primary = dy; cross = Math.abs(dx); }
    else continue;
    const score = primary + cross * 0.6;
    if (score < bestScore) { bestScore = score; best = node; }
  }
  if (best) setFocus(best);
}

function activateFocused() {
  const cur = currentFocus();
  if (!cur) return;
  if (cur.tagName === 'INPUT' || cur.tagName === 'TEXTAREA') {
    if (cur.id === 'catalog-search') { showView('browse'); setFocus(cur); }
    else if (cur.type === 'checkbox') cur.click();
    return;
  }
  cur.click();
}

function handleAction(action) {
  switch (action) {
    case 'up': moveFocus('up'); break;
    case 'down': moveFocus('down'); break;
    case 'left': moveFocus('left'); break;
    case 'right': moveFocus('right'); break;
    case 'confirm': activateFocused(); break;
    case 'back': goBack(); break;
    case 'start': togglePower(); break;
    case 'pageLeft': cycleTab(-1); break;
    case 'pageRight': cycleTab(1); break;
    default: break;
  }
}

function goBack() {
  if (!$('#power-menu').hidden) { closePower(); return; }
  if (!$('#modal').hidden) { closeModal(); return; }
  if (!$('#overlay').hidden) { hideOverlay(); return; }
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
      class: tab.id === state.view ? 'nav-item active' : 'nav-item',
      dataset: { focusable: '', tab: tab.id },
      'aria-label': tab.label,
      ...(tab.id === state.view ? { 'aria-current': 'page' } : {}),
      onclick: () => showView(tab.id),
    }, [
      el('span', { class: 'nav-icon', text: tab.icon, 'aria-hidden': 'true' }),
      el('span', { class: 'nav-label', text: tab.label }),
    ]);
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
  if (id === 'library') void loadLibraryGames(); // Charge le catalogue local
}

// --- LOGIQUE BIBLIOTHÈQUE LOCALE ---
async function loadLibraryGames() {
  const grid = $('#games');
  if (!grid) return;
  grid.innerHTML = '';
  try {
    const games = await plain.getGames();
    if (!games || games.length === 0) {
      const empty = $('#library-empty');
      if (empty) empty.hidden = false;
      return;
    }
    const empty = $('#library-empty');
    if (empty) empty.hidden = true;

    games.forEach(game => {
      const card = document.createElement('div');
      card.className = 'tile';
      card.dataset.focusable = '';
      card.setAttribute('tabindex', '-1');
      const coverHtml = game.cover ? `<img src="${game.cover}" style="width:100%; height:160px; object-fit:cover;">` : `<div style="width:100%; height:160px; background:#1e1e1e; display:flex; align-items:center; justify-content:center; font-size:2rem;">${game.title.slice(0,1)}</div>`;
      let btnText = 'Télécharger', action = 'download';
      if (game.state === 'installed') { btnText = 'Jouer'; action = 'play'; }
      else if (game.state === 'downloaded') { btnText = 'Installer'; action = 'install'; }

      card.innerHTML = `
        <div class="tile-cover">${coverHtml}</div>
        <div class="tile-title">${game.title}</div>
        <div class="tile-meta">${game.source || 'Local'}</div>
        <button class="btn" style="margin-top:8px; width:100%;">${btnText}</button>
      `;
      
      const btn = card.querySelector('button');
      btn.addEventListener('click', async (e) => {
        e.stopPropagation(); btn.disabled = true;
        const prev = btn.innerText; btn.innerText = '...';
        try {
          if (action === 'download') {
            const res = await plain.installGame(game);
            if (res.status === 'downloaded' || res.status === 'already-downloaded') { loadLibraryGames(); } 
            else { btn.disabled = false; btn.innerText = prev; }
          } else {
            const res = await plain.launchGame(game);
            if (res.status !== 'launched') { btn.disabled = false; btn.innerText = prev; }
          }
        } catch (err) { btn.disabled = false; btn.innerText = prev; }
      });
      grid.appendChild(card);
    });
  } catch (err) { console.error(err); }
}

if (plain && plain.onDownloadProgress) {
  plain.onDownloadProgress((chunk) => {
    const el = $('#catalog-status');
    if (el) el.innerText = chunk.trim();
  });
}

// ... (le reste de tes fonctions existantes : renderGames, setCatalogStatus, createStoreCard, renderStoreRow, renderCatalogHome, renderCatalog, renderUpdates, renderSettings, openModal, closeModal, togglePower, closePower, refreshGames, pickNinoGamesLibrary, refreshMultiplayer, launchGame, addGameFlow, refreshCatalog, importLocalManifest, activateCatalogEntry, checkUpdates, downloadUpdate, startClock, bindCatalogFilters, bindGlobalActions, runAction, runPower, toggleFullscreen, startGamepadPoller, initializeShell, init) ...
