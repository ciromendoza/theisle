// @ts-check
/**
 * Vista remota (GameView sobre un servidor): mundo espejo + predicción del
 * dino local + INTERPOLACIÓN de los otros jugadores. El bucle genera UNA
 * entrada por tick local (seq creciente), la envía y la aplica al instante;
 * al llegar un snapshot se reconcilia con el acuse (lastSeqs) y el error se
 * suaviza (o salta si supera reconcileSnapDistanceM). Los remotos se
 * interpolan a frecuencia de frame con un retraso deliberado
 * (interpolationDelaySec) desde el buffer de snapshots (remote-interpolation);
 * el jugador local NO se interpola. Los nodos de comida y el timeOfDay salen
 * del último snapshot, sin interpolar. Los helpers findEntity/localPosOf/
 * daylightOf son compartidos con la vista local (game-view.js).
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
import { createRemoteInterpolation } from './remote-interpolation.js';

/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./game-view.js').GameView} GameView */
/** @typedef {import('./game-view.js').NetStats} NetStats */

/** Entidad del jugador por su id externo (playerKey). */
export function findEntity(world, key) {
  const keys = componentsOf(world).playerKey;
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i] === key && world.alive[i] === 1) return i;
  }
  return null;
}

/** Posición interpolada entre posPrev y pos (en remoto posPrev = pos). */
export function localPosOf(world, entity, alpha) {
  if (entity === null) return { xM: 0, yM: 0 };
  const { pos, posPrev } = world.components;
  const i = entity * 2;
  return {
    xM: posPrev[i] + (pos[i] - posPrev[i]) * alpha,
    yM: posPrev[i + 1] + (pos[i + 1] - posPrev[i + 1]) * alpha,
  };
}

/** Luz de día/noche muestreada (color, alpha, nombre de fase). */
export function daylightOf(cfgs, timeOfDay) {
  return cfgs.daynight ? sampleLight(timeOfDay, cfgs.daynight.keyframes) : null;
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
 * Vista remota: mundo espejo + predicción del dino local + interpolación de
 * los remotos. `net` es el transporte (net-client.js o un doble de test).
 * @param {{
 *   getGameConfigs: () => GameConfigs,
 *   net: {
 *     sendInput: (intent: Record<string, any>, seq: number) => void,
 *     getStats: () => { connection: string | null, rttMs: number | null, kbps: number | null, snapshotBytes: number | null },
 *     onWelcome: (cb: (m: Record<string, any>, arrivalTimeSec?: number) => void) => void,
 *     onSnapshot: (cb: (m: Record<string, any>, arrivalTimeSec?: number) => void) => void,
 *     drainMessages?: () => number,
 *     close: () => void,
 *   },
 *   now?: () => number,
 * }} options
 * @returns {GameView}
 */
export function createRemoteGameView({ getGameConfigs, net, now = () => performance.now() / 1000 }) {
  const world = createWorld({ capacity: getGameConfigs().net.maxPlayers });
  const gridOf = createTerrainState(getGameConfigs);
  const predictor = createPredictor({ getGameConfigs, getGrid: () => gridOf() });
  const netCfg = getGameConfigs().net;
  const smoothing = createSmoothing({
    smoothSec: netCfg.reconcileSmoothSec,
    snapDistanceM: netCfg.reconcileSnapDistanceM,
  });
  const interp = createRemoteInterpolation({ getGameConfigs, now });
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
  let tickHz = getGameConfigs().sim.tickHz;
  let lastErrorM = /** @type {number | null} */ (null);
  let serverQueueDepth = /** @type {number | null} */ (null);
  let latest = sanitizeIntent({});
  let sitQueued = false;
  let biteQueued = false;
  /** Última dirección NO nula del input local (M2). */
  let facing = { x: 0, y: 0 };
  /** Tick del último snapshot recibido (M4: destello del dino local). */
  let lastSnapshotTick = 0;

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

  /** La entrada de este tick: los eventos (sitToggle, bite) viajan UNA vez. */
  const takeIntent = () => {
    const intent = {
      x: latest.x, y: latest.y,
      run: latest.run, interact: latest.interact,
      sitToggle: false,
      bite: false,
    };
    if (sitQueued) {
      intent.sitToggle = true;
      sitQueued = false;
    }
    if (biteQueued) {
      intent.bite = true;
      biteQueued = false;
    }
    return intent;
  };

  net.onWelcome((m) => {
    playerId = m.playerId;
    hashMismatch = m.configHash !== configHash(getGameConfigs());
    tickHz = typeof m.tickHz === 'number' && m.tickHz > 0 ? m.tickHz : tickHz;
    // Reinicio EXPLÍCITO (nuevo welcome): estimador, buffer y remotos.
    interp.reset(world, playerId);
    started = true;
  });
  net.onSnapshot((m, arrivalTimeSec) => {
    interp.observe(m.snapshot, arrivalTimeSec ?? now(), tickHz);
    applySnapshot(world, m.snapshot);
    lastSnapshotTick = m.snapshot.tick;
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
      if (intent && intent.bite === true) biteQueued = true;
      if (intent && (intent.x || intent.y)) {
        const len = Math.hypot(intent.x ?? 0, intent.y ?? 0);
        facing = { x: (intent.x ?? 0) / len, y: (intent.y ?? 0) / len };
      }
    },
    advanceFrame(dtSec) {
      net.drainMessages?.();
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
      interp.step(world, playerId);
      return { alpha: 1 };
    },
    getWorld: () => world,
    getLocalEntity: () => (playerId === null ? null : findEntity(world, playerId)),
    getLocalPos: (alpha) => localPosOf(world, playerId === null ? null : findEntity(world, playerId), alpha),
    getLocalFacing() {
      if (facing.x !== 0 || facing.y !== 0) return facing;
      const me = playerId === null ? null : findEntity(world, playerId);
      if (me === null) return { x: 1, y: 0 };
      const c = componentsOf(world);
      return { x: c.facingX[me], y: c.facingY[me] };
    },
    getRenderTick: () => interp.renderTimeSec() * tickHz,
    getSnapshotTick: () => lastSnapshotTick,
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
      const it = interp.stats();
      return {
        mode: 'remote', players: playerCount, hashMismatch,
        connection: s.connection, rttMs: s.rttMs, kbps: s.kbps, snapshotBytes: s.snapshotBytes,
        predictionErrorM: lastErrorM,
        correctionsPerSec: correctionsInWindow(corrections, nowSec),
        pendingInputs: predictor.pendingCount(),
        pendingDropped: predictor.droppedCount(),
        serverQueueDepth,
        interpDelaySec: it.delaySec,
        bufferCount: it.bufferCount,
        clockOffsetMs: it.clockOffsetMs,
        underrunsPerSec: it.underrunsPerSec,
      };
    },
    spawn() {
      // el respawn lo decide el servidor: en remoto no hay respawn local
    },
  };
}
