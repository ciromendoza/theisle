// @ts-check
/**
 * Predictor del jugador local en modo remoto. Reproduce el almacén y la
 * física del servidor: posición y growth en f32 (Math.fround tras cada paso),
 * intención redondeada a f32, `stepEntityMovement` y avance de growth por
 * paso (mismo orden que el host: movimiento y después growth). Una entrada
 * por tick local (seq creciente): se aplica al instante y queda pendiente
 * hasta el acuse. Al reconciliar, la posición del servidor es la verdad, se
 * descartan las seq confirmadas y se re-aplican las pendientes. Los
 * parámetros de movimiento (growth, canRun, isSitting, isDead, especie) salen
 * del último snapshot; el resto del jugador NO se predice. Puro: sin DOM ni
 * relojes. Nota: el sentado tampoco se predice — al pulsar C, la predicción
 * sigue hasta que el snapshot lo confirme (decisión del diseño).
 */

import {
  stepEntityMovement, statAt, nextGrowth, sanitizeIntent,
} from '../../sim/src/index.js';

/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */
/** @typedef {import('../../sim/src/terrain-grid.js').TerrainGrid} TerrainGrid */
/** @typedef {import('../../sim/src/snapshot.js').PlayerSnapshot} PlayerSnapshot */

/**
 * @typedef {Object} Predictor
 * @property {(player: PlayerSnapshot) => void} adoptSnapshot
 *   Adopta la verdad del servidor (parámetros y posición) sin reconciliar.
 * @property {(raw: Record<string, any>) => { seq: number, intent: Record<string, any> }} pushInput
 *   Sanea, aplica al instante y encola; devuelve la seq usada.
 * @property {(player: PlayerSnapshot, lastSeq: number) => number} reconcile
 *   Verdad del servidor + re-aplicar pendientes; devuelve el error (m).
 * @property {() => { x: number, y: number }} getPosition
 * @property {() => number} pendingCount
 * @property {() => number} droppedCount Entradas viejas descartadas por tope.
 */

/**
 * @param {{
 *   getGameConfigs: () => GameConfigs,
 *   getGrid: () => TerrainGrid | null,
 * }} options
 * @returns {Predictor}
 */
export function createPredictor({ getGameConfigs, getGrid }) {
  const state = {
    x: 0, y: 0, growth: 0,
    canRun: 1, isSitting: 0, isDead: 0,
    species: /** @type {string} */ (''),
  };
  /** @type {Array<{ seq: number, intent: Record<string, any> }>} */
  let pending = [];
  let seq = 0;
  let dropped = 0;

  /** @param {Record<string, any>} intent */
  function applyOne(intent) {
    const cfgs = getGameConfigs();
    const sp = state.species ? cfgs.species[state.species] : undefined;
    if (!sp) return;
    const curves = cfgs.curves ? cfgs.curves.curves : {};
    const dt = 1 / cfgs.sim.tickHz;
    const moveState = {
      x: state.x, y: state.y,
      sizeM: statAt(sp.stats.sizeM, state.growth, curves),
      speedWalk: statAt(sp.stats.speedWalk, state.growth, curves),
      speedRun: statAt(sp.stats.speedRun, state.growth, curves),
      canRun: state.canRun, isSitting: state.isSitting, isDead: state.isDead,
    };
    stepEntityMovement(
      moveState,
      { x: intent.x, y: intent.y, run: intent.run === true },
      { maxIntentLength: 1 },
      getGrid(),
      dt,
    );
    state.x = moveState.x;
    state.y = moveState.y;
    if (state.isDead !== 1) {
      state.growth = Math.fround(nextGrowth(state.growth, dt, sp.growth.timeToAdultSec));
    }
  }

  /**
   * @param {PlayerSnapshot} player
   */
  function adopt(player) {
    state.x = Math.fround(player.pos[0]);
    state.y = Math.fround(player.pos[1]);
    state.growth = Math.fround(player.growth);
    state.canRun = player.canRun;
    state.isSitting = player.isSitting;
    state.isDead = player.isDead;
    state.species = player.species;
  }

  return {
    adoptSnapshot: adopt,
    pushInput(raw) {
      const intent = sanitizeIntent(raw);
      seq += 1;
      applyOne(intent);
      pending.push({ seq, intent });
      const max = getGameConfigs().net.maxPendingInputs;
      while (pending.length > max) {
        pending.shift();
        dropped += 1;
      }
      return { seq, intent };
    },
    reconcile(player, lastSeq) {
      const before = { x: state.x, y: state.y };
      adopt(player);
      pending = pending.filter((entry) => entry.seq > lastSeq);
      for (const entry of pending) applyOne(entry.intent);
      return Math.hypot(state.x - before.x, state.y - before.y);
    },
    getPosition: () => ({ x: state.x, y: state.y }),
    pendingCount: () => pending.length,
    droppedCount: () => dropped,
  };
}
