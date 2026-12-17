// @ts-check
/**
 * GameView: la vista remota alimentada con un snapshot de un mundo REAL
 * reproduce el estado de la vista local (componentes, HUD y escena idénticos,
 * con DOM falso), dibuja todos los dinos, envía el input a tickHz con seq
 * creciente, avisa sin bloquear si el configHash difiere y expone las
 * estadísticas de red (modo, jugadores, RTT, KB/s, bytes por snapshot).
 */
import test from 'node:test';
import assert from 'node:assert';
import { createLocalGameView, createRemoteGameView } from '../src/game-view.js';
import { createGameHost, configHash, componentsOf } from '../../sim/src/index.js';
import { hudStateOf } from '../src/frame-loop.js';
import { createScene } from '../src/scene.js';
import { createHud, drawHud } from '../src/hud.js';
import { validGameConfigs } from '../../sim/test/config-fixtures.js';

/** @typedef {import('../src/game-view.js').GameView} GameView */

/** Transporte falso: registra lo enviado y permite emitir del servidor. */
function fakeNet() {
  /** @type {Array<{ intent: Record<string, any>, seq: number }>} */
  const sent = [];
  /** @type {Array<(m: any) => void>} */
  const welcomeHandlers = [];
  /** @type {Array<(m: any) => void>} */
  const snapshotHandlers = [];
  return {
    sent,
    /** @param {Record<string, any>} intent @param {number} seq */
    sendInput(intent, seq) {
      sent.push({ intent, seq });
    },
    getStats: () => ({ connection: 'abierto', rttMs: 12, kbps: 3.5, snapshotBytes: 400 }),
    /** @param {(m: any) => void} cb */
    onWelcome(cb) {
      welcomeHandlers.push(cb);
    },
    /** @param {(m: any) => void} cb */
    onSnapshot(cb) {
      snapshotHandlers.push(cb);
    },
    close() {},
    /** @param {Record<string, any>} m */
    emitWelcome(m) {
      for (const cb of welcomeHandlers) cb(m);
    },
    /** @param {Record<string, any>} m */
    emitSnapshot(m) {
      for (const cb of snapshotHandlers) cb(m);
    },
  };
}

/** Documento falso para el HUD (estilo + classList + textContent). */
function fakeDoc() {
  /** @type {Record<string, any>} */
  const els = {};
  return {
    els,
    /** @param {string} id */
    getElementById(id) {
      if (!els[id]) {
        const classes = new Set();
        els[id] = {
          textContent: '',
          style: /** @type {Record<string, string>} */ ({}),
          classList: {
            /** @param {string} name @param {boolean} [force] */
            toggle(name, force) {
              if (force === undefined ? !classes.has(name) : force) classes.add(name);
              else classes.delete(name);
            },
            /** @param {string} name */
            contains: (name) => classes.has(name),
          },
        };
      }
      return els[id];
    },
  };
}

/** Renderer stub que captura los lotes de drawRects. */
function stubRenderer() {
  /** @type {Array<any[]>} */
  const calls = [];
  return {
    calls,
    renderer: {
      begin: () => {},
      drawRects: (/** @type {any[]} */ batch) => calls.push(batch),
      drawCircles: () => {},
      drawSprites: () => {},
      end: () => {},
      getViewport: () => ({ widthPx: 640, heightPx: 360 }),
      getStats: () => ({ renderer: 'stub', sprites: 0, drawCalls: 0 }),
    },
  };
}

/**
 * Escena sobre una vista con configs de datos.
 * @param {GameView} view
 * @param {() => any} getGameConfigs
 */
function sceneOver(view, getGameConfigs) {
  return createScene({
    view,
    getGameConfigs,
    getRenderConfig: () => /** @type {any} */ ({
      pixelsPerMeter: 32,
      backgroundColor: '#000000',
      depletedNodeAlpha: 0.3,
      beaconRadiusM: 0.5,
      beaconColor: '#ffffff',
      sittingScale: 0.7,
      facingMarker: { color: '#0b0b0b', radiusFraction: 0.08, offsetFraction: 0.5 },
      hitFlashSec: 0.25,
      hitFlashColor: '#e5484d',
      testSprite: { sprite: 'x', posM: [0, 0] },
    }),
    getAudioConfig: () => /** @type {any} */ ({ events: { beacon: { posM: [0, 0] } } }),
    getAtlas: () => /** @type {any} */ ({ sprites: {} }),
  });
}

