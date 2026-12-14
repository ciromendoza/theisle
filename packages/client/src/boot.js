// @ts-check
/**
 * Arranque y cableado del cliente: config en caliente (config-runtime), atlas,
 * renderer, mundo y sistemas de sim, HUD, audio y overlay. Si la carga inicial
 * de la config falla, el juego NO arranca y muestra el error con archivo y
 * ruta. Los datos viven en data/; nada de reglas ni números de juego acá.
 */

import { createWorld } from '../../core/src/index.js';
import {
  createFixedStepLoop,
  createMovementSystem,
  createMetabolismSystem,
  createGrowthSystem,
  createSpeciesRegistry,
  spawnDino,
  componentsOf,
} from '../../sim/src/index.js';
import { createConfigRuntime } from './config-runtime.js';
import { createInput } from './input.js';
import { assertRenderer } from './renderer.js';
import { createProceduralAtlas } from './procedural-atlas.js';
import { createScene } from './scene.js';
import { createAudioBus } from './audio-bus.js';
import { createDebugOverlay } from './debug-overlay.js';
import { createHud } from './hud.js';
import { startFrameLoop } from './frame-loop.js';
import {
  createRendererBundle,
  swapRenderer,
  wireFirstGesture,
  isLocalDevHost,
} from './browser-events.js';

/** @typedef {import('./config-runtime.js').ConfigRuntime} ConfigRuntime */
/** @typedef {import('../../sim/src/components.js').SpeciesRegistry} SpeciesRegistry */
/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('./browser-events.js').RendererBundle} RendererBundle */
/** @typedef {ReturnType<typeof createProceduralAtlas>} Atlas */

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
 * @param {string} message
 */
function showError(message) {
  const root = document.getElementById('overlay');
  if (root) root.textContent = `error: ${message}`;
  else console.error(message);
}

/**
 * Respawn del dino con la especie y el growth inicial del entity config.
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
  const i = player * 2;
  world.components.pos[i] = 0;
  world.components.pos[i + 1] = 0;
  world.components.posPrev[i] = 0;
  world.components.posPrev[i + 1] = 0;
}

/**
 * @param {ConfigRuntime} runtime
 * @param {HTMLElement} overlayRoot
 * @param {Atlas} atlas
 * @returns {Game}
 */
function setupGame(runtime, overlayRoot, atlas) {
  const world = createWorld({ capacity: 8 });
  const registry = createSpeciesRegistry();
  const player = world.createEntity();
  spawnPlayer(runtime, world, registry, player);
  const input = createInput();
  const getGameConfigs = () => runtime.getConfigs();
  const movement = createMovementSystem(getGameConfigs);
  const metabolism = createMetabolismSystem(getGameConfigs);
  const growth = createGrowthSystem(getGameConfigs);
  /** @type {FrameStats} */
  const stats = { simMs: 0, frameMs: 0, lastTs: performance.now() };
  const loop = createFixedStepLoop({
    step: (dt) => {
      movement(world, dt);
      metabolism(world, dt);
      growth(world, dt);
    },
    simConfig: () => runtime.get('sim'),
  });
  return {
    runtime, world, player, input, loop, stats, registry,
    spawn: () => spawnPlayer(runtime, world, registry, player),
    hud: createHud(),
    scene: createScene({
      world,
      playerEntity: player,
      getPlayerGrowth: () => componentsOf(world).growth[player],
      getGameConfigs,
      getRenderConfig: () => runtime.get('render'),
      getAudioConfig: () => runtime.get('audio'),
      getAtlas: () => atlas,
    }),
    audio: createAudioBus({ getAudioConfig: () => runtime.get('audio') }),
    overlay: createDebugOverlay({ root: overlayRoot }),
  };
}

/**
 * Arranca el juego. Idempotente respecto del DOM: solo lee los ids de
 * index.html (#game, #overlay, HUD) y registra los listeners.
 */
export async function boot() {
  const canvas = /** @type {HTMLCanvasElement | null} */ (document.getElementById('game'));
  const overlayRoot = document.getElementById('overlay');
  if (!canvas || !overlayRoot) {
    showError('faltan #game o #overlay en index.html');
    return;
  }
  const runtime = createConfigRuntime();
  try {
    await runtime.init();
  } catch (cause) {
    showError(cause instanceof Error ? cause.message : String(cause));
    return;
  }
  const atlas = createProceduralAtlas(runtime.get('atlas'));
  /** @type {Session} */
  const session = { canvas, bundle: createRendererBundle(runtime, atlas, canvas), atlas, game: setupGame(runtime, overlayRoot, atlas) };
  assertRenderer(session.bundle.renderer);
  wireFirstGesture(session.game);
  runtime.onChange('audio', '', () => session.game.audio.refresh());
  runtime.onChange('render', 'renderer', () => swapRenderer(session, runtime));
  runtime.onChange('entity', 'species', () => session.game.spawn());
  if (isLocalDevHost()) runtime.startWatching();
  startFrameLoop(session);
}
