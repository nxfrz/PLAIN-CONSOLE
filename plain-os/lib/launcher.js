'use strict';

/**
 * launcher.js — construction et exécution des commandes de jeux.
 *
 * Deux familles sont prises en charge :
 *   - kind "linux"    : un exécutable Linux quelconque (binaire, script exécutable…)
 *   - kind "appimage" : un AppImage ; retombe sur `--appimage-extract-and-run`
 *                       lorsque FUSE n'est pas disponible (fréquent en live USB) ;
 *   - kind "windows"  : un exécutable `.exe`, seulement sur Windows.
 *
 * Les dépendances (fs, PATH, spawn) sont injectables pour les tests.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function hasCommand(name, env = process.env, fsDep = fs) {
  const dirs = String(env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    try {
      if (fsDep.accessSync(path.join(dir, name), fsDep.constants.X_OK) === undefined) return true;
    } catch {
      /* ignorer */
    }
  }
  return false;
}

/**
 * FUSE est-il utilisable ? On vérifie /dev/fuse et un binaire fusermount.
 * @param {{fs?: object, env?: object}} deps
 */
function fuseAvailable(deps = {}) {
  const fsDep = deps.fs || fs;
  const env = deps.env || process.env;
  try {
    fsDep.accessSync('/dev/fuse', fsDep.constants ? fsDep.constants.F_OK : 0);
  } catch {
    return false;
  }
  return hasCommand('fusermount', env, fsDep) || hasCommand('fusermount3', env, fsDep);
}

/** Rend un chemin exécutable (les AppImage téléchargées ne le sont pas toujours). */
function makeExecutable(filePath, deps = {}) {
  const fsDep = deps.fs || fs;
  try {
    fsDep.chmodSync(filePath, 0o755);
    return true;
  } catch {
    return false;
  }
}

/**
 * Construit la commande de lancement sans l'exécuter.
 * @returns {{cmd: string, args: string[], cwd: string, env: object, appimage: boolean}}
 */
function resolveCommand(game, opts = {}) {
  if (!game || typeof game.path !== 'string' || game.path.length === 0) {
    throw new Error('Jeu sans chemin exécutable');
  }
  const args = Array.isArray(game.args) ? game.args.map(String) : [];
  const cwd = path.dirname(path.resolve(game.path));
  const env = { ...process.env, ...(opts.env || {}) };

  if (game.kind === 'appimage') {
    // Pas de FUSE : on extrait à la volée dans /tmp puis on exécute.
    const useExtract = opts.forceExtractAndRun === true || !fuseAvailable(opts.deps || {});
    return {
      cmd: game.path,
      args: useExtract ? ['--appimage-extract-and-run', ...args] : args,
      cwd,
      env,
      appimage: true,
      extractAndRun: useExtract,
    };
  }

  if (game.kind === 'linux' || game.kind === 'catalog') {
    return { cmd: game.path, args, cwd, env, appimage: false, extractAndRun: false };
  }

  if (game.kind === 'windows') {
    const platform = opts.platform || process.platform;
    if (platform !== 'win32') {
      throw new Error('Les exécutables Windows ne peuvent pas être lancés sur cette plateforme');
    }
    return { cmd: game.path, args, cwd, env, appimage: false, extractAndRun: false, windows: true };
  }

  throw new Error(`Type de jeu non pris en charge: ${game.kind}`);
}

/**
 * Lance un jeu détaché du processus Electron (le jeu survit à l'interface).
 * @returns {{pid: number, child: object}}
 */
function launch(game, opts = {}) {
  const resolved = resolveCommand(game, opts);
  if (resolved.appimage) makeExecutable(resolved.cmd, opts.deps || {});

  const spawnDep = opts.spawn || spawn;
  const child = spawnDep(resolved.cmd, resolved.args, {
    cwd: resolved.cwd,
    env: resolved.env,
    detached: true,
    stdio: 'ignore',
    // Un AppImage extrait a besoin d'un petit espace de noms propre.
    ...(resolved.extractAndRun ? {} : {}),
  });
  if (child && typeof child.unref === 'function') child.unref();
  return { pid: child.pid, child, resolved };
}

module.exports = {
  hasCommand,
  fuseAvailable,
  makeExecutable,
  resolveCommand,
  launch,
};
