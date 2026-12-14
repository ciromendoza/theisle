// @ts-check
/**
 * Punto de entrada del cliente. Orquesta config, input, simulación, render y
 * audio. Si la carga inicial de la config falla, el juego NO arranca: muestra
 * el error en pantalla y termina. Los cambios en data/ se aplican sin refrescar
 * la página (SSE + revalidado); los cambios en archivos .js requieren refrescar.
 */

import { createWorld } from '../../core/src/index.js';
import { createFixedStepLoop, createMovementSystem } from '../../sim/src/index.js';
import { createConfigRuntime } from './config-runtime.js';
import { createInput } from './input.js';
import { assertRenderer } from './renderer.js';
import { createCanvas2DRenderer } from './canvas2d-renderer.js';
import { createScene } from './scene.js';
import { createAudioBus } from './audio-bus.js';
import { createDebugOverlay } from './debug-overlay.js';

/**
 * @typedef {ReturnType<typeof setupGame>} Game
 */

/**
 * @typedef {Object} FrameStats
 * @property {number} simMs Milisegundos de simulación del frame actual.
 * @property {number} frameMs Milisegundos entre frames.
 * @property {number} lastTs Marca de tiempo del frame anterior (ms).
 */

/**
 * @param {string} message
 */
function showError(message) {
  const el = document.getElementById('error');
  if (el) {
    el.hidden = false;
    el.textContent = message;
  }
  const prompt = document.getElementById('audio-prompt');
  if (prompt) prompt.hidden = true;
}

/**
 * Crea mundo, sistemas, renderer, escena, audio y overlay.
 * @param {import('./config-runtime.js').ConfigRuntime} runtime
 * @param {HTMLCanvasElement} canvas
 * @param {HTMLElement} overlayRoot
 */
function setupGame(runtime, canvas, overlayRoot) {
  const world = createWorld({ capacity: 8 });
  const player = world.createEntity();
  const movement = createMovementSystem(() => runtime.get('entity'));
  /** @type {FrameStats} */
  const stats = { simMs: 0, frameMs: 16.7, lastTs: 0 };
  const loop = createFixedStepLoop({
    simConfig: () => runtime.get('sim'),
    step: (dt) => {
      const t0 = performance.now();
      movement(world, dt);
      stats.simMs += performance.now() - t0;
    },
  });
  const renderer = createCanvas2DRenderer(canvas);
  assertRenderer(renderer);
  return {
    runtime,
    world,
    player,
    loop,
    stats,
    renderer,
    input: createInput(),
    scene: createScene({
      world,
      playerEntity: player,
      getEntityConfig: () => runtime.get('entity'),
      getRenderConfig: () => runtime.get('render'),
      getAudioConfig: () => runtime.get('audio'),
    }),
    audio: createAudioBus({ getAudioConfig: () => runtime.get('audio') }),
    overlay: createDebugOverlay({ root: overlayRoot }),
  };
}

/**
 * El audio arranca con el primer gesto del usuario (política de autoplay).
 * @param {import('./config-runtime.js').ConfigRuntime} runtime
 * @param {import('./audio-bus.js').AudioBus} audio
 */
function wireAudio(runtime, audio) {
  const prompt = document.getElementById('audio-prompt');
  /** @param {Event} event */
  function onFirstGesture(event) {
    event.preventDefault();
    try {
      audio.unlock();
      const beacon = runtime.get('audio').events.beacon;
      audio.playAt('beacon', { xM: beacon.posM[0], yM: beacon.posM[1] });
    } catch (cause) {
      showError(cause instanceof Error ? cause.message : String(cause));
    }
    if (prompt) prompt.hidden = true;
    window.removeEventListener('pointerdown', onFirstGesture);
    window.removeEventListener('keydown', onFirstGesture);
  }
  window.addEventListener('pointerdown', onFirstGesture);
  window.addEventListener('keydown', onFirstGesture);
}

/**
 * Bucle de frames: mide el tiempo y se lo pasa al loop fijo (que no mide nada).
 * @param {Game} game
 */
function startFrameLoop(game) {
  const { loop, scene, renderer, audio, input, world, player, overlay, runtime, stats } = game;
  /** @param {number} ts */
  function frame(ts) {
    const elapsedSec = stats.lastTs === 0 ? 0 : Math.min((ts - stats.lastTs) / 1000, 0.25);
    if (stats.lastTs !== 0) stats.frameMs = ts - stats.lastTs;
    stats.lastTs = ts;
    stats.simMs = 0;

    const intent = input.readIntent();
    const { intent: intentComp } = world.components;
    intentComp[player * 2] = intent.x;
    intentComp[player * 2 + 1] = intent.y;

    const { alpha } = loop.advance(elapsedSec);
    const listener = scene.render(renderer, alpha);
    audio.setListener(listener);
    overlay.update({
      frameMs: stats.frameMs,
      simMs: stats.simMs,
      fps: stats.frameMs > 0 ? 1000 / stats.frameMs : 0,
      configErrors: runtime.getErrors(),
    });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

async function boot() {
  const canvas = /** @type {HTMLCanvasElement | null} */ (document.getElementById('game'));
  const overlayRoot = /** @type {HTMLElement | null} */ (document.getElementById('debug'));
  if (!canvas || !overlayRoot) {
    showError('faltan elementos base en index.html');
    return;
  }
  const runtime = createConfigRuntime();
  try {
    await runtime.init();
  } catch (cause) {
    showError(cause instanceof Error ? cause.message : String(cause));
    return;
  }
  const game = setupGame(runtime, canvas, overlayRoot);
  wireAudio(runtime, game.audio);
  runtime.onChange('audio', '', () => game.audio.refresh());
  runtime.startWatching();
  startFrameLoop(game);
}

boot();
