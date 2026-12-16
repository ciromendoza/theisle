// @ts-check
/**
 * Selección de renderer según render.json. Si renderer es "webgl2" y no se
 * puede crear el contexto WebGL2 (o falla la compilación de shaders), respalda
 * con Canvas2DRenderer y devuelve un aviso para el overlay: el mensaje exacto
 * "WebGL2 no disponible, usando Canvas 2D" para la falta de contexto, o el log
 * del driver ante un error de shaders. El juego sigue andando igual.
 */

import { createWebGL2Renderer } from './webgl2-renderer.js';
import { createCanvas2DRenderer } from './canvas2d-renderer.js';

/** @typedef {import('./renderer.js').Renderer} Renderer */
/** @typedef {import('./renderer.js').RenderSettings} RenderSettings */
/** @typedef {import('./renderer.js').Atlas} Atlas */

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ getRenderConfig: () => RenderSettings, atlas: Atlas, audio: { onFrame: () => void }, getShowAudio: () => boolean }} options
 * @returns {{ renderer: Renderer, notice: string | null }}
 */
export function createRenderer(canvas, { getRenderConfig, atlas, audio, getShowAudio }) {
  try {
    return { renderer: createWebGL2Renderer(canvas, { getRenderConfig, atlas, audio, getShowAudio }), notice: null };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    const notice = message.includes('WebGL2 no disponible')
      ? 'WebGL2 no disponible, usando Canvas 2D'
      : message;
    return { renderer: createCanvas2DRenderer(canvas, { getRenderConfig, atlas, audio, getShowAudio }), notice };
  }
}
