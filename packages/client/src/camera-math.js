// @ts-check
/**
 * Transformación mundo -> pantalla -> clip con la cámara, sin matrices ni
 * librerías de matemática. Lógica pura, testeable en Node. La misma fórmula se
 * replica literalmente en el vertex shader (no se puede ejecutar GLSL en Node):
 *   screen = (worldM - camM) * ppm + viewport / 2   (y hacia abajo)
 *   clipX  = screenX / viewportW * 2 - 1
 *   clipY  = 1 - screenY / viewportH * 2
 * El pixelsPerMeter debe estar en la misma unidad de píxeles que el viewport
 * (cada renderer escala render.json por devicePixelRatio antes de llamar acá).
 */

/**
 * @typedef {Object} CameraView
 * @property {number} xM Centro de la cámara en metros.
 * @property {number} yM Centro de la cámara en metros.
 * @property {number} pixelsPerMeter Píxeles por metro (misma unidad que viewport).
 */

/**
 * @typedef {Object} Viewport
 * @property {number} widthPx
 * @property {number} heightPx
 */

/**
 * @typedef {Object} ClipPoint
 * @property {number} x Coordenada clip en [-1, 1] (x derecha).
 * @property {number} y Coordenada clip en [-1, 1] (y arriba).
 */

/**
 * Punto del mundo (metros) a coordenadas clip.
 * @param {number} xM
 * @param {number} yM
 * @param {CameraView} camera
 * @param {Viewport} viewport
 * @returns {ClipPoint}
 */
export function worldToClip(xM, yM, camera, viewport) {
  const screenX = (xM - camera.xM) * camera.pixelsPerMeter + viewport.widthPx / 2;
  const screenY = (yM - camera.yM) * camera.pixelsPerMeter + viewport.heightPx / 2;
  return {
    x: (screenX / viewport.widthPx) * 2 - 1,
    y: 1 - (screenY / viewport.heightPx) * 2,
  };
}

/**
 * Valores de los uniforms de cámara del shader (viewport, cámara y escala).
 * @param {CameraView} camera
 * @param {Viewport} viewport
 * @returns {{ viewportW: number, viewportH: number, camXM: number, camYM: number, ppm: number }}
 */
export function cameraUniforms(camera, viewport) {
  return {
    viewportW: viewport.widthPx,
    viewportH: viewport.heightPx,
    camXM: camera.xM,
    camYM: camera.yM,
    ppm: camera.pixelsPerMeter,
  };
}
