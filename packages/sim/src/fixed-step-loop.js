// @ts-check
/**
 * Loop de paso fijo con acumulador. El tiempo SIEMPRE entra como parámetro:
 * este módulo no consulta relojes del entorno. El tope de pasos por frame
 * evita la espiral de la muerte; el alfa de salida sirve para interpolar.
 */

/**
 * @typedef {import('../../core/src/types.js').SimConfig} SimConfig
 * @typedef {import('../../core/src/types.js').World} World
 */

/**
 * @typedef {Object} FixedStepResult
 * @property {number} steps Pasos ejecutados en esta llamada.
 * @property {number} alpha Fracción de paso acumulada en [0, 1), para interpolar en el render.
 */

/**
 * @typedef {Object} FixedStepLoop
 * @property {(elapsedSec: number) => FixedStepResult} advance Acumula tiempo y ejecuta pasos.
 */

/**
 * @param {{ step: (dt: number) => void, simConfig: () => SimConfig }} options
 *   `simConfig()` devuelve la config vigente (data/sim.json): `tickHz` y
 *   `maxStepsPerFrame` se leen en cada avance, así una recarga en caliente
 *   surte efecto sin recrear el loop.
 * @returns {FixedStepLoop}
 */
export function createFixedStepLoop({ step, simConfig }) {
  let accSec = 0;
  return {
    advance(elapsedSec) {
      const { tickHz, maxStepsPerFrame } = simConfig();
      const dt = 1 / tickHz;
      accSec += Math.max(0, elapsedSec);
      let steps = 0;
      while (accSec >= dt && steps < maxStepsPerFrame) {
        step(dt);
        accSec -= dt;
        steps += 1;
      }
      if (accSec >= dt) accSec %= dt;
      return { steps, alpha: accSec / dt };
    },
  };
}
