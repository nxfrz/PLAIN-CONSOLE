
'use strict';

/* =========================================
   PLAIN-CONSOLE — RENDERER.JS
   ========================================= */

const api = window.api;

/* =========================================
   ÉLÉMENTS HTML
   ========================================= */

const gamesContainer = document.querySelector('#games');
const toastElement = document.querySelector('#toast');

let toastTimeout = null;

/* =========================================
   NOTIFICATIONS
   ========================================= */

function showToast(message, duration = 3000) {
  if (!toastElement) {
    console.warn('[PLAIN-CONSOLE]', message);
    return;
  }

  toastElement.textContent = message;
  toastElement.classList.add('visible');

  clearTimeout(toastTimeout);

  toastTimeout = setTimeout(() => {
    toastElement.classList.remove('visible');
  }, duration);
}

/* =========================================
   UTILITAIRES
   ========================================= */

function createElement(tag, className, text) {
  const element = document.createElement(tag);

  if (className) {
    element.className = className;
  }

  if (text !== undefined) {
    element.textContent = text;
  }

  return element;
}

function getGameTitle(game) {
  return game.title || game.name || 'Jeu sans titre';
}

function getGameSource(game) {
  return game.source || 'Source inconnue';
}

/* =========================================
   ÉTAT D'UN JEU
   ========================================= */

async function getGameStatus(game) {
  try {
    const result = await api.installGame(game);

    if (!result || !result.success) {
      return {
        state: 'unknown',
        message: 'État inconnu'
      };
    }

    if (game.installed) {
      return {
        state: 'installed',
        message: 'Installé'
      };
    }

    if (result.exists) {
      return {
        state: 'downloaded',
        message: 'Archive disponible'
      };
    }

    return {
      state: 'idle',
      message: 'Non téléchargé'
    };
  } catch (error) {
    console.error('Erreur état du jeu:', error);

    return {
      state: 'unknown',
      message: 'État indisponible'
    };
  }
}

/* =========================================
   CRÉATION D'UNE CARTE
   ========================================= */

async function createGameCard(game) {
  const card = createElement('article', 'game-card');

  card.dataset.gameId = String(game.id || '');

  const title = createElement(
    'h3',
    'game-card-title',
    getGameTitle(game)
  );

  const source = createElement(
    'p',
    'game-card-source',
    getGameSource(game)
  );

  const statusElement = createElement(
    'p',
    'game-card-status',
    'Vérification...'
  );

  const actionButton = createElement(
    'button',
    'game-card-action',
    'Chargement...'
  );

  actionButton.type = 'button';
  actionButton.disabled = true;

  card.append(
    title,
    source,
    statusElement,
    actionButton
  );

  const status = await getGameStatus(game);

  statusElement.textContent = status.message;
  statusElement.dataset.state = status.state;

  actionButton.disabled = false;

  switch (status.state) {
    case 'installed':
      actionButton.textContent = 'Jouer';
      actionButton.addEventListener('click', () => {
        showToast(
          'Le lancement doit être relié à ton gestionnaire de jeux.'
        );
      });
      break;

    case 'downloaded':
      actionButton.textContent = 'Installer';
      actionButton.addEventListener('click', () => {
        showToast(
          'L’archive est disponible. Installation à relier à ton gestionnaire.'
        );
      });
      break;

    case 'idle':
      actionButton.textContent = 'Télécharger';
      actionButton.addEventListener('click', () => {
        showToast(
          'Aucune archive locale disponible.'
        );
      });
      break;

    default:
      actionButton.textContent = 'Indisponible';
      actionButton.disabled = true;
      break;
  }

  return card;
}

/* =========================================
   CHARGEMENT DE LA BIBLIOTHÈQUE
   ========================================= */

async function loadLibraryGames() {
  if (!gamesContainer) {
    console.error('Élément #games introuvable.');
    return;
  }

  gamesContainer.innerHTML = '';

  const loading = createElement(
    'p',
    'library-loading',
    'Chargement de la bibliothèque...'
  );

  gamesContainer.appendChild(loading);

  try {
    const games = await api.getGames();

    gamesContainer.innerHTML = '';

    if (!Array.isArray(games) || games.length === 0) {
      const empty = createElement(
        'p',
        'library-empty',
        'Aucun jeu dans la bibliothèque.'
      );

      gamesContainer.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();

    for (const game of games) {
      const card = await createGameCard(game);
      fragment.appendChild(card);
    }

    gamesContainer.appendChild(fragment);

  } catch (error) {
    console.error(
      '[PLAIN-CONSOLE] Erreur chargement bibliothèque:',
      error
    );

    gamesContainer.innerHTML = '';

    const errorElement = createElement(
      'p',
      'library-error',
      'Impossible de charger la bibliothèque.'
    );

    gamesContainer.appendChild(errorElement);

    showToast('Erreur pendant le chargement des jeux.');
  }
}

/* =========================================
   PROGRESSION DES TÉLÉCHARGEMENTS
   ========================================= */

function initializeDownloadProgress() {
  if (typeof api.onDownloadProgress !== 'function') {
    return;
  }

  api.onDownloadProgress((progress) => {
    if (!progress) return;

    const percentage = Number(progress.percentage);

    if (Number.isFinite(percentage)) {
      showToast(
        `Téléchargement : ${Math.max(0, Math.min(100, percentage))}%`,
        1500
      );
    }
  });
}

/* =========================================
   INITIALISATION
   ========================================= */

document.addEventListener('DOMContentLoaded', async () => {
  initializeDownloadProgress();

  await loadLibraryGames();

  console.log('[PLAIN-CONSOLE] Renderer initialisé.');
});

/* =========================================
   EXPORT POUR LES AUTRES SCRIPTS
   ========================================= */

window.loadLibraryGames = loadLibraryGames;
window.showToast = showToast;
