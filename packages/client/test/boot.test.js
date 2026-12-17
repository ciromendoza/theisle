// @ts-check
/**
 * Arranque con DOM falso: boot() completa con la data/ real servida por un
 * fetch falso, un canvas con contexto 2d falso (sin WebGL2 → respaldo canvas2d)
 * y requestAnimationFrame capturado. Al correr un frame a mano, el HUD refleja
 * el estado del dino (etapa de species.json, growth 0%, barras llenas) y el
 * overlay no muestra errores. Sin #game, el arranque avisa por #overlay.
 */
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { boot } from '../src/boot.js';
import { createFakeSource } from '../../sim/test/config-fixtures.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Elemento DOM falso mínimo para HUD y overlays. */
function fakeElement(id) {
  /** @type {Set<string>} */
  const classes = new Set();
  return {
    id,
    style: /** @type {Record<string, string>} */ ({}),
    textContent: '',
    hidden: false,
    classList: {
      /** @param {string} name @param {boolean} [force] */
      toggle(name, force) {
        if (force === undefined ? !classes.has(name) : force) classes.add(name);
        else classes.delete(name);
      },
      /** @param {string} name */
      contains: (name) => classes.has(name),
    },
    addEventListener() {},
    removeEventListener() {},
  };
}

/** Canvas falso: sin WebGL2, contexto 2d con operaciones no-op. */
function fakeCanvas() {
  const ctx = {
    fillStyle: '',
    setTransform() {},
    fillRect() {},
    beginPath() {},
    arc() {},
    fill() {},
    drawImage() {},
  };
  return {
    width: 640,
    height: 360,
    clientWidth: 0,
    clientHeight: 0,
    /** @param {string} kind */
    getContext: (kind) => (kind === '2d' ? ctx : null),
    cloneNode: () => fakeCanvas(),
    replaceWith() {},
    addEventListener() {},
    removeEventListener() {},
  };
}

/**
 * Instala document/fetch/requestAnimationFrame/listeners falsos y devuelve
 * los frames capturados para correrlos a mano.
 * @param {Record<string, any>} elements
 */
function installGlobals(elements) {
  /** @type {any} */
  const g = globalThis;
  const saved = {
    document: g.document,
    fetch: g.fetch,
    requestAnimationFrame: g.requestAnimationFrame,
    addEventListener: g.addEventListener,
    removeEventListener: g.removeEventListener,
  };
  g.document = {
    /** @param {string} id */
    getElementById: (id) => elements[id] ?? null,
    createElement: () => fakeCanvas(),
  };
  /** @param {string} input */
  g.fetch = (input) => {
    const url = String(input);
    const rel = url.startsWith('data/') ? url : url.slice(url.indexOf('data/'));
    try {
      const text = readFileSync(path.join(root, rel), 'utf8');
      return Promise.resolve({ ok: true, status: 200, text: async () => text });
    } catch {
      return Promise.resolve({ ok: false, status: 404, text: async () => '' });
    }
  };
  /** @type {Array<(ts: number) => void>} */
  const frames = [];
  /** @param {(ts: number) => void} cb */
  g.requestAnimationFrame = (cb) => {
    frames.push(cb);
    return frames.length;
  };
  g.addEventListener = () => {};
  g.removeEventListener = () => {};
  return { frames, restore: () => Object.assign(g, saved) };
}

/** Ids del HUD y del documento que boot() necesita. */
function bootElements() {
  return {
    game: fakeCanvas(),
    overlay: fakeElement('overlay'),
    'audio-prompt': fakeElement('audio-prompt'),
    'hud-health': fakeElement('hud-health'),
    'hud-stamina': fakeElement('hud-stamina'),
    'hud-hunger': fakeElement('hud-hunger'),
    'hud-thirst': fakeElement('hud-thirst'),
    'hud-growth': fakeElement('hud-growth'),
    'hud-stage': fakeElement('hud-stage'),
    'hud-species': fakeElement('hud-species'),
    'hud-clock': fakeElement('hud-clock'),
    'hud-bite': fakeElement('hud-bite'),
    'hud-hint': fakeElement('hud-hint'),
    'hud-status': fakeElement('hud-status'),
  };
}

