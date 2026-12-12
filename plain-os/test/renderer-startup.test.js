'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const rendererDir = path.join(__dirname, '..', 'renderer');
const html = fs.readFileSync(path.join(rendererDir, 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(rendererDir, 'renderer.js'), 'utf8');
const styles = fs.readFileSync(path.join(rendererDir, 'styles.css'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

test('Plain OS affiche directement le Catalogue sans écran de démarrage', () => {
  assert.doesNotMatch(`${html}\n${renderer}\n${styles}\n${main}`, /splash/i);

  assert.match(html, /<section class="view active" id="view-catalog" data-view="catalog">/);
  assert.match(html, /<section class="view" id="view-library" data-view="library" hidden>/);
  assert.match(html, /id="startup-status"[^>]*aria-live="polite"[^>]*hidden/);
  assert.match(renderer, /function setStartupStatus\(message\)/);
  assert.match(renderer, /view:\s*'catalog'/);
  assert.match(renderer, /if \(!state\.settingsReady \|\| state\.catalogTried\) return;/);
  assert.ok(
    renderer.indexOf('initializeShell();') < renderer.indexOf('(async function init()'),
    'la structure du catalogue doit être activée avant l’initialisation asynchrone'
  );
});

test('le Catalogue distingue les fiches SteamRIP/AnkerGames des fichiers téléchargeables', () => {
  assert.match(html, /SteamRIP et AnkerGames/);
  assert.match(html, /id="catalog-search"/);
  assert.match(html, /id="catalog-source-filter"/);
  assert.match(main, /catalog:sourceLists/);
  assert.match(renderer, /entry\.kind === 'external'/);
  assert.match(renderer, /Ouvrir la fiche web/);
  assert.match(renderer, /ne télécharge ni n’installe les jeux depuis ces fiches/);
});
