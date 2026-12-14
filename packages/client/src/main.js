// @ts-check
/**
 * Punto de entrada del cliente. Orquesta config, input, simulación, render,
 * audio y overlay. Los datos viven en data/; nada de reglas ni números de
 * juego acá. El renderer se elige desde render.json (webgl2 con respaldo a
 * canvas2d) y se puede cambiar en caliente: se libera el renderer viejo y se
 * reemplaza el canvas por uno nuevo (un canvas solo admite un tipo de contexto
 * en su vida; el teclado escucha en la ventana, así que sigue funcionando).
 * Si la carga inicial de la config falla, el juego NO arranca. Los cambios en
 * data/ se aplican sin refrescar (SSE + revalidado) cuando hay servidor de
 * desarrollo; sin /__events el hot reload se desactiva en silencio.
 */

import { createWorld } from '../../core/src/index.js';
import { createFixedStepLoop, createMovementSystem } from '../../sim/src/index.js';
import { createConfigRuntime } from './config-runtime.js';
import { createInput } from './input.js';
import { assertRenderer } from './renderer.js';
import { createRenderer } from './renderer-factory.js';
import { createProceduralAtlas } from './procedural-atlas.js';
import { createScene } from './scene.js';
import { createAudioBus } from './audio-bus.js';
import { createDebugOverlay } from './debug-overlay.js';

/** @typedef {import('./config-runtime.js').ConfigRuntime} ConfigRuntime */
/** @typedef {ReturnType<typeof createRenderer>} RendererBundle */
/** @typedef {ReturnType<typeof setupGame>} Game */
/** @typedef {ReturnType<typeof createProceduralAtlas>} Atlas */

/**
 * @typedef {Object} FrameStats
 * @property {number} simMs
 * @property {number} frameMs
 * @property {number} lastTs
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
 * @param {ConfigRuntime} runtime
 * @param {Atlas} atlas
 * @param {HTMLCanvasElement} canvas
 * @returns {RendererBundle}
 */
function createRendererBundle(runtime, atlas, canvas) {
  return createRenderer(canvas, { getRenderConfig: () => runtime.get('render'), atlas });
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
 * @param {ConfigRuntime} runtime
 * @param {HTMLElement} overlayRoot
 * @param {Atlas} atlas
 * @returns {Game}
 */
function setupGame(runtime, overlayRoot, atlas) {
  const world = createWorld({ capacity: 8 });
  const player = world.createEntity();
  const input = createInput();
  const movement = createMovementSystem(() => runtime.get('entity'));
  /** @type {FrameStats} */
  const stats = { simMs: 0, frameMs: 0, lastTs: performance.now() };
  const loop = createFixedStepLoop({
    step: (dt) => movement(world, dt),
    simConfig: () => runtime.get('sim'),
  });
  return {
    runtime, world, player, input, loop, stats,
    scene: createScene({
      world,
      playerEntity: player,
      getEntityConfig: () => runtime.get('entity'),
      getRenderConfig: () => runtime.get('render'),
      getAudioConfig: () => runtime.get('audio'),
      getAtlas: () => atlas,
    }),
    audio: createAudioBus({ getAudioConfig: () => runtime.get('audio') }),
    overlay: createDebugOverlay({ root: overlayRoot }),
  };
}

/**
 * Primer gesto del usuario: desbloquea el audio y arranca la voz persistente
 * del beacon (el AudioContext solo arranca tras un gesto). Se quita solo.
 * @param {Game} game
 */
function wireFirstGesture(game) {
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
 * @param {Session} session
 */
function startFrameLoop(session) {
  const game = session.game;
  /** @param {number} ts */
  function frame(ts) {
    const { stats, loop, scene, input, world, player, audio, overlay } = game;
    const intervalMs = ts - stats.lastTs;
    stats.lastTs = ts;
    stats.frameMs = intervalMs;
    const intent = input.readIntent();
    world.components.intent[player * 2] = intent.x;
    world.components.intent[player * 2 + 1] = intent.y;
    const t0 = performance.now();
    const result = loop.advance(intervalMs / 1000);
    stats.simMs = performance.now() - t0;
    const listener = scene.render(session.bundle.renderer, result.alpha);
    audio.setListener(listener);
    const s = session.bundle.renderer.getStats();
    overlay.update({
      frameMs: performance.now() - t0,
      simMs: stats.simMs,
      fps: 1000 / Math.max(1, stats.frameMs),
      configErrors: game.runtime.getErrors(),
      renderer: s.renderer,
      sprites: s.sprites,
      drawCalls: s.drawCalls,
      notice: session.bundle.notice,
    });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/**
 * El hot reload por SSE solo existe con el dev-server (que escucha en
 * localhost): fuera de ahí ni se intenta y no queda el 404 de /__events en la
 * consola. Si la conexión falla igual, config-runtime la desactiva en silencio.
 * @returns {boolean}
 */
function isLocalDevHost() {
  const host = globalThis.location?.hostname ?? '';
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

/**
 * Cambio de renderer en caliente (render.json): se libera el viejo quitando sus
 * listeners y se crea el nuevo en un canvas fresco con el mismo atlas.
 * @param {Session} session
 * @param {ConfigRuntime} runtime
 */
function swapRenderer(session, runtime) {
  session.bundle.dispose();
  session.canvas = swapCanvas(session.canvas);
  session.bundle = createRendererBundle(runtime, session.atlas, session.canvas);
}

async function boot() {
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
  if (isLocalDevHost()) runtime.startWatching();
  startFrameLoop(session);
}

void boot();