test('el juego arranca con DOM falso y un frame pinta el HUD', async () => {
  const els = bootElements();
  const env = installGlobals(els);
  try {
    await boot();
    assert.strictEqual(env.frames.length, 1, 'el loop queda esperando el primer frame');
    assert.ok(!els.overlay.textContent.startsWith('error:'), `overlay: ${els.overlay.textContent}`);
    env.frames[0](performance.now() + 16);
    const species = JSON.parse(readFileSync(path.join(root, 'data/species.json'), 'utf8'));
    assert.strictEqual(els['hud-stage'].textContent, species.species.carnivoro_a.stages[0].name);
    assert.strictEqual(els['hud-growth'].textContent, '0%');
    assert.strictEqual(els['hud-status'].textContent, '');
    assert.strictEqual(els['hud-health'].style.width, '100%');
    assert.ok(!els.overlay.textContent.startsWith('error:'), `overlay: ${els.overlay.textContent}`);
  } finally {
    env.restore();
  }
});

test('sin #game el arranque no lanza y avisa por #overlay', async () => {
  const els = { overlay: fakeElement('overlay') };
  const env = installGlobals(els);
  try {
    await boot();
    assert.match(els.overlay.textContent, /faltan #game o #overlay/);
    assert.strictEqual(env.frames.length, 0, 'sin canvas no hay loop');
  } finally {
    env.restore();
  }
});

test('una config inicial inválida no arranca el juego, con archivo y ruta', async () => {
  const els = bootElements();
  const env = installGlobals(els);
  /** @type {any} */
  const g = globalThis;
  const realFetch = g.fetch;
  g.fetch = (input) => {
    const url = String(input);
    if (url.endsWith('data/species.json')) {
      const bad = JSON.parse(readFileSync(path.join(root, 'data/species.json'), 'utf8'));
      bad.species.carnivoro_a.stats.health = { min: 5, max: 3 };
      return Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify(bad) });
    }
    return realFetch(input);
  };
  try {
    await boot();
    assert.match(els.overlay.textContent, /species\.json -> carnivoro_a\.stats\.health/);
    assert.strictEqual(env.frames.length, 0, 'config inválida: no hay loop');
  } finally {
    env.restore();
  }
});

test('la pista de interacción se calcula en el spawn y el mundo se dibuja en círculos', async () => {
  const els = bootElements();
  const env = installGlobals(els);
  try {
    const session = await boot();
    assert.ok(session);
    /** @type {any[]} */
    const circleBatches = [];
    const renderer = /** @type {any} */ (session.bundle.renderer);
    const orig = renderer.drawCircles.bind(renderer);
    renderer.drawCircles = (/** @type {any[]} */ items) => {
      circleBatches.push(items);
      return orig(items);
    };
    env.frames[0](performance.now() + 16);
    assert.strictEqual(els['hud-hint'].textContent, 'E: beber', 'el spawn cae dentro del radio de water_a');
    assert.strictEqual(circleBatches.length, 1, 'un batch de círculos por frame');
    assert.strictEqual(circleBatches[0].length, 9, 'agua (2) + nodos de comida (5) + beacon + marca de orientación (M5b1)');
    const i = session.game.player * 2;
    session.game.world.components.pos[i] = 100;
    session.game.world.components.pos[i + 1] = 100;
    env.frames[1](performance.now() + 32);
    assert.strictEqual(els['hud-hint'].textContent, '', 'sin objetivo en rango no hay pista');
    session.game.world.components.pos[i] = -5;
    session.game.world.components.pos[i + 1] = 4;
    env.frames[2](performance.now() + 48);
    assert.strictEqual(els['hud-hint'].textContent, 'E: comer', 'carcass_1 para un carnívoro');
  } finally {
    env.restore();
  }
});

test('la pista del HUD no se muestra con el dino muerto', async () => {
  const els = bootElements();
  const env = installGlobals(els);
  try {
    const session = await boot();
    assert.ok(session);
    session.game.world.components.isDead[session.game.player] = 1;
    env.frames[0](performance.now() + 16);
    assert.strictEqual(els['hud-hint'].textContent, '', 'sin pista con el dino muerto');
    assert.strictEqual(els['hud-status'].textContent, 'MUERTO');
    session.game.world.components.isDead[session.game.player] = 0;
    env.frames[1](performance.now() + 32);
    assert.strictEqual(els['hud-hint'].textContent, 'E: beber', 'vivo, la pista vuelve');
  } finally {
    env.restore();
  }
});

