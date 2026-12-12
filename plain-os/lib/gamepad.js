'use strict';

/**
 * gamepad.js — navigation à la manette (API Gamepad du navigateur).
 *
 * La logique de mapping est pure et testable sous Node ; le rendu utilise
 * `createPoller()` qui appelle requestAnimationFrame.
 *
 * Mapping « standard » :
 *   axe 0 : gauche/droite, axe 1 : haut/bas (seuil 0,5)
 *   bouton 0 : A/validation, 1 : B/retour, 8 : Select, 9 : Start,
 *   12/13/14/15 : croix directionnelle, 4/5 : gâchettes latérales.
 */

const AXIS_THRESHOLD = 0.5;

const ACTIONS = {
  confirm: { buttons: [0], label: 'A / Entrée' },
  back: { buttons: [1, 8], label: 'B / Retour' },
  start: { buttons: [9], label: 'Start' },
  left: { buttons: [14] },
  right: { buttons: [15] },
  up: { buttons: [12] },
  down: { buttons: [13] },
  pageLeft: { buttons: [4] },
  pageRight: { buttons: [5] },
};

/** Extrait un état simplifié d'un Gamepad (boutons + axes). */
function readPad(pad) {
  if (!pad) return null;
  const buttons = {};
  const raw = pad.buttons || [];
  if (Array.isArray(raw)) {
    raw.forEach((b, i) => {
      buttons[i] = !!(b && (b.pressed || (typeof b.value === 'number' && b.value > 0.5)));
    });
  } else if (typeof raw === 'object') {
    // Forme « map » utilisée par les tests et certaines API.
    for (const [i, b] of Object.entries(raw)) {
      buttons[i] = !!(b && (b.pressed || (typeof b.value === 'number' && b.value > 0.5) || b === true));
    }
  }
  const axes = (pad.axes || []).map((a) => (typeof a === 'number' ? a : 0));
  return { buttons, axes, id: pad.id, index: pad.index };
}

/** État directionnel brut d'un pad (haut/bas/gauche/droite) + boutons. */
function mapPad(pad) {
  const state = readPad(pad);
  if (!state) return null;
  const pressed = new Set();
  const [ax = 0, ay = 0] = state.axes;
  if (ax <= -AXIS_THRESHOLD) pressed.add('left');
  if (ax >= AXIS_THRESHOLD) pressed.add('right');
  if (ay <= -AXIS_THRESHOLD) pressed.add('up');
  if (ay >= AXIS_THRESHOLD) pressed.add('down');
  // Les directions viennent des axes ET de la croix (boutons 12-15).
  for (const [action, def] of Object.entries(ACTIONS)) {
    if ((def.buttons || []).some((b) => state.buttons[b])) pressed.add(action);
  }
  return { pressed, axes: state.axes, buttons: state.buttons };
}

/**
 * Différencie deux états et produit les actions à déclencher,
 * avec répétition automatique pour les directions maintenues.
 *
 * @param {Set<string>|null} prev actions pressées à l'image précédente
 * @param {Set<string>} next actions pressées à l'image courante
 * @param {number} now horodatage (ms)
 * @param {{repeatDelay?: number, repeatRate?: number, lastRepeat?: object}} opts
 * @returns {{actions: string[], lastRepeat: object}}
 */
function diffActions(prev, next, now = Date.now(), opts = {}) {
  const prevSet = prev instanceof Set ? prev : new Set(prev || []);
  const nextSet = next instanceof Set ? next : new Set(next || []);
  const repeatDelay = opts.repeatDelay ?? 400;
  const repeatRate = opts.repeatRate ?? 120;
  const lastRepeat = { ...(opts.lastRepeat || {}) };

  const actions = [];
  for (const action of nextSet) {
    if (!prevSet.has(action)) {
      actions.push(action);
      lastRepeat[action] = now;
    } else if (isDirectional(action)) {
      const last = lastRepeat[action] ?? now;
      if (now - last >= (lastRepeat[`${action}:delay`] ? repeatRate : repeatDelay)) {
        actions.push(action);
        lastRepeat[action] = now;
        lastRepeat[`${action}:delay`] = false;
      }
    }
  }
  // Réinitialise le délai initial dès qu'on repasse par le relâchement.
  for (const action of prevSet) {
    if (!nextSet.has(action)) delete lastRepeat[action];
    else if (isDirectional(action) && nextSet.has(action)) lastRepeat[`${action}:delay`] = true;
  }
  return { actions, lastRepeat };
}

function isDirectional(action) {
  return ['up', 'down', 'left', 'right'].includes(action);
}

/** Combine plusieurs manettes (la première active gagne). */
function firstPad(pads) {
  for (const pad of pads || []) {
    const state = mapPad(pad);
    if (state && state.pressed.size > 0) return state;
  }
  return null;
}

/**
 * Boucle de navigation pour le rendu.
 * @param {{onAction: (action: string) => void, getPads?: () => Array, raf?: Function, sleep?: Function}} io
 */
function createPoller(io) {
  const getPads = io.getPads || (() => (typeof navigator !== 'undefined' ? navigator.getGamepads() : []));
  const raf = io.raf || ((cb) => requestAnimationFrame(cb));
  let prev = new Set();
  let lastRepeat = {};
  let running = false;
  let handle = null;

  function frame(now = performance.now()) {
    if (!running) return;
    const state = firstPad(getPads());
    const next = state ? state.pressed : new Set();
    const { actions, lastRepeat: lr } = diffActions(prev, next, now, { lastRepeat });
    lastRepeat = lr;
    for (const action of actions) io.onAction(action);
    prev = next;
    handle = raf(frame);
  }

  return {
    start() {
      if (running) return;
      running = true;
      handle = raf(frame);
    },
    stop() {
      running = false;
      if (handle && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle);
      prev = new Set();
      lastRepeat = {};
    },
    get running() {
      return running;
    },
  };
}

const api = {
  AXIS_THRESHOLD,
  ACTIONS,
  isDirectional,
  readPad,
  mapPad,
  diffActions,
  firstPad,
  createPoller,
};

// Double export : CommonJS (tests Node) et navigateur (script dans le rendu).
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.PlainGamepad = api;
