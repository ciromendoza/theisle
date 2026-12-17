// @ts-check
/**
 * GameView: la ÚNICA puerta de estado para escena, HUD, audio y overlay. Dos
 * implementaciones: local (host en proceso, un jugador, igual que siempre) y
 * remota (remote-view.js: mundo espejo por applySnapshot). En remoto el dino
 * local se PREDICE (prediction.js: una entrada por tick, reconciliación por
 * acuse, suavizado del error) y los otros jugadores se INTERPOLAN a frecuencia
 * de frame con un retraso deliberado (interpolationDelaySec). El resto del
 * jugador local (salud, stamina, hambre, sed, sentado, interacción, comida)
 * NO se predice: se muestra tal como llega.
 */

import { componentsOf } from '../../sim/src/index.js';
import {
  findEntity,
  localPosOf,
  daylightOf,
  createRemoteGameView,
} from './remote-view.js';

/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('../../sim/src/game-host.js').GameHost} GameHost */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */

export { createRemoteGameView };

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
 * @property {number | null} interpDelaySec Retraso de interpolación de remotos (s).
 * @property {number} bufferCount Snapshots vivos en el buffer de interpolación.
 * @property {number | null} clockOffsetMs Offset de reloj estimado (ms).
 * @property {number} underrunsPerSec Underruns/s de la interpolación.
 */

/**
 * @typedef {Object} GameView
 * @property {'local' | 'remote'} mode
 * @property {(intent: { x?: number, y?: number, run?: boolean, interact?: boolean, sitToggle?: boolean, bite?: boolean }) => void} pushInput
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
 * @property {() => { x: number, y: number }} getLocalFacing Orientación del dino local (última dirección NO nula del input; si no, la del mundo) — M2.
 * @property {() => number} getRenderTick Tick de render para remotos (M4).
 * @property {() => number} getSnapshotTick Tick del último snapshot/host (M4: destello del dino local).
 */

/** Vista local: el host en proceso con un solo jugador. */
/**
 * @param {{ getGameConfigs: () => GameConfigs, gameHost: GameHost, localId?: string }} options
 * @returns {GameView}
 */
export function createLocalGameView({ getGameConfigs, gameHost, localId = 'local' }) {
  gameHost.addPlayer(localId);
  const findMe = () => findEntity(gameHost.getWorld(), localId);
  /** Última dirección NO nula del input local (M2). */
  let facing = { x: 0, y: 0 };
  return {
    mode: 'local',
    pushInput(intent) {
      gameHost.setInput(localId, intent);
      if (intent && (intent.x || intent.y)) {
        const len = Math.hypot(intent.x ?? 0, intent.y ?? 0);
        facing = { x: (intent.x ?? 0) / len, y: (intent.y ?? 0) / len };
      }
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
      interpDelaySec: null, bufferCount: 0, clockOffsetMs: null, underrunsPerSec: 0,
    }),
    spawn() {
      gameHost.removePlayer(localId);
      gameHost.addPlayer(localId);
    },
    getLocalFacing() {
      if (facing.x !== 0 || facing.y !== 0) return facing;
      const me = findMe();
      if (me === null) return { x: 1, y: 0 };
      const c = componentsOf(gameHost.getWorld());
      return { x: c.facingX[me], y: c.facingY[me] };
    },
    getRenderTick: () => gameHost.getTick(),
    getSnapshotTick: () => gameHost.getTick(),
  };
}
