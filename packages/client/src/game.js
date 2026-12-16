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
import { createWebSocketTransport } from '../../net/src/transport.js';
import { wrapSimTransport } from '../../net/src/sim-transport.js';
import { createInput } from './input.js';
import { createScene } from './scene.js';
import { createAudioBus } from './audio-bus.js';
import { createDebugOverlay } from './debug-overlay.js';
import { createHud } from './hud.js';

/** Semilla fija del simulador de red (artefacto: determinismo de tests). */
const SIM_SEED = 1;

/** Reloj del cliente (s): sella llegadas de red y el tiempo de render. */
const nowSec = () => performance.now() / 1000;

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
 * Cliente de red sobre WebSocket nativo, decorado con el simulador si el
 * URL trae parámetros (?lag=&jitter=&loss=&stall=&unreliable=1). Sin lag,
 * jitter ni loss no se crea el decorador (producción sin simulación).
 * @param {() => GameConfigs} getGameConfigs
 * @param {string} serverUrl
 * @param {{ lagSec: number, jitterSec: number, lossProb: number, stallSec: number, unreliable: boolean } | null} sim
 * @returns {ReturnType<typeof createNetClient>}
 */
function netClientOf(getGameConfigs, serverUrl, sim) {
  let transport = createWebSocketTransport({ socket: new WebSocket(serverUrl) });
  if (sim && (sim.lagSec > 0 || sim.jitterSec > 0 || sim.lossProb > 0)) {
    transport = wrapSimTransport({
      transport,
      mode: sim.unreliable ? 'unreliable' : 'ordered',
      lagSec: sim.lagSec,
      jitterSec: sim.jitterSec,
      lossProb: sim.lossProb,
      stallSec: sim.stallSec,
      seed: SIM_SEED,
      now: nowSec,
      schedule: (fn, delaySec) => setTimeout(fn, delaySec * 1000),
    });
  }
  const net = getGameConfigs().net;
  return createNetClient({
    transport,
    pingIntervalSec: net.pingIntervalSec,
    pingExpireSec: net.pingExpireSec,
    now: nowSec,
  });
}

/**
 * @param {ConfigRuntime} runtime
 * @param {HTMLElement} overlayRoot
 * @param {Atlas} atlas
 * @param {string} [serverUrl] ws://... = modo remoto; vacío = un jugador.
 * @param {{ lagSec: number, jitterSec: number, lossProb: number, stallSec: number, unreliable: boolean } | null} [sim]
 *   Simulador de red del URL (?lag=&jitter=&loss=&stall=&unreliable=1).
 * @returns {Game}
 */
export function setupGame(runtime, overlayRoot, atlas, serverUrl = '', sim = null) {
  const getGameConfigs = () => runtime.getConfigs();
  const view = serverUrl
    ? createRemoteGameView({ getGameConfigs, net: netClientOf(getGameConfigs, serverUrl, sim), now: nowSec })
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
