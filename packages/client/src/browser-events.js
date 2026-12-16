// @ts-check
/**
 * Eventos del navegador y ciclo de vida del canvas/renderer: primer gesto para
 * el audio (el AudioContext solo arranca tras un gesto), detección de host
 * local para el hot reload por SSE, y cambio de renderer en caliente (un
 * canvas solo admite un tipo de contexto en su vida, así que se reemplaza por
 * uno nuevo con los mismos atributos; el teclado escucha en la ventana y
 * sigue funcionando).
 */

import { createRenderer } from './renderer-factory.js';

/** @typedef {import('./config-runtime.js').ConfigRuntime} ConfigRuntime */
/** @typedef {import('./game.js').Game} Game */
/** @typedef {import('./game.js').Session} Session */
/** @typedef {ReturnType<typeof createRenderer>} RendererBundle */
/** @typedef {ReturnType<typeof import('./procedural-atlas.js').createProceduralAtlas>} Atlas */

/**
 * @param {ConfigRuntime} runtime
 * @param {Atlas} atlas
 * @param {HTMLCanvasElement} canvas
 * @param {{ onFrame: () => void }} audio
 * @returns {RendererBundle}
 */
export function createRendererBundle(runtime, atlas, canvas, audio) {
  return createRenderer(canvas, {
    getRenderConfig: () => runtime.get('render'),
    atlas,
    audio,
    // showAudio (data/client.json): los visores tienen SIEMPRE audio activo.
    getShowAudio: () => runtime.get('client').showAudio === true,
  });
}

/**
 * Reemplaza el canvas por uno nuevo con los mismos atributos. El renderer viejo
 * ya debe estar liberado (dispose quita sus listeners).
 * @param {HTMLCanvasElement} oldCanvas
 * @returns {HTMLCanvasElement}
 */
function swapCanvas(oldCanvas) {
  const fresh = /** @type {HTMLCanvasElement} */ (oldCanvas.cloneNode(false));
  oldCanvas.replaceWith(fresh);
  return fresh;
}

/**
 * Cambio de renderer en caliente (render.json): se libera el viejo quitando sus
 * listeners y se crea el nuevo en un canvas fresco con el mismo atlas.
 * @param {Session} session
 * @param {ConfigRuntime} runtime
 */
export function swapRenderer(session, runtime) {
  session.bundle.dispose();
  session.canvas = swapCanvas(session.canvas);
  session.bundle = createRendererBundle(runtime, session.atlas, session.canvas, session.game.audio);
}

/**
 * Primer gesto del usuario: desbloquea el audio y arranca la voz persistente
 * del beacon (el AudioContext solo arranca tras un gesto). Se quita solo.
 * @param {Game} game
 */
export function wireFirstGesture(game) {
  const { audio, world, player } = game;
  /** @param {Event} _event */
  function unlock(_event) {
    audio.unlock();
    const i = player * 2;
    audio.playAt('beacon', { xM: world.components.pos[i], yM: world.components.pos[i + 1] });
    const prompt = document.getElementById('audio-prompt');
    if (prompt) prompt.hidden = true;
    globalThis.removeEventListener('pointerdown', unlock);
    globalThis.removeEventListener('keydown', unlock);
  }
  globalThis.addEventListener('pointerdown', unlock);
  globalThis.addEventListener('keydown', unlock);
}

/**
 * El hot reload por SSE solo existe con el dev-server (que escucha en
 * localhost): fuera de ahí ni se intenta y no queda el 404 de /__events en la
 * consola. Si la conexión falla igual, config-runtime la desactiva en silencio.
 * @returns {boolean}
 */
export function isLocalDevHost() {
  const host = globalThis.location?.hostname ?? '';
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}
