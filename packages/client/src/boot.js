// @ts-check
/**
 * Arranque del cliente: config en caliente (config-runtime), atlas, renderer,
 * juego (game.js), eventos del navegador y ciclo de frames. Con ?server= el
 * juego se conecta a un servidor WebSocket (modo remoto); sin el parámetro,
 * juego local de un jugador. Si la carga inicial de la config falla, el juego
 * NO arranca y muestra el error con archivo y ruta. Devuelve la sesión (para
 * tests y orquestación).
 */

import { createConfigRuntime } from './config-runtime.js';
import { assertRenderer } from './renderer.js';
import { createProceduralAtlas } from './procedural-atlas.js';
import { setupGame } from './game.js';
import { startFrameLoop } from './frame-loop.js';
import {
  createRendererBundle,
  swapRenderer,
  wireFirstGesture,
  isLocalDevHost,
} from './browser-events.js';

/** @typedef {import('./game.js').Session} Session */

/**
 * @param {string} message
 */
function showError(message) {
  const root = document.getElementById('overlay');
  if (root) root.textContent = `error: ${message}`;
  else console.error(message);
}

/**
 * URL del servidor remoto desde el query string (?server=ws://host:puerto);
 * vacío = juego local de un jugador. Solo acepta ws:// o wss://.
 * @param {string} search
 * @returns {string}
 */
export function serverUrlFrom(search) {
  const value = new URLSearchParams(search).get('server');
  return value && /^wss?:\/\/\S+$/.test(value) ? value : '';
}

/**
 * Parámetros del simulador de red desde el query string
 * (?lag=150&jitter=20&loss=0.05&stall=200&unreliable=1). Solo con ?server=;
 * sin lag, jitter ni loss no hay simulación (producción). Los valores no
 * numéricos o negativos cuentan como 0. El stall por defecto sale de
 * net.json (simStallDefaultMs): sin constantes de red acá.
 * @param {string} search
 * @param {{ simStallDefaultMs?: number }} netCfg
 * @returns {{ lagSec: number, jitterSec: number, lossProb: number, stallSec: number, unreliable: boolean }}
 */
export function netSimFrom(search, netCfg) {
  const params = new URLSearchParams(search);
  /** @param {string} name */
  const num = (name) => {
    const raw = params.get(name);
    const value = raw === null ? NaN : Number(raw);
    return Number.isFinite(value) && value > 0 ? value : 0;
  };
  const stallMs = num('stall');
  const defaultMs = typeof netCfg.simStallDefaultMs === 'number' ? netCfg.simStallDefaultMs : 0;
  return {
    lagSec: num('lag') / 1000,
    jitterSec: num('jitter') / 1000,
    lossProb: num('loss'),
    stallSec: (stallMs > 0 ? stallMs : defaultMs) / 1000,
    unreliable: params.get('unreliable') === '1',
  };
}

/**
 * Arranca el juego y devuelve la sesión. Solo lee los ids de index.html
 * (#game, #overlay, HUD) y registra los listeners. Con ?server=ws://... el
 * juego es remoto (mundo espejo por snapshots del servidor).
 * @returns {Promise<Session | undefined>}
 */
export async function boot() {
  const canvas = /** @type {HTMLCanvasElement | null} */ (document.getElementById('game'));
  const overlayRoot = document.getElementById('overlay');
  if (!canvas || !overlayRoot) {
    showError('faltan #game o #overlay en index.html');
    return undefined;
  }
  const runtime = createConfigRuntime();
  try {
    await runtime.init();
  } catch (cause) {
    showError(cause instanceof Error ? cause.message : String(cause));
    return undefined;
  }
  const atlas = createProceduralAtlas(runtime.get('atlas'));
  const search = typeof location !== 'undefined' ? location.search : '';
  const serverUrl = serverUrlFrom(search);
  const sim = serverUrl ? netSimFrom(search, runtime.get('net')) : null;
  /** @type {Session} */
  const session = { canvas, bundle: createRendererBundle(runtime, atlas, canvas), atlas, game: setupGame(runtime, overlayRoot, atlas, serverUrl, sim) };
  assertRenderer(session.bundle.renderer);
  wireFirstGesture(session.game);
  runtime.onChange('audio', '', () => session.game.audio.refresh());
  runtime.onChange('render', 'renderer', () => swapRenderer(session, runtime));
  runtime.onChange('entity', 'species', () => session.game.spawn());
  if (isLocalDevHost()) runtime.startWatching();
  startFrameLoop(session);
  return session;
}
