// @ts-check
/**
 * UV de un sprite del atlas: fracciones exactas del tamaño del atlas.
 * Los UV son los bordes exactos del rectángulo (sin inset): el gutter de 2 px
 * del atlas (extensión del color del borde) evita el bleeding con NEAREST.
 * Lógica pura, sin WebGL ni DOM.
 */

/**
 * @typedef {Object} AtlasRect
 * @property {number} x Esquina superior izquierda en píxeles del atlas.
 * @property {number} y
 * @property {number} w Ancho en píxeles.
 * @property {number} h Alto en píxeles.
 */

/**
 * @typedef {Object} UvRect
 * @property {number} u0
 * @property {number} v0
 * @property {number} u1
 * @property {number} v1
 */

/**
 * Convierte un rectángulo del atlas a UVs. v crece hacia abajo (convención de
 * canvas: el upload de textura NO se voltea).
 * @param {AtlasRect} rect
 * @param {number} size Tamaño lateral del atlas en píxeles.
 * @returns {UvRect}
 */
export function rectToUv(rect, size) {
  return {
    u0: rect.x / size,
    v0: rect.y / size,
    u1: (rect.x + rect.w) / size,
    v1: (rect.y + rect.h) / size,
  };
}
