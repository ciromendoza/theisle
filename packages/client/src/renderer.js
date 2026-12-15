// @ts-check
/**
 * Interfaz Renderer: contrato entre la escena y la implementación de dibujo.
 * begin(camera) → drawRects(batch) → drawCircles(batch) → drawSprites(batch) →
 * end(); getStats() informa renderer activo, sprites y draw calls del frame.
 * Los tipos base viven en core/src/types.js (Camera, RectItem, CircleItem) y
 * acá se agregan los nuevos (SpriteItem, RenderStats, RenderSettings, Atlas):
 * packages/core no se modifica, así su typedef Renderer queda como base parcial.
 * Unidades: metros para posiciones/tamaños; píxeles para el atlas.
 */

/** @typedef {import('../../core/src/types.js').Camera} Camera */
/** @typedef {import('../../core/src/types.js').RectItem} RectItem */
/** @typedef {import('../../core/src/types.js').CircleItem} CircleItem */
/** @typedef {import('./atlas-uv.js').AtlasRect} AtlasRect */

/**
 * @typedef {Object} SpriteItem
 * @property {number} xM Centro x en metros.
 * @property {number} yM Centro y en metros.
 * @property {number} wM Ancho en metros.
 * @property {number} hM Alto en metros.
 * @property {string} sprite Nombre del sprite en atlas.json.
 */

/**
 * @typedef {Object} RenderStats
 * @property {string} renderer Id del renderer activo ("webgl2" | "canvas2d").
 * @property {number} sprites Sprites dibujados en el frame.
 * @property {number} drawCalls Envíos de dibujo en el frame.
 */

/**
 * Config de render.json con los campos nuevos (core no se modifica).
 * @typedef {Object} RenderSettings
 * @property {number} version
 * @property {number} pixelsPerMeter Píxeles CSS por metro.
 * @property {string} backgroundColor
 * @property {string} beaconColor
 * @property {number} beaconRadiusM
 * @property {string} renderer "webgl2" | "canvas2d".
 * @property {number} maxDevicePixelRatio
 * @property {number} maxInstancesPerBatch
 * @property {{ lowRatio: number }} [hud] Umbral de tinte del HUD (data/render.json).
 * @property {number} [depletedNodeAlpha] Alfa de un nodo de comida agotado.
 * @property {number} [sittingScale] Escala vertical del dino sentado (data/render.json).
 * @property {{ sprite: string, posM: number[] }} testSprite Andamiaje provisorio.
 */

/**
 * Atlas listo para dibujar (imagen + rects en píxeles).
 * @typedef {Object} Atlas
 * @property {CanvasImageSource} image
 * @property {number} size
 * @property {Record<string, AtlasRect>} sprites
 */

/**
 * @typedef {Object} Renderer
 * @property {(camera: Camera) => void} begin Prepara el frame, coloca la cámara y limpia con el fondo.
 * @property {(batch: RectItem[]) => void} drawRects Dibuja un lote de rectángulos.
 * @property {(batch: CircleItem[]) => void} drawCircles Dibuja un lote de círculos.
 * @property {(batch: SpriteItem[]) => void} drawSprites Dibuja un lote de sprites del atlas.
 * @property {() => void} end Presenta el frame.
 * @property {() => { widthPx: number, heightPx: number }} getViewport Tamaño del canvas en píxeles CSS (para el culling).
 * @property {() => RenderStats} getStats Estadísticas del último frame.
 */

/**
 * devicePixelRatio efectivo: min(dpr, maxDevicePixelRatio de render.json).
 * @param {number} maxDevicePixelRatio
 * @returns {number}
 */
export function cappedDevicePixelRatio(maxDevicePixelRatio) {
  return Math.min(globalThis.devicePixelRatio || 1, maxDevicePixelRatio);
}

/**
 * Falla temprano si el objeto no implementa la interfaz Renderer.
 * @param {any} renderer
 * @returns {void}
 */
export function assertRenderer(renderer) {
  for (const method of ['begin', 'drawRects', 'drawCircles', 'drawSprites', 'end', 'getViewport', 'getStats']) {
    if (typeof renderer?.[method] !== 'function') {
      throw new Error(`el renderer no implementa ${method}()`);
    }
  }
}
