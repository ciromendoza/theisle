// @ts-check
/**
 * Recursos WebGL2 compartidos por el renderer: textura del atlas (NEAREST,
 * sin flip), VAO del quad unitario con los atributos por instancia y color
 * CSS hex a rgba en [0, 1]. Extraído de webgl2-renderer.js sin cambios de
 * comportamiento.
 */

import { INSTANCE_FLOATS } from './instance-batch.js';

/** @typedef {import('./renderer.js').Atlas} Atlas */

/**
 * Color CSS (#rgb, #rrggbb, rgb() o rgba()) a [r, g, b, a] en [0, 1]; si no se
 * entiende, blanco. rgba() da el soporte de alfa de los lotes (p. ej. el
 * tinte de día/noche y depletedNodeAlpha) en WebGL2.
 * @param {string} css
 * @returns {[number, number, number, number]}
 */
export function parseColor(css) {
  const text = css.trim();
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(text);
  if (!m) {
    const a = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*(?:,\s*([0-9.]+)\s*)?\)$/.exec(text);
    if (!a) return [1, 1, 1, 1];
    return [
      Math.min(1, Number(a[1]) / 255),
      Math.min(1, Number(a[2]) / 255),
      Math.min(1, Number(a[3]) / 255),
      a[4] === undefined ? 1 : Math.min(1, Number(a[4])),
    ];
  }
  let hex = m[1];
  if (hex.length === 3) hex = `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
  return [
    parseInt(hex.slice(0, 2), 16) / 255,
    parseInt(hex.slice(2, 4), 16) / 255,
    parseInt(hex.slice(4, 6), 16) / 255,
    1,
  ];
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {CanvasImageSource} image
 * @returns {WebGLTexture}
 */
export function createAtlasTexture(gl, image) {
  const texture = gl.createTexture();
  if (!texture) throw new Error('no se pudo crear la textura del atlas');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {WebGLBuffer} instanceBuffer
 * @returns {WebGLVertexArrayObject}
 */
export function createVao(gl, instanceBuffer) {
  const vao = gl.createVertexArray();
  const quad = gl.createBuffer();
  if (!vao || !quad) throw new Error('no se pudo crear el VAO');
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
  const stride = INSTANCE_FLOATS * 4;
  /** @type {Array<[number, number, number]>} */
  const attrs = [[1, 2, 0], [2, 2, 8], [3, 4, 16], [4, 4, 32], [5, 1, 48]];
  for (const [loc, size, offset] of attrs) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    gl.vertexAttribDivisor(loc, 1);
  }
  gl.bindVertexArray(null);
  return vao;
}
