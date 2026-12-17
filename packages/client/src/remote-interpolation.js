// @ts-check
/**
 * Interpolación de los jugadores REMOTOS en el mundo espejo (cableado del
 * cliente sobre los módulos puros de net: clock-sync y snapshot-buffer). El
 * reloj del cliente se inyecta (por defecto el real del navegador). Cada
 * snapshot llega con su hora de llegada —sellada por net-client en el instante
 * en que el Transport lo entrega— y alimenta el estimador de offset y el
 * buffer. Cada frame se samplea el tiempo de render (reloj del cliente −
 * offset − interpolationDelaySec) y se escribe el mundo espejo con
 * `applySnapshot` sobre un snapshot sintético: los REMOTOS con su muestra
 * interpolada (aparecen desde su primera muestra y desaparecen cuando el
 * snapshot al que se llegó ya no los contiene) y el jugador LOCAL con su
 * estado actual del mundo (identidad: la predicción local NO se toca). Los
 * nodos de comida y el timeOfDay salen del último snapshot, sin interpolar
 * (los escribe la vista al llegar). El reinicio es EXPLÍCITO con reset()
 * (nuevo welcome): estimador, buffer y entidades remotas del mundo espejo.
 */

import { createClockSync } from '../../net/src/clock-sync.js';
import { createSnapshotBuffer } from '../../net/src/snapshot-buffer.js';
import { applySnapshot, componentsOf } from '../../sim/src/index.js';

/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('../../net/src/snapshot-buffer.js').GameSnapshot} GameSnapshot */
/** @typedef {import('../../net/src/snapshot-buffer.js').PlayerSnapshot} PlayerSnapshot */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */

/**
 * @typedef {Object} InterpStats
 * @property {number} delaySec Retraso de interpolación aplicado.
 * @property {number} bufferCount Snapshots vivos en el buffer.
 * @property {number} clockOffsetMs Offset de reloj estimado (ms).
 * @property {number} underrunsPerSec Underruns/s (ventana de pingIntervalSec).
 */

/**
 * @typedef {Object} RemoteInterpolation
 * @property {(snapshot: GameSnapshot, arrivalTimeSec: number, tickHz: number) => void} observe
 *   Registra una llegada (estimador de offset + buffer); ticks duplicados o
 *   reordenados no tienen efecto.
 * @property {(world: World, localId: string | null) => void} step
 *   Escribe el mundo espejo interpolado para este frame.
 * @property {(world: World, localId: string | null) => void} reset
 *   Reinicio explícito (nuevo welcome): estimador, buffer y remotos del mundo.
 * @property {() => InterpStats} stats
 * @property {() => number} renderTimeSec Tiempo de render del último step (M4: destello de remotos).
 */

/**
 * @param {{ getGameConfigs: () => GameConfigs, now?: () => number }} options
 * @returns {RemoteInterpolation}
 */
export function createRemoteInterpolation({ getGameConfigs, now = () => performance.now() / 1000 }) {
  const netCfg = getGameConfigs().net;
  const clock = createClockSync({ windowSec: netCfg.clockSyncWindowSec });
  const buffer = createSnapshotBuffer({
    bufferSec: netCfg.snapshotBufferSec,
    teleportDistanceM: netCfg.teleportDistanceM,
  });
  /** Instantes (s) de los underruns para la tasa por segundo. */
  const underruns = /** @type {number[]} */ ([]);
  /** Tiempo de render del último step (M4: ticks del destello de remotos). */
  let lastRenderTimeSec = 0;

  /** @param {World} world @param {string | null} localId */
  const removeRemotes = (world, localId) => {
    const c = componentsOf(world);
    for (let id = 0; id < world.capacity; id += 1) {
      const key = c.playerKey[id];
      if (!key || world.alive[id] === 0 || key === localId) continue;
      world.destroyEntity(id);
      c.playerKey[id] = '';
    }
  };

  /** Entrada identidad del jugador local (los valores actuales del mundo).
   * @param {World} world @param {string | null} localId
   * @returns {PlayerSnapshot | null}
   */
  const localEntryOf = (world, localId) => {
    if (localId === null) return null;
    const c = componentsOf(world);
    for (let id = 0; id < world.capacity; id += 1) {
      if (world.alive[id] !== 1 || c.playerKey[id] !== localId) continue;
      return {
        id: localId, species: c.speciesName[id],
        pos: [c.pos[id * 2], c.pos[id * 2 + 1]],
        growth: c.growth[id], health: c.health[id], stamina: c.stamina[id],
        hunger: c.hunger[id], thirst: c.thirst[id],
        isDead: c.isDead[id], isSitting: c.isSitting[id], canRun: c.canRun[id],
        facingX: c.facingX[id], facingY: c.facingY[id],
        biteCooldownRemaining: c.biteCooldownRemaining[id],
        lastDamagedTick: c.lastDamagedTick[id],
      };
    }
    return null;
  };

  return {
    observe(snapshot, arrivalTimeSec, tickHz) {
      const serverTimeSec = snapshot.tick / tickHz;
      clock.observe(snapshot.tick, arrivalTimeSec, serverTimeSec);
      buffer.push(snapshot.tick, serverTimeSec, snapshot);
    },
    step(world, localId) {
      const renderTimeSec = now() - clock.offsetSec() - netCfg.interpolationDelaySec;
      lastRenderTimeSec = renderTimeSec;
      const s = buffer.sample(renderTimeSec);
      if (s.underrun) underruns.push(now());
      const players = /** @type {PlayerSnapshot[]} */ ([]);
      for (const p of s.players) {
        if (p.id !== localId) players.push(p);
      }
      const local = localEntryOf(world, localId);
      if (local) players.push(local);
      applySnapshot(world, /** @type {any} */ ({ players }));
      world.components.posPrev.set(world.components.pos);
    },
    reset(world, localId) {
      clock.reset();
      buffer.reset();
      underruns.length = 0;
      removeRemotes(world, localId);
    },
    stats() {
      const t = now();
      while (underruns.length > 0 && underruns[0] <= t - netCfg.pingIntervalSec) underruns.shift();
      return {
        delaySec: netCfg.interpolationDelaySec,
        bufferCount: buffer.size(),
        clockOffsetMs: clock.offsetSec() * 1000,
        underrunsPerSec: underruns.length,
      };
    },
    renderTimeSec: () => lastRenderTimeSec,
  };
}
