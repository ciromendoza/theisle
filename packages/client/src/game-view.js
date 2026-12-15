// @ts-check
/**
 * GameView: la ÚNICA puerta de estado para escena, HUD, audio y overlay. Dos
 * implementaciones: local (host en proceso, un jugador, igual que siempre) y
 * remota (mundo espejo por applySnapshot). La remota muestra el ÚLTIMO
 * snapshot tal cual, SIN predicción ni interpolación: se notan los saltos de
 * snapshotHz y el retraso de red. El input se envía a tickHz con seq
 * creciente; el RTT sale del ping/pong y las estadísticas de red del cliente.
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

/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('../../sim/src/game-host.js').GameHost} GameHost */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */

/**
 * @typedef {Object} NetStats
 * @property {'local' | 'remote'} mode
 * @property {string | null} connection Estado de la conexión remota.
 * @property {number | null} rttMs RTT del ping/pong (aproximado).
 * @property {number | null} kbps KB/s recibidos (última ventana de 1 s).
 * @property {number | null} snapshotBytes Bytes del último snapshot.
 * @property {number} players Cantidad de jugadores.
 * @property {boolean} hashMismatch El configHash del welcome difiere del propio.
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

/**
 * Entidad del jugador por su id externo (playerKey).
 * @param {World} world
 * @param {string} key
 * @returns {number | null}
 */
function findEntity(world, key) {
  const keys = componentsOf(world).playerKey;
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i] === key && world.alive[i] === 1) return i;
  }
  return null;
}

/**
 * Posición interpolada entre posPrev y pos (en remoto posPrev = pos: la
 * interpolación es identidad).
 * @param {World} world
 * @param {number | null} entity
 * @param {number} alpha
 * @returns {{ xM: number, yM: number }}
 */
function localPosOf(world, entity, alpha) {
  if (entity === null) return { xM: 0, yM: 0 };
  const { pos, posPrev } = world.components;
  const i = entity * 2;
  return {
    xM: posPrev[i] + (pos[i] - posPrev[i]) * alpha,
    yM: posPrev[i + 1] + (pos[i + 1] - posPrev[i + 1]) * alpha,
  };
}

/**
 * @param {GameConfigs} cfgs
 * @param {number} timeOfDay
 * @returns {{ color: string, alpha: number, phaseName: string } | null}
 */
function daylightOf(cfgs, timeOfDay) {
  return cfgs.daynight ? sampleLight(timeOfDay, cfgs.daynight.keyframes) : null;
}

/**
 * Vista local: el host en proceso con un solo jugador.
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
    }),
    spawn() {
      gameHost.removePlayer(localId);
      gameHost.addPlayer(localId);
    },
  };
}

/**
 * Vista remota: mundo espejo por applySnapshot + envío de input a tickHz.
 * `net` es el transporte (net-client.js o un doble de test).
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
  /** @type {Map<string, { id: string, remaining: number, respawnIn: number }>} */
  const nodes = new Map();
  let timeOfDay = 0;
  /** @type {string | null} */
  let playerId = null;
  let started = false;
  let hashMismatch = false;
  let playerCount = 0;
  let seq = 0;
  let accSec = 0;
  let latest = sanitizeIntent({});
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
  });
  return {
    mode: 'remote',
    pushInput(intent) {
      latest = sanitizeIntent(intent);
    },
    advanceFrame(dtSec) {
      accSec += Math.max(0, dtSec);
      if (started && accSec >= 1 / getGameConfigs().sim.tickHz) {
        accSec = 0;
        seq += 1;
        net.sendInput(latest, seq);
      }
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
      };
    },
    spawn() {
      // el respawn lo decide el servidor: en remoto no hay respawn local
    },
  };
}