/** Textos de bitingHud (data/render.json) para drawHud. */
const BITING_HUD = { readyText: 'mordida lista', cooldownPrefix: 'mordida' };

/** Estados visibles del DOM falso (texto + ancho de barras + hot). */
function domStateOf(doc) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const [id, el] of Object.entries(doc.els)) {
    out[id] = { text: el.textContent, width: el.style.width, hot: el.classList.contains('hot') };
  }
  return out;
}

/**
 * Mundo con dos jugadores y un guion determinista: la vista LOCAL real (con su
 * jugador 'local') camina, y 'jugador-2' se sienta al final. Devuelve el host,
 * la vista y el snapshot real para alimentar a la vista remota.
 * @param {any} cfgs
 */
function scriptedLocal(cfgs) {
  const getGameConfigs = () => cfgs;
  const gameHost = createGameHost({ getGameConfigs });
  const local = createLocalGameView({ getGameConfigs, gameHost });
  gameHost.addPlayer('jugador-2', { species: 'herb' });
  for (let i = 0; i < 20; i += 1) {
    local.pushInput({ x: 1, y: 0, run: true });
    // el último tick, jugador-2 se detiene y se sienta (con intención de
    // movimiento el sistema de sit lo levanta en el mismo tick)
    gameHost.setInput('jugador-2', i === 19 ? { x: 0, y: 0, sitToggle: true } : { x: -1, y: 0 });
    local.advanceFrame(0.05);
  }
  return { gameHost, local, snap: gameHost.snapshot() };
}

test('la vista remota con un snapshot de mundo real es igual a la local (estado, HUD y escena)', () => {
  const cfgs = validGameConfigs();
  const getGameConfigs = () => cfgs;
  const { gameHost, local, snap } = scriptedLocal(cfgs);
  const net = fakeNet();
  const remote = createRemoteGameView({ getGameConfigs, net });
  net.emitWelcome({ playerId: 'local', configHash: configHash(cfgs), tickHz: 20, snapshotHz: 10 });
  net.emitSnapshot({ snapshot: snap, lastSeqs: { local: 20, 'jugador-2': 20 } });

  // Estado espejo == estado real (componentes replicados de ambos jugadores)
  const real = componentsOf(gameHost.getWorld());
  const mirror = componentsOf(remote.getWorld());
  for (const key of ['growth', 'health', 'stamina', 'hunger', 'thirst', 'isDead', 'isSitting', 'canRun']) {
    for (let e = 0; e < 2; e += 1) {
      assert.strictEqual(mirror[key][e], real[key][e], `componente ${key} de la entidad ${e}`);
    }
  }
  assert.deepStrictEqual([...mirror.pos.slice(0, 4)], [...real.pos.slice(0, 4)]);
  assert.deepStrictEqual([...mirror.posPrev.slice(0, 4)], [...mirror.pos.slice(0, 4)], 'posPrev = pos tras el snapshot');
  assert.strictEqual(mirror.speciesName[0], 'carn', 'especie del jugador local (default de entity.json)');
  assert.strictEqual(mirror.speciesName[1], 'herb');
  const me = remote.getLocalEntity();
  assert.strictEqual(typeof me, 'number', 'la entidad local resuelve por playerId');
  assert.strictEqual(mirror.playerKey[/** @type {number} */ (me)], 'local');
  assert.strictEqual(remote.getTimeOfDay(), snap.timeOfDay);
  assert.strictEqual(remote.getFoodNodes().size, snap.foodNodes.length);
  assert.strictEqual(remote.getNetStats().players, 2);

  // HUD idéntico con DOM falso (drawHud sobre hudStateOf de cada vista)
  const domLocal = fakeDoc();
  const domRemote = fakeDoc();
  drawHud(createHud(/** @type {any} */ (domLocal)), hudStateOf(local, getGameConfigs), 0.3, 'E: comer', BITING_HUD);
  drawHud(createHud(/** @type {any} */ (domRemote)), hudStateOf(remote, getGameConfigs), 0.3, 'E: comer', BITING_HUD);
  assert.deepStrictEqual(domStateOf(domRemote), domStateOf(domLocal), 'HUD remoto == HUD local');
  assert.strictEqual(domRemote.els['hud-species'].textContent, 'carn');

  // Escena idéntica: los dos dinos con color y tamaño de su especie
  const sceneLocal = sceneOver(local, getGameConfigs);
  const sceneRemote = sceneOver(remote, getGameConfigs);
  const outLocal = stubRenderer();
  const outRemote = stubRenderer();
  sceneLocal.render(outLocal.renderer, 1);
  sceneRemote.render(outRemote.renderer, 1);
  assert.deepStrictEqual(outRemote.calls, outLocal.calls, 'escena remota == escena local');
  const dinos = outRemote.calls[0].filter((/** @type {any} */ r) => r.color === '#5fa865' || r.color === '#d9644a');
  assert.strictEqual(dinos.length, 2, 'la escena dibuja todos los dinos');
  const sitting = dinos.find((/** @type {any} */ r) => r.color === '#5fa865');
  assert.ok(sitting.hM < sitting.wM, 'el dino sentado usa escala vertical');
});