test('la posición de aparición sale de world.json -> spawn.posM', async () => {
  const els = bootElements();
  const env = installGlobals(els);
  /** @type {any} */
  const g = globalThis;
  const realFetch = g.fetch;
  g.fetch = (input) => {
    const url = String(input);
    if (url.endsWith('data/world.json')) {
      const body = JSON.parse(readFileSync(path.join(root, 'data/world.json'), 'utf8'));
      body.spawn = { posM: [3, -2] };
      return Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify(body) });
    }
    return realFetch(input);
  };
  try {
    const session = await boot();
    assert.ok(session);
    env.frames[0](performance.now() + 16);
    const { pos, posPrev } = session.game.world.components;
    const i = session.game.player * 2;
    assert.strictEqual(pos[i], 3, 'x de aparición desde los datos');
    assert.strictEqual(pos[i + 1], -2, 'y de aparición desde los datos');
    assert.strictEqual(posPrev[i], 3, 'posPrev también parte del spawn');
    assert.strictEqual(posPrev[i + 1], -2);
  } finally {
    env.restore();
  }
});

test('el overlay muestra las celdas de terreno dibujadas por frame', async () => {
  const els = bootElements();
  const env = installGlobals(els);
  try {
    const session = await boot();
    assert.ok(session);
    env.frames[0](performance.now() + 16);
    const match = /celdas (\d+)/.exec(els.overlay.textContent);
    assert.ok(match, `overlay sin celdas: ${els.overlay.textContent}`);
    assert.ok(Number(match[1]) > 0, 'se dibujaron celdas del mapa');
  } finally {
    env.restore();
  }
});

test('el HUD muestra la hora y la fase del día con data real', async () => {
  const els = bootElements();
  const env = installGlobals(els);
  try {
    const session = await boot();
    assert.ok(session);
    env.frames[0](performance.now() + 16);
    assert.strictEqual(els['hud-clock'].textContent, '06:00 · amanecer');
  } finally {
    env.restore();
  }
});

test('el HUD muestra la especie del jugador y SENTADO al sentarse', async () => {
  const els = bootElements();
  const env = installGlobals(els);
  try {
    const session = await boot();
    assert.ok(session);
    const game = session.game;
    env.frames[0](performance.now() + 16);
    assert.strictEqual(els['hud-species'].textContent, 'carnivoro_a');
    assert.strictEqual(els['hud-status'].textContent, '');
    game.world.components.isSitting[game.player] = 1;
    env.frames[0](performance.now() + 32);
    assert.strictEqual(els['hud-status'].textContent, 'SENTADO');
  } finally {
    env.restore();
  }
});

test('cambiar species en entity.json con el dino sentado lo reinicia de pie, con la nueva especie', async () => {
  const els = bootElements();
  const env = installGlobals(els);
  const g = /** @type {any} */ (globalThis);
  const savedEventSource = g.EventSource;
  const savedLocation = g.location;
  const fakeSource = createFakeSource();
  g.EventSource = /** @type {any} */ (function () { return fakeSource; });
  g.location = { hostname: 'localhost' };
  const baseFetch = g.fetch;
  let mutateEntity = false;
  g.fetch = (/** @type {any} */ input) => {
    const url = String(input);
    if (mutateEntity && url.includes('entity.json') && !url.includes('schema')) {
      return Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify({ version: 1, species: 'herbivoro_a', startGrowth: 0 }) });
    }
    return baseFetch(input);
  };
  try {
    const session = await boot();
    assert.ok(session);
    const game = session.game;
    const c = game.world.components;
    const p = game.player;
    assert.strictEqual(c.speciesName[p], 'carnivoro_a', 'arranca con la especie de data/entity.json');
    c.isSitting[p] = 1;
    c.intentSitToggle[p] = 1;
    mutateEntity = true;
    fakeSource.emit('config-changed', 'entity.json');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(c.isSitting[p], 0, 'de pie al reaparecer');
    assert.strictEqual(c.intentSitToggle[p], 0, 'sin marca pendiente');
    assert.strictEqual(c.speciesName[p], 'herbivoro_a', 'con la nueva especie');
  } finally {
    g.EventSource = savedEventSource;
    g.location = savedLocation;
    env.restore();
  }
});
