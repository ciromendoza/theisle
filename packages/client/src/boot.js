// @ts-check
/**
 * Arranque del cliente: config en caliente (config-runtime), atlas, renderer,
 * juego (game.js), eventos del navegador y ciclo de frames. Si la carga
 * inicial de la config falla, el juego NO arranca y muestra el error con
 * archivo y ruta. Devuelve la sesión (para tests y orquestación).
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
 * Arranca el juego y devuelve la sesión. Solo lee los ids de index.html
 * (#game, #overlay, HUD) y registra los listeners.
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
  /** @type {Session} */
  const session = { canvas, bundle: createRendererBundle(runtime, atlas, canvas), atlas, game: setupGame(runtime, overlayRoot, atlas) };
  assertRenderer(session.bundle.renderer);
  wireFirstGesture(session.game);
  runtime.onChange('audio', '', () => session.game.audio.refresh());
  runtime.onChange('render', 'renderer', () => swapRenderer(session, runtime));
  runtime.onChange('entity', 'species', () => session.game.spawn());
  if (isLocalDevHost()) runtime.startWatching();
  startFrameLoop(session);
  return session;
}
