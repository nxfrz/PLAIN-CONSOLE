// language: JavaScript, file: plain-os/renderer/app.js, target: Electron Renderer
// Note : ce fichier est chargé par index.html. Il utilise window.api (exposé par preload.js)

const grid = document.getElementById('games-grid') || document.getElementById('app');
const searchInput = document.getElementById('search-input');
const statusBar = document.getElementById('status');

let allGames = [];
let filter = '';

async function refresh() {
  if (statusBar) statusBar.textContent = 'Chargement du catalogue...';
  try {
    // On utilise l'API exposée par le preload
    allGames = await window.api.getGames();
    if (statusBar) statusBar.textContent = `${allGames.length} jeux dans le catalogue`;
    render();
  } catch (err) {
    if (statusBar) statusBar.textContent = `Erreur: ${err.message}`;
  }
}

function render() {
  if (!grid) return;
  grid.innerHTML = '';
  
  const filtered = allGames.filter((g) =>
    g.title.toLowerCase().includes(filter.toLowerCase())
  );

  filtered.forEach((game) => {
    const card = document.createElement('div');
    card.className = 'game-card';
    card.dataset.state = game.state || 'idle';

    const cover = document.createElement('div');
    cover.className = 'game-cover';
    if (game.cover) {
      cover.style.backgroundImage = `url("${game.cover}")`;
    } else {
      cover.textContent = game.title.slice(0, 1).toUpperCase();
    }

    const info = document.createElement('div');
    info.className = 'game-info';

    const title = document.createElement('h3');
    title.className = 'game-title';
    title.textContent = game.title;

    const source = document.createElement('span');
    source.className = 'game-source';
    source.textContent = game.source || '—';

    const btn = document.createElement('button');
    btn.className = 'game-btn';

    if (game.state === 'installed') {
      btn.textContent = 'Play';
      btn.classList.add('btn-play');
    } else if (game.state === 'downloaded') {
      btn.textContent = 'Install';
      btn.classList.add('btn-install');
    } else {
      btn.textContent = 'Télécharger';
      btn.classList.add('btn-download');
    }

    btn.addEventListener('click', () => onAction(game, btn));

    info.appendChild(title);
    info.appendChild(source);
    info.appendChild(btn);
    card.appendChild(cover);
    card.appendChild(info);
    grid.appendChild(card);
  });
}

async function onAction(game, btn) {
  btn.disabled = true;
  const prev = btn.textContent;

  try {
    if (game.state === 'installed') {
      btn.textContent = 'Lancement...';
      const res = await window.api.launchGame(game);
      if (res.status !== 'launched') {
        if (statusBar) statusBar.textContent = `Erreur: ${res.message}`;
        btn.textContent = prev;
        btn.disabled = false;
      } else {
        btn.textContent = 'Play';
        btn.disabled = false;
      }
      return;
    }

    if (game.state === 'downloaded') {
      btn.textContent = 'Installation...';
      const res = await window.api.launchGame(game);
      if (res.status === 'launched') {
        game.state = 'installed';
        render();
      } else {
        if (statusBar) statusBar.textContent = `Erreur: ${res.message}`;
        btn.textContent = prev;
        btn.disabled = false;
      }
      return;
    }

    // idle → télécharger
    btn.textContent = 'Téléchargement...';
    const res = await window.api.installGame(game);
    if (res.status === 'downloaded' || res.status === 'already-downloaded') {
      game.state = 'downloaded';
      render();
    } else {
      if (statusBar) statusBar.textContent = `Erreur: ${res.message || res.status}`;
      btn.textContent = prev;
      btn.disabled = false;
    }
  } catch (err) {
    if (statusBar) statusBar.textContent = `Erreur: ${err.message}`;
    btn.textContent = prev;
    btn.disabled = false;
  }
}

if (searchInput) {
  searchInput.addEventListener('input', (e) => {
    filter = e.target.value;
    render();
  });
}

// Écoute de la progression du téléchargement depuis le main process
if (window.api && window.api.onDownloadProgress) {
  window.api.onDownloadProgress((chunk) => {
    if (statusBar) statusBar.textContent = chunk.trim().slice(-200);
  });
}

refresh();
