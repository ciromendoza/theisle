// @ts-check
/**
 * GameView: la ÚNICA puerta de estado para escena, HUD, audio y overlay. Dos
 * implementaciones: local (host en proceso, un jugador, igual que siempre) y
 * remota (mundo espejo por applySnapshot). En remoto el dino local se PREDICE
 * (prediction.js: una entrada por tick, reconciliación por acuse, suavizado
 * del error) y los otros jugadores se dibujan del último snapshot SIN
 * interpolación. El resto del jugador local (salud, stamina, hambre, sed,
 * sentado, interacción, comida) NO se predice: se muestra tal como llega.
 */

import { createWorld } from '../../core/src/index.js';
import {
  componentsOf,
  sampleLight,
  createTerrainState,
  applySnapshot,
  sanitizeIntent,
  configHash,
} from '../../sim/src/index.js';
import { createPredictor } from './prediction.js';
import { createSmoothing } from './smoothing.js';

/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('../../sim/src/game-host.js').GameHost} GameHost */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */

/**
 * @typedef {Object} NetStats
 * @property {'local' | 'remote'} mode
 * @property {string | null} connection Estado de la conexión remota.
 * @property {number | null} rttMs RTT del ping/pong.
 * @property {number | null} kbps KB/s recibidos (ventana de 1 s).
 * @property {number | null} snapshotBytes Bytes del último snapshot.
 * @property {number} players Cantidad de jugadores.
 * @property {boolean} hashMismatch configHash del welcome ≠ el propio.
 * @property {number | null} predictionErrorM Error de la última reconciliación (m).
 * @property {number} correctionsPerSec Correcciones de predicción por segundo.
 * @property {number} pendingInputs Entradas sin confirmar (cola del cliente).
 * @property {number} pendingDropped Descartadas por superar maxPendingInputs.
 * @property {number | null} serverQueueDepth Profundidad de la cola del servidor.
 */

/**
 * @typedef {Object} GameView
 * @property {'local' | 'remote'} mode
 * @property {(intent: { x?: number, y?: number, run?: boolean, interact?: boolean, sitToggle?: boolean }) => void} pushInput
 * @property {(dtSec: number) => { alpha: number }} advanceFrame
 * @property {() => World} getWorld
 * @property {() => number | null} getLocalEntity
 * @property {(alpha: number) => { xM: number, yM: number }} getLocalPos
 * @property {() => Map<string, { id: string, remaining: number, respawnIn: number }> | import('../../sim/src/food-nodes.js').FoodNodes} getFoodNodes
 * @property {() => number} getTimeOfDay
 * @property {() => { color: string, alpha: number, phaseName: string } | null} getDaylight
 * @property {() => number} getPlayerGrowth
 * @property {() => import('../../sim/src/terrain-grid.js').TerrainGrid | null} getGrid
 * @property {() => NetStats} getNetStats
 * @property {() => void} spawn Reaparece al jugador (local); no-op en remoto.
 */

/** Entidad del jugador por su id externo (playerKey). */
function findEntity(world, key) {
  const keys = componentsOf(world).playerKey;
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i] === key && world.alive[i] === 1) return i;
  }
  return null;
}

/** Posición interpolada entre posPrev y pos (en remoto posPrev = pos). */
function localPosOf(world, entity, alpha) {
  if (entity === null) return { xM: 0, yM: 0 };
  const { pos, posPrev } = world.components;
  const i = entity * 2;
  return {
    xM: posPrev[i] + (pos[i] - posPrev[i]) * alpha,
    yM: posPrev[i + 1] + (pos[i + 1] - posPrev[i + 1]) * alpha,
  };
}

/** Luz de día/noche muestreada (color, alpha, nombre de fase). */
function daylightOf(cfgs, timeOfDay) {
  return cfgs.daynight ? sampleLight(timeOfDay, cfgs.daynight.keyframes) : null;
}

/** Vista local: el host en proceso con un solo jugador. */
/**
 * @param {{ getGameConfigs: () => GameConfigs, gameHost: GameHost, localId?: string }} options
 * @returns {GameView}
 */
