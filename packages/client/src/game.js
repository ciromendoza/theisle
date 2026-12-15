// @ts-check
/**
 * Cableado del juego: mundo ECS, spawn del dino, sistemas de sim (interacción,
 * movimiento, metabolismo, crecimiento; orden por tick), estado de nodos de
 * comida, escena, HUD, audio y overlay. Los datos viven en data/; nada de
 * reglas ni números de juego acá.
 */

import { createWorld } from '../../core/src/index.js';
import {
  createFixedStepLoop,
  createInteractSystem,
  createFoodNodes,
  syncFoodNodes,
  createMovementSystem,
  createMetabolismSystem,
  createGrowthSystem,
  createSpeciesRegistry,
  createTerrainState,
  createDayClock,
  createSitSystem,
  sampleLight,
  timeOfDayToClock,
  formatClock,
  spawnDino,
  componentsOf,
} from '../../sim/src/index.js';
import { createInput } from './input.js';
import { createScene } from './scene.js';
import { createAudioBus } from './audio-bus.js';
import { createDebugOverlay } from './debug-overlay.js';
import { createHud } from './hud.js';

/** @typedef {import('./config-runtime.js').ConfigRuntime} ConfigRuntime */
/** @typedef {import('../../sim/src/components.js').SpeciesRegistry} SpeciesRegistry */
/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('./browser-events.js').RendererBundle} RendererBundle */
/** @typedef {ReturnType<typeof import('./procedural-atlas.js').createProceduralAtlas>} Atlas */

/**
 * @typedef {Object} FrameStats
 * @property {number} simMs
 * @property {number} frameMs
 * @property {number} lastTs
 */

/**
 * @typedef {Object} Game
 * @property {ConfigRuntime} runtime
 * @property {World} world
 * @property {number} player
 * @property {ReturnType<typeof createInput>} input
 * @property {ReturnType<typeof createFixedStepLoop>} loop
 * @property {FrameStats} stats
 * @property {SpeciesRegistry} registry
 * @property {import('../../sim/src/food-nodes.js').FoodNodes} foodNodes
 * @property {{ timeOfDay: number, tick: (dt: number) => void }} dayClock
 * @property {() => { color: string, alpha: number, phaseName: string } | null} getDaylight
 * @property {() => void} spawn
 * @property {ReturnType<typeof createHud>} hud
 * @property {ReturnType<typeof createScene>} scene
 * @property {ReturnType<typeof createAudioBus>} audio
 * @property {ReturnType<typeof createDebugOverlay>} overlay
 */

/**
 * Sesión de juego: bundle y canvas se reemplazan al cambiar de renderer.
 * @typedef {Object} Session
 * @property {Game} game
 * @property {RendererBundle} bundle
 * @property {Atlas} atlas
 * @property {HTMLCanvasElement} canvas
 */

/**
 * Spawn del dino con la especie y el growth inicial del entity config, en la
 * posición de aparición de world.json. El hot reload de world.json no mueve al
 * dino vivo: la posición solo cuenta en el próximo spawn.
 * @param {ConfigRuntime} runtime
 * @param {World} world
 * @param {SpeciesRegistry} registry
 * @param {number} player
 */
function spawnPlayer(runtime, world, registry, player) {
  const cfgs = runtime.getConfigs();
  const name = cfgs.entity.species;
  spawnDino(world, player, {
    registry,
    name,
    startGrowth: cfgs.entity.startGrowth,
    species: cfgs.species[name],
    curves: cfgs.curves.curves,
  });
  const posM = cfgs.world.spawn.posM;
  const i = player * 2;
  world.components.pos[i] = posM[0];
  world.components.pos[i + 1] = posM[1];
  world.components.posPrev[i] = posM[0];
  world.components.posPrev[i + 1] = posM[1];
}

/**
 * Salida del juego: HUD, escena, audio y overlay cableados al runtime.
 * @param {ConfigRuntime} runtime
 * @param {HTMLElement} overlayRoot
 * @param {Atlas} atlas
 * @param {World} world
 * @param {number} player
 * @param {import('../../sim/src/food-nodes.js').FoodNodes} foodNodes
 * @param {() => import('../../sim/src/terrain-grid.js').TerrainGrid | null} getGrid
 * @param {() => { color: string, alpha: number, phaseName: string } | null} getDaylight
 */
function outputOf(runtime, overlayRoot, atlas, world, player, foodNodes, getGrid, getDaylight) {
  const getGameConfigs = () => runtime.getConfigs();
  return {
    hud: createHud(),
    scene: createScene({
      world,
      playerEntity: player,
      getPlayerGrowth: () => componentsOf(world).growth[player],
      getGameConfigs,
      getFoodNodes: () => foodNodes,
      getGrid,
      getDaylight,
      getRenderConfig: () => runtime.get('render'),
      getAudioConfig: () => runtime.get('audio'),
      getAtlas: () => atlas,
    }),
    audio: createAudioBus({ getAudioConfig: () => runtime.get('audio') }),
    overlay: createDebugOverlay({ root: overlayRoot }),
  };
}

/**
 * @param {ConfigRuntime} runtime
 * @param {HTMLElement} overlayRoot
 * @param {Atlas} atlas
 * @returns {Game}
 */
export function setupGame(runtime, overlayRoot, atlas) {
  const world = createWorld({ capacity: 8 });
  const registry = createSpeciesRegistry();
  const player = world.createEntity();
  spawnPlayer(runtime, world, registry, player);
  const input = createInput();
  const foodNodes = createFoodNodes();
  const cfgs0 = runtime.getConfigs();
  syncFoodNodes(foodNodes, cfgs0.world, cfgs0.foods);
  const getGameConfigs = () => runtime.getConfigs();
  const getGrid = createTerrainState(getGameConfigs);
  const dayClock = createDayClock(getGameConfigs);
  const getDaylight = () => {
    const dn = runtime.getConfigs().daynight;
    return dn ? sampleLight(dayClock.timeOfDay, dn.keyframes) : null;
  };
  const interact = createInteractSystem(getGameConfigs, foodNodes);
  const sit = createSitSystem(getGameConfigs);
  const movement = createMovementSystem(getGameConfigs, getGrid);
  const metabolism = createMetabolismSystem(getGameConfigs);
  const growth = createGrowthSystem(getGameConfigs);
  /** @type {FrameStats} */
  const stats = { simMs: 0, frameMs: 0, lastTs: performance.now() };
  const loop = createFixedStepLoop({
    step: (dt) => {
      interact(world, dt);
      sit(world, dt);
      movement(world, dt);
      metabolism(world, dt);
      growth(world, dt);
      dayClock.tick(dt);
    },
    simConfig: () => runtime.get('sim'),
  });
  return {
    runtime, world, player, input, loop, stats, registry, foodNodes, dayClock, getDaylight,
    spawn: () => spawnPlayer(runtime, world, registry, player),
    ...outputOf(runtime, overlayRoot, atlas, world, player, foodNodes, getGrid, getDaylight),
  };
}
