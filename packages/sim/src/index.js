// @ts-check
/**
 * ISLE-LITE sim: loop de paso fijo, sistemas de simulación (interacción,
 * movimiento, metabolismo, crecimiento), curvas/stats por growth, nodos de
 * comida y validaciones semánticas de la config. Depende solo de core; no
 * toca la pantalla, el audio ni el teclado.
 */
export { createFixedStepLoop } from './fixed-step-loop.js';
export { createMovementSystem } from './movement.js';
export { stepEntityMovement } from './step-movement.js';
export { createMetabolismSystem } from './metabolism.js';
export { createGrowthSystem } from './growth.js';
export { evalCurve, statAt, statsAt, stageOf, nextGrowth } from './curves.js';
export { checkGameConfig } from './config-rules.js';
export { checkNetRules } from './net-rules.js';
export { canonicalJson, fnv1a32, configHash } from './config-hash.js';
export { fnv1a32OfBytes } from './fnv1a.js';
export { createFoodNodes, syncFoodNodes, tickFoodNodes } from './food-nodes.js';
export { nearestInteractable, createInteractSystem } from './interact.js';
export {
  createTerrainGrid,
  createTerrainState,
  minClearance,
  terrainAt,
  isWalkableAt,
  speedMultiplierAt,
  cellColAt,
  cellRowAt,
  reachableCells,
} from './terrain-grid.js';
export {
  createDayClock,
  sampleLight,
  timeOfDayToClock,
  formatClock,
  parseHexColor,
} from './daynight.js';
export { createSitSystem, markSitToggle, consumeSitToggle } from './sit.js';
export { createBiteSystem, markBite } from './bite.js';
export {
  createSpeciesRegistry,
  ensureDinoComponents,
  componentsOf,
  spawnDino,
} from './components.js';
export { createGameHost, sanitizeIntent } from './game-host.js';
export {
  CONFIG_FILES,
  GAME_CONFIG_FILES,
  gameConfigsFrom,
  parseConfigText,
  checkConfigFile,
  loadGameConfigs,
} from './config-load.js';
export { REPLICATED_COMPONENTS, snapshotOf, applySnapshot } from './snapshot.js';