export function createLocalGameView({ getGameConfigs, gameHost, localId = 'local' }) {
  gameHost.addPlayer(localId);
  const findMe = () => findEntity(gameHost.getWorld(), localId);
  return {
    mode: 'local',
    pushInput(intent) {
      gameHost.setInput(localId, intent);
    },
    advanceFrame(dtSec) {
      return gameHost.advance(dtSec);
    },
    getWorld: () => gameHost.getWorld(),
    getLocalEntity: findMe,
    getLocalPos: (alpha) => localPosOf(gameHost.getWorld(), findMe(), alpha),
    getFoodNodes: () => gameHost.foodNodes,
    getTimeOfDay: () => gameHost.dayClock.timeOfDay,
    getDaylight: () => daylightOf(getGameConfigs(), gameHost.dayClock.timeOfDay),
    getPlayerGrowth: () => {
      const me = findMe();
      return me === null ? 0 : componentsOf(gameHost.getWorld()).growth[me];
    },
    getGrid: () => gameHost.getGrid(),
    getNetStats: () => ({
      mode: 'local', connection: null, rttMs: null, kbps: null, snapshotBytes: null,
      players: 1, hashMismatch: false,
      predictionErrorM: null, correctionsPerSec: 0, pendingInputs: 0,
      pendingDropped: 0, serverQueueDepth: null,
    }),
    spawn() {
      gameHost.removePlayer(localId);
      gameHost.addPlayer(localId);
    },
  };
}

/**
 * Correcciones en la ventana de 1 s (artefacto de overlay).
 * @param {number[]} times Instantes (s) de cada corrección.
 * @param {number} nowSec
 * @returns {number}
 */
function correctionsInWindow(times, nowSec) {
  while (times.length > 0 && times[0] <= nowSec - 1) times.shift();
  return times.length;
}

/**
 * Vista remota: mundo espejo + predicción del dino local. `net` es el
 * transporte (net-client.js o un doble de test). El bucle genera UNA entrada
 * por tick local (seq creciente), la envía y la aplica al instante; al llegar
 * un snapshot, se reconcilia con el acuse (lastSeqs) y el error se suaviza
 * (o salta si supera reconcileSnapDistanceM).
 * @param {{
 *   getGameConfigs: () => GameConfigs,
 *   net: {
 *     sendInput: (intent: Record<string, any>, seq: number) => void,
 *     getStats: () => { connection: string | null, rttMs: number | null, kbps: number | null, snapshotBytes: number | null },
 *     onWelcome: (cb: (m: Record<string, any>) => void) => void,
 *     onSnapshot: (cb: (m: Record<string, any>) => void) => void,
 *     close: () => void,
 *   },
 * }} options
 * @returns {GameView}
 */
