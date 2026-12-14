// @ts-check
/**
 * ISLE-LITE sim: loop de paso fijo, sistemas de simulación (movimiento,
 * metabolismo, crecimiento), curvas/stats por growth y validaciones
 * semánticas de la config. Depende solo de core; no toca la pantalla, el
 * audio ni el teclado.
 */
export { createFixedStepLoop } from './fixed-step-loop.js';
export { createMovementSystem } from './movement.js';
export { createMetabolismSystem } from './metabolism.js';
export { createGrowthSystem } from './growth.js';
export { evalCurve, statAt, statsAt, stageOf, nextGrowth } from './curves.js';
export { checkGameConfig } from './config-rules.js';
export {
  createSpeciesRegistry,
  ensureDinoComponents,
  componentsOf,
  spawnDino,
} from './components.js';
