// @ts-check
/**
 * Cableado del juego: un host de sim (createGameHost) con UN jugador local
 * dentro —input → setInput → advance— y la salida (escena, HUD, audio y
 * overlay). El host posee el mundo, los nodos de comida, el reloj y la
 * grilla; acá no vive ningún estado de juego. Los datos viven en data/;
 * nada de reglas ni números de juego acá.
 */

import { createGameHost, sampleLight, componentsOf } from '../../sim/src/index.js';
import { createInput } from './input.js';
import { createScene } from './scene.js';
import { createAudioBus } from './audio-bus.js';
import { createDebugOverlay } from './debug-overlay.js';
import { createHud } from './hud.js';

/** @typedef {import('./config-runtime.js').ConfigRuntime} ConfigRuntime */
/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('../../sim/src/game-host.js').GameHost} GameHost */
/** @typedef {import('./browser-events.js').RendererBundle} RendererBundle */
/** @typedef {ReturnType<typeof import('./procedural-atlas.js').createProceduralAtlas>} Atlas */

/** Id externo del jugador local dentro del host. */
const LOCAL_ID = 'local';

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
 * @property {number} player Entidad del jugador local.
 * @property {string} localId
 * @property {GameHost} host
 * @property {ReturnType<typeof createInput>} input
 * @property {FrameStats} stats
 * @property {import('../../sim/src/food-nodes.js').FoodNodes} foodNodes
 * @property {{ timeOfDay: number, tick: (dt: number) => void }} dayClock
 * @property {() => { color: string, alpha: number, phaseName: string } | null} getDaylight
 * @property {() => void} spawn Reaparece el jugador local (conserva el id de
 *   entidad: la reutilización del mundo es LIFO).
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
 * Salida del juego: HUD, escena, audio y overlay cableados al host y al
 * runtime (sin estado de juego acá).
 * @param {ConfigRuntime} runtime
 * @param {HTMLElement} overlayRoot
 * @param {Atlas} atlas
 * @param {GameHost} host
 * @param {number} player
 * @param {() => { color: string, alpha: number, phaseName: string } | null} getDaylight
 */
function outputOf(runtime, overlayRoot, atlas, host, player, getDaylight) {
  const world = host.getWorld();
  const getGameConfigs = () => runtime.getConfigs();
  return {
    hud: createHud(),
    scene: createScene({
      world,
      playerEntity: player,
      getPlayerGrowth: () => componentsOf(world).growth[player],
      getGameConfigs,
      getFoodNodes: () => host.foodNodes,
      getGrid: host.getGrid,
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
  const getGameConfigs = () => runtime.getConfigs();
  const host = createGameHost({ getGameConfigs });
  const player = host.addPlayer(LOCAL_ID);
  const input = createInput();
  const getDaylight = () => {
    const dn = runtime.getConfigs().daynight;
    return dn ? sampleLight(host.dayClock.timeOfDay, dn.keyframes) : null;
  };
  /** @type {FrameStats} */
  const stats = { simMs: 0, frameMs: 0, lastTs: performance.now() };
  return {
    runtime,
    world: host.getWorld(),
    player,
    localId: LOCAL_ID,
    host,
    input,
    stats,
    foodNodes: host.foodNodes,
    dayClock: host.dayClock,
    getDaylight,
    spawn: () => {
      host.removePlayer(LOCAL_ID);
      host.addPlayer(LOCAL_ID);
    },
    ...outputOf(runtime, overlayRoot, atlas, host, player, getDaylight),
  };
}
