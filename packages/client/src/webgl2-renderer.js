// @ts-check
/**
 * Implementación WebGL2 de la interfaz Renderer: un programa de shaders y una
 * pasada por lote con instancing (quad unitario + drawArraysInstanced, 13
 * floats por instancia; si se llena maxInstancesPerBatch se vacía y se sigue).
 * Orden de dibujo = orden de llamadas. Mezcla SRC_ALPHA/ONE_MINUS_SRC_ALPHA con
 * alfa no premultiplicado, textura NEAREST sin mipmaps, fondo con clearColor =
 * backgroundColor y resolución interna = tamaño CSS × min(dpr, maxDpr).
 * Contexto perdido: preventDefault; restaurado: se recrea todo sin reiniciar.
 */

import { VERTEX_SOURCE, FRAGMENT_SOURCE, createProgram } from './shaders.js';
import { createInstanceBatch, INSTANCE_FLOATS } from './instance-batch.js';
import { rectToUv } from './atlas-uv.js';
import { attachListeners } from './listeners.js';
import { cappedDevicePixelRatio } from './renderer.js';

/** @typedef {import('../../core/src/types.js').Camera} Camera */
/** @typedef {import('../../core/src/types.js').RectItem} RectItem */
/** @typedef {import('../../core/src/types.js').CircleItem} CircleItem */
/** @typedef {import('./instance-batch.js').Instance} Instance */
/** @typedef {import('./instance-batch.js').InstanceBatch} InstanceBatch */
/** @typedef {import('./renderer.js').SpriteItem} SpriteItem */
/** @typedef {import('./renderer.js').RenderSettings} RenderSettings */
/** @typedef {import('./renderer.js').Atlas} Atlas */
/** @typedef {import('./renderer.js').Renderer} Renderer */

/** forma 0: quad con textura (el rect usa el texel blanco); 1: círculo. */
const SHAPE_QUAD = 0;
const SHAPE_CIRCLE = 1;

/**
 * @typedef {Object} GlState
 * @property {HTMLCanvasElement} canvas
 * @property {WebGL2RenderingContext} gl
 * @property {() => RenderSettings} getRenderConfig
 * @property {Atlas} atlas
 * @property {WebGLProgram | null} program
 * @property {WebGLVertexArrayObject | null} vao
 * @property {WebGLBuffer | null} instanceBuffer
 * @property {WebGLTexture | null} texture
 * @property {{ viewport: WebGLUniformLocation | null, camera: WebGLUniformLocation | null, ppm: WebGLUniformLocation | null, atlas: WebGLUniformLocation | null }} uniforms
 * @property {{ u0: number, v0: number, u1: number, v1: number }} whiteUv
 * @property {InstanceBatch | null} batch
 * @property {number} batchCapacity
 * @property {boolean} lost
 * @property {number} sprites
 * @property {number} drawCalls
 */

/**
 * Color CSS hex (#rgb o #rrggbb) a [r, g, b, a] en [0, 1]; si no se entiende, blanco.
 * @param {string} css
 * @returns {[number, number, number, number]}
 */
