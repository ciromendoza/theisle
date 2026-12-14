// @ts-check
/**
 * Interfaz Renderer: contrato entre la escena y la implementación de dibujo.
 * begin(camera) → drawRects(batch) → drawCircles(batch) → end().
 * Los tipos viven en core/src/types.js y las unidades son metros.
 */

/**
 * @typedef {import('../../core/src/types.js').Camera} Camera
 * @typedef {import('../../core/src/types.js').RectItem} RectItem
 * @typedef {import('../../core/src/types.js').CircleItem} CircleItem
 * @typedef {import('../../core/src/types.js').Renderer} Renderer
 */

/**
 * Falla temprano si el objeto no implementa la interfaz Renderer.
 * @param {any} renderer
 * @returns {void}
 */
export function assertRenderer(renderer) {
  for (const method of ['begin', 'drawRects', 'drawCircles', 'end']) {
    if (typeof renderer?.[method] !== 'function') {
      throw new Error(`el renderer no implementa ${method}()`);
    }
  }
}
