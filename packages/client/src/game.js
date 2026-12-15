// @ts-check
/**
 * Cableado del juego sobre GameView: la vista local (un host con UN jugador
 * local — input → pushInput → advanceFrame) o la remota (?server=, mundo
 * espejo por snapshots) y la salida (escena, HUD, audio y overlay). La escena,
 * el HUD, el audio y el overlay leen SOLO de la vista: acá no vive ningún
 * estado de juego. Los datos viven en data/; nada de reglas ni números de
 * juego acá.
 */

import { createGameHost } from '../../sim/src/index.js';
import { createLocalGameView, createRemoteGameView } from './game-view.js';
import { createNetClient } from './net-client.js';
import { createInput } from './input.js';
import { createScene } from './scene.js';
import { createAudioBus } from './audio-bus.js';
import { createDebugOverlay } from './debug-overlay.js';
import { createHud } from './hud.js';

/** @typedef {import('./config-runtime.js').ConfigRuntime} ConfigRuntime */
/** @typedef {import('./game-view.js').GameView} GameView */
/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('./browser-events.js').RendererBundle} RendererBundle */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */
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
 * @property {World} world Mundo de la vista (para el gesto de audio).
 * @property {number} player Entidad local (0 si aún no existe).
 * @property {GameView} view
 * @property {ReturnType<typeof createInput>} input
 * @property {FrameStats} stats
 * @property {() => void} spawn Reaparece al jugador local (la reutilización de
 *   entidades del mundo es LIFO: conserva el id).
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
 * Salida del juego: HUD, escena, audio y overlay cableados a la vista y al
 * runtime (sin estado de juego acá).
 * @param {ConfigRuntime} runtime
 * @param {HTMLElement} overlayRoot
 * @param {Atlas} atlas
 * @param {GameView} view
 */
function outputOf(runtime, overlayRoot, atlas, view) {
  const getGameConfigs = () => runtime.getConfigs();
  return {
    hud: createHud(),
    scene: createScene({
      view,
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
 * @param {ConfigRuntime} runtime
 * @param {HTMLElement} overlayRoot
 * @param {Atlas} atlas
 * @param {string} [serverUrl] ws://... = modo remoto; vacío = un jugador.
 * @returns {Game}
 */
export function setupGame(runtime, overlayRoot, atlas, serverUrl = '') {
  const getGameConfigs = () => runtime.getConfigs();
  const view = serverUrl
    ? createRemoteGameView({ getGameConfigs, net: createNetClient({ url: serverUrl }) })
    : createLocalGameView({ getGameConfigs, gameHost: createGameHost({ getGameConfigs }) });
  const input = createInput();
  /** @type {FrameStats} */
  const stats = { simMs: 0, frameMs: 0, lastTs: performance.now() };
  return {
    runtime,
    world: view.getWorld(),
    player: view.getLocalEntity() ?? 0,
    view,
    input,
    stats,
    spawn: () => view.spawn(),
    ...outputOf(runtime, overlayRoot, atlas, view),
  };
}