function parseColor(css) {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(css.trim());
  if (!m) return [1, 1, 1, 1];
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
function createAtlasTexture(gl, image) {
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
function createVao(gl, instanceBuffer) {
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

/**
 * (Re)crea programa, buffers, VAO, textura y mezcla: arranque y contextrestored.
 * @param {GlState} state
 */
function setupResources(state) {
  const gl = state.gl;
  const program = createProgram(gl, VERTEX_SOURCE, FRAGMENT_SOURCE);
  state.program = program;
  state.uniforms = {
    viewport: gl.getUniformLocation(program, 'uViewportPx'),
    camera: gl.getUniformLocation(program, 'uCameraM'),
    ppm: gl.getUniformLocation(program, 'uPpm'),
    atlas: gl.getUniformLocation(program, 'uAtlas'),
  };
  state.instanceBuffer = gl.createBuffer();
  if (!state.instanceBuffer) throw new Error('no se pudo crear el buffer de instancias');
  state.vao = createVao(gl, state.instanceBuffer);
  state.texture = createAtlasTexture(gl, state.atlas.image);
  gl.bindBuffer(gl.ARRAY_BUFFER, state.instanceBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, state.batch ? state.batch.data.byteLength : 0, gl.DYNAMIC_DRAW);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
}

/**
 * Crea o recrea el lote si cambió maxInstancesPerBatch (render.json en caliente).
 * @param {GlState} state
 */
function ensureBatch(state) {
  const capacity = state.getRenderConfig().maxInstancesPerBatch;
  if (state.batch && state.batchCapacity === capacity) return;
  state.batchCapacity = capacity;
  state.batch = createInstanceBatch({
    capacity,
    onFlush: (data, count) => flushInstances(state, data, count),
  });
  if (state.instanceBuffer) {
    state.gl.bindBuffer(state.gl.ARRAY_BUFFER, state.instanceBuffer);
    state.gl.bufferData(state.gl.ARRAY_BUFFER, state.batch.data.byteLength, state.gl.DYNAMIC_DRAW);
  }
}

/**
 * @param {GlState} state
 * @param {Camera} camera
 * @returns {number} píxeles/metro efectivos (píxeles del buffer)
 */
function syncViewport(state, camera) {
  const dpr = cappedDevicePixelRatio(state.getRenderConfig().maxDevicePixelRatio);
  const canvas = state.canvas;
  const w = Math.max(1, Math.round((canvas.clientWidth || canvas.width) * dpr));
  const h = Math.max(1, Math.round((canvas.clientHeight || canvas.height) * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  state.gl.viewport(0, 0, canvas.width, canvas.height);
  return camera.pixelsPerMeter * dpr;
}

/**
 * Empaqueta una caja sólida (rect) o un círculo con el texel blanco.
 * @param {GlState} state
 * @param {{ xM: number, yM: number, wM: number, hM: number }} box
 * @param {string} color
 * @param {number} shape
 */
function pushBox(state, box, color, shape) {
  const [r, g, b, a] = parseColor(color);
  const inst = /** @type {Instance} */ ({ ...box, ...state.whiteUv, r, g, b, a, shape });
  if (state.batch) state.batch.push(inst);
}

/**
 * @param {GlState} state
 * @param {Float32Array} data
 * @param {number} count
 */
function flushInstances(state, data, count) {
  const gl = state.gl;
  if (state.lost) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, state.instanceBuffer);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * INSTANCE_FLOATS);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  state.drawCalls += 1;
}

/**
 * @param {GlState} state
 * @param {Camera} camera
 */
function beginFrame(state, camera) {
  const gl = state.gl;
  state.sprites = 0;
  state.drawCalls = 0;
  ensureBatch(state);
  const ppm = syncViewport(state, camera);
  const [r, g, b] = parseColor(camera.backgroundColor);
  gl.clearColor(r, g, b, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  if (state.lost) return;
  gl.useProgram(state.program);
  gl.uniform2f(state.uniforms.viewport, state.canvas.width, state.canvas.height);
  gl.uniform2f(state.uniforms.camera, camera.xM, camera.yM);
  gl.uniform1f(state.uniforms.ppm, ppm);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, state.texture);
  gl.uniform1i(state.uniforms.atlas, 0);
  gl.bindVertexArray(state.vao);
}

/** @param {GlState} state @param {RectItem[]} batch */
function drawRectsOn(state, batch) {
  for (const r of batch) {
    pushBox(state, { xM: r.xM, yM: r.yM, wM: r.wM, hM: r.hM }, r.color, SHAPE_QUAD);
  }
}

/** @param {GlState} state @param {CircleItem[]} batch */
function drawCirclesOn(state, batch) {
  for (const c of batch) {
    pushBox(state, { xM: c.xM, yM: c.yM, wM: c.rM * 2, hM: c.rM * 2 }, c.color, SHAPE_CIRCLE);
  }
}

/** @param {GlState} state @param {SpriteItem[]} batch */
function drawSpritesOn(state, batch) {
  const size = state.atlas.size;
  for (const item of batch) {
    const rect = state.atlas.sprites[item.sprite];
    if (!rect) continue;
    const inst = /** @type {Instance} */ ({
      xM: item.xM, yM: item.yM, wM: item.wM, hM: item.hM,
      ...rectToUv(rect, size), r: 1, g: 1, b: 1, a: 1, shape: SHAPE_QUAD,
    });
    if (state.batch) state.batch.push(inst);
    state.sprites += 1;
  }
}

/** @param {GlState} state */
function endFrame(state) {
  if (state.batch) state.batch.flush();
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ getRenderConfig: () => RenderSettings, atlas: Atlas }} options
 * @returns {Renderer & { dispose: () => void }}
 */
export function createWebGL2Renderer(canvas, { getRenderConfig, atlas }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) throw new Error('WebGL2 no disponible');
  const white = atlas.sprites.white;
  if (!white) throw new Error('falta el sprite "white" en atlas.json');
  /** @type {GlState} */
  const state = {
    canvas, gl, getRenderConfig, atlas,
    program: null, vao: null, instanceBuffer: null, texture: null,
    uniforms: { viewport: null, camera: null, ppm: null, atlas: null },
    whiteUv: rectToUv(white, atlas.size),
    batch: null, batchCapacity: 0,
    lost: false, sprites: 0, drawCalls: 0,
  };
  ensureBatch(state);
  setupResources(state);
  const disposeListeners = attachListeners(canvas, {
    webglcontextlost: (event) => {
      event.preventDefault();
      state.lost = true;
    },
    webglcontextrestored: () => {
      state.lost = false;
      setupResources(state);
    },
  });
  return {
    begin: (camera) => beginFrame(state, camera),
    drawRects: (batch) => drawRectsOn(state, batch),
    drawCircles: (batch) => drawCirclesOn(state, batch),
    drawSprites: (batch) => drawSpritesOn(state, batch),
    end: () => endFrame(state),
    getStats: () => ({ renderer: 'webgl2', sprites: state.sprites, drawCalls: state.drawCalls }),
    dispose: disposeListeners,
  };
}