export function createRemoteGameView({ getGameConfigs, net }) {
  const world = createWorld({ capacity: getGameConfigs().net.maxPlayers });
  const gridOf = createTerrainState(getGameConfigs);
  const predictor = createPredictor({ getGameConfigs, getGrid: () => gridOf() });
  const netCfg = getGameConfigs().net;
  const smoothing = createSmoothing({
    smoothSec: netCfg.reconcileSmoothSec,
    snapDistanceM: netCfg.reconcileSnapDistanceM,
  });
  /** @type {Map<string, { id: string, remaining: number, respawnIn: number }>} */
  const nodes = new Map();
  const corrections = /** @type {number[]} */ ([]);
  let display = { x: 0, y: 0 };
  let timeOfDay = 0;
  /** @type {string | null} */
  let playerId = null;
  let started = false;
  let hasTruth = false;
  let hashMismatch = false;
  let playerCount = 0;
  let accSec = 0;
  let nowSec = 0;
  let lastErrorM = /** @type {number | null} */ (null);
  let serverQueueDepth = /** @type {number | null} */ (null);
  let latest = sanitizeIntent({});
  let sitQueued = false;

  /** Escribe la posición mostrada (predicha + offset) en el mundo espejo. */
  const writeDisplayPos = () => {
    const me = playerId === null ? null : findEntity(world, playerId);
    if (me === null) return;
    const off = smoothing.getOffset();
    const p = predictor.getPosition();
    display = { x: p.x + off.x, y: p.y + off.y };
    const i = me * 2;
    world.components.pos[i] = display.x;
    world.components.pos[i + 1] = display.y;
    world.components.posPrev[i] = display.x;
    world.components.posPrev[i + 1] = display.y;
  };

  /** La entrada de este tick: los eventos (sitToggle) viajan UNA vez. */
  const takeIntent = () => {
    const intent = {
      x: latest.x, y: latest.y,
      run: latest.run, interact: latest.interact,
      sitToggle: false,
    };
    if (sitQueued) {
      intent.sitToggle = true;
      sitQueued = false;
    }
    return intent;
  };

  net.onWelcome((m) => {
    playerId = m.playerId;
    hashMismatch = m.configHash !== configHash(getGameConfigs());
    started = true;
  });
  net.onSnapshot((m) => {
    applySnapshot(world, m.snapshot);
    world.components.posPrev.set(world.components.pos);
    timeOfDay = m.snapshot.timeOfDay;
    playerCount = Array.isArray(m.snapshot.players) ? m.snapshot.players.length : 0;
    nodes.clear();
    for (const n of m.snapshot.foodNodes ?? []) nodes.set(n.id, n);
    const meSnap = playerId === null
      ? null
      : (m.snapshot.players ?? []).find((p) => p.id === playerId) ?? null;
    if (meSnap) {
      const errorM = predictor.reconcile(meSnap, (m.lastSeqs ?? {})[playerId] ?? 0);
      lastErrorM = errorM;
      hasTruth = true;
      if (errorM > 0) corrections.push(nowSec);
      const p = predictor.getPosition();
      const mode = smoothing.setError(display.x - p.x, display.y - p.y);
      if (mode === 'snap') display = { x: p.x, y: p.y };
      serverQueueDepth = (m.queueDepths ?? {})[playerId] ?? null;
      writeDisplayPos();
    }
  });

  return {
    mode: 'remote',
    pushInput(intent) {
      latest = sanitizeIntent(intent);
      if (intent && intent.sitToggle === true) sitQueued = true;
    },
    advanceFrame(dtSec) {
      const dt = Math.max(0, dtSec);
      nowSec += dt;
      accSec += dt;
      const stepSec = 1 / getGameConfigs().sim.tickHz;
      const maxSteps = getGameConfigs().sim.maxStepsPerFrame;
      let steps = 0;
      while (accSec >= stepSec && steps < maxSteps) {
        accSec -= stepSec;
        steps += 1;
        if (!started) continue;
        const intent = takeIntent();
        const entry = predictor.pushInput(intent);
        net.sendInput(intent, entry.seq);
      }
      if (accSec >= stepSec) accSec %= stepSec;
      smoothing.step(dt);
      if (hasTruth) writeDisplayPos();
      return { alpha: 1 };
    },
    getWorld: () => world,
    getLocalEntity: () => (playerId === null ? null : findEntity(world, playerId)),
    getLocalPos: (alpha) => localPosOf(world, playerId === null ? null : findEntity(world, playerId), alpha),
    getFoodNodes: () => nodes,
    getTimeOfDay: () => timeOfDay,
    getDaylight: () => daylightOf(getGameConfigs(), timeOfDay),
    getPlayerGrowth: () => {
      const me = playerId === null ? null : findEntity(world, playerId);
      return me === null ? 0 : componentsOf(world).growth[me];
    },
    getGrid: () => gridOf(),
    getNetStats: () => {
      const s = net.getStats();
      return {
        mode: 'remote', players: playerCount, hashMismatch,
        connection: s.connection, rttMs: s.rttMs, kbps: s.kbps, snapshotBytes: s.snapshotBytes,
        predictionErrorM: lastErrorM,
        correctionsPerSec: correctionsInWindow(corrections, nowSec),
        pendingInputs: predictor.pendingCount(),
        pendingDropped: predictor.droppedCount(),
        serverQueueDepth,
      };
    },
    spawn() {
      // el respawn lo decide el servidor: en remoto no hay respawn local
    },
  };
}