test('el input remoto se envía a tickHz con seq creciente', () => {
  const cfgs = validGameConfigs();
  const net = fakeNet();
  const remote = createRemoteGameView({ getGameConfigs: () => cfgs, net });
  net.emitWelcome({ playerId: 'jugador-1', configHash: configHash(cfgs), tickHz: 20, snapshotHz: 10 });
  remote.pushInput({ x: 1, y: 0, run: true });
  remote.advanceFrame(0.04);
  assert.strictEqual(net.sent.length, 0, 'por debajo de 1/tickHz no envía');
  remote.advanceFrame(0.02);
  assert.strictEqual(net.sent.length, 1, 'al llegar a 1/tickHz envía');
  assert.strictEqual(net.sent[0].seq, 1);
  assert.strictEqual(net.sent[0].intent.x, 1);
  for (let i = 0; i < 4; i += 1) remote.advanceFrame(0.05);
  assert.deepStrictEqual(net.sent.map((m) => m.seq), [1, 2, 3, 4, 5], 'seq creciente, uno por tick');
  remote.pushInput({ x: 0, y: 1, sitToggle: true });
  remote.advanceFrame(0.05);
  assert.strictEqual(net.sent[5].intent.y, 1);
  assert.strictEqual(net.sent[5].intent.sitToggle, true, 'la última intención acumulada viaja completa');
});

test('sin welcome no se envían inputs y la entidad local es null', () => {
  const cfgs = validGameConfigs();
  const net = fakeNet();
  const remote = createRemoteGameView({ getGameConfigs: () => cfgs, net });
  remote.pushInput({ x: 1 });
  remote.advanceFrame(1);
  assert.strictEqual(net.sent.length, 0);
  assert.strictEqual(remote.getLocalEntity(), null);
  assert.strictEqual(remote.getPlayerGrowth(), 0);
  assert.deepStrictEqual(remote.getLocalPos(1), { xM: 0, yM: 0 });
});

test('un configHash distinto se avisa en las estadísticas sin bloquear', () => {
  const cfgs = validGameConfigs();
  const net = fakeNet();
  const remote = createRemoteGameView({ getGameConfigs: () => cfgs, net });
  net.emitWelcome({ playerId: 'jugador-1', configHash: 'deadbeef', tickHz: 20, snapshotHz: 10 });
  assert.strictEqual(remote.getNetStats().hashMismatch, true);
  const net2 = fakeNet();
  const remote2 = createRemoteGameView({ getGameConfigs: () => cfgs, net: net2 });
  net2.emitWelcome({ playerId: 'jugador-1', configHash: configHash(cfgs), tickHz: 20, snapshotHz: 10 });
  assert.strictEqual(remote2.getNetStats().hashMismatch, false);
  assert.strictEqual(remote2.getNetStats().mode, 'remote');
  assert.strictEqual(remote2.getNetStats().rttMs, 12);
  assert.strictEqual(remote2.getNetStats().kbps, 3.5);
  assert.strictEqual(remote2.getNetStats().snapshotBytes, 400);
});
