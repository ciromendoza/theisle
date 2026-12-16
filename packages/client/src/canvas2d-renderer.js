// @ts-check
/**
 * Implementación Canvas 2D de la interfaz Renderer. Los batches vienen en
 * metros; la cámara define escala y centro. La resolución interna del canvas
 * es tamaño CSS × min(devicePixelRatio, maxDevicePixelRatio), igual que
 * WebGL2, y pixelsPerMeter (píxeles CSS) se escala por ese factor. drawSprites
 * usa drawImage desde el atlas. getStats cuenta primitivas dibujadas como
 * draw calls y los sprites del frame.
 */

import { cappedDevicePixelRatio } from './renderer.js';

/** @typedef {import('../../core/src/types.js').Camera} Camera */
/** @typedef {import('../../core/src/types.js').RectItem} RectItem */
/** @typedef {import('../../core/src/types.js').CircleItem} CircleItem */
/** @typedef {import('./renderer.js').SpriteItem} SpriteItem */
/** @typedef {import('./renderer.js').RenderStats} RenderStats */
/** @typedef {import('./renderer.js').RenderSettings} RenderSettings */
/** @typedef {import('./renderer.js').Atlas} Atlas */
/** @typedef {import('./renderer.js').Renderer} Renderer */

/**
 * Ajusta el buffer al tamaño mostrado escalado por el DPR efectivo.
 * @param {HTMLCanvasElement} canvas
 * @param {number} dpr
 */
function syncSize(canvas, dpr) {
  const w = Math.max(1, Math.round((canvas.clientWidth || canvas.width) * dpr));
  const h = Math.max(1, Math.round((canvas.clientHeight || canvas.height) * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLCanvasElement} canvas
 * @param {Camera} camera
 * @param {number} dpr
 */
function beginFrame(ctx, canvas, camera, dpr) {
  syncSize(canvas, dpr);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = camera.backgroundColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const s = camera.pixelsPerMeter * dpr;
  ctx.setTransform(s, 0, 0, s, canvas.width / 2 - camera.xM * s, canvas.height / 2 - camera.yM * s);
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {RectItem[]} batch
 * @param {{ drawCalls: number }} frame
 */
function drawRectsOn(ctx, batch, frame) {
  for (const r of batch) {
    ctx.fillStyle = r.color;
    ctx.fillRect(r.xM - r.wM / 2, r.yM - r.hM / 2, r.wM, r.hM);
    frame.drawCalls += 1;
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {CircleItem[]} batch
 * @param {{ drawCalls: number }} frame
 */
function drawCirclesOn(ctx, batch, frame) {
  for (const c of batch) {
    ctx.fillStyle = c.color;
    ctx.beginPath();
    ctx.arc(c.xM, c.yM, c.rM, 0, Math.PI * 2);
    ctx.fill();
    frame.drawCalls += 1;
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {SpriteItem[]} batch
 * @param {Atlas} atlas
 * @param {{ sprites: number, drawCalls: number }} frame
 */
function drawSpritesOn(ctx, batch, atlas, frame) {
  for (const item of batch) {
    const rect = atlas.sprites[item.sprite];
    if (!rect) continue;
    ctx.drawImage(
      atlas.image,
      rect.x, rect.y, rect.w, rect.h,
      item.xM - item.wM / 2, item.yM - item.hM / 2, item.wM, item.hM,
    );
    frame.sprites += 1;
    frame.drawCalls += 1;
  }
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ getRenderConfig: () => RenderSettings, atlas: Atlas, audio: { onFrame: () => void }, getShowAudio: () => boolean }} options
 * @returns {Renderer}
 */
export function createCanvas2DRenderer(canvas, { getRenderConfig, atlas, audio, getShowAudio }) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('sin contexto 2d en el canvas');
  /** @type {{ sprites: number, drawCalls: number }} */
  const frame = { sprites: 0, drawCalls: 0 };
  return {
    begin(camera) {
      // Audio SIEMPRE activo: crear el AudioContext y bombear onFrame cada
      // frame, en ambos visores (showAudio de data/client.json).
      if (getShowAudio()) audio.onFrame();
      frame.sprites = 0;
      frame.drawCalls = 0;
      beginFrame(ctx, canvas, camera, cappedDevicePixelRatio(getRenderConfig().maxDevicePixelRatio));
    },
    drawRects: (batch) => drawRectsOn(ctx, batch, frame),
    drawCircles: (batch) => drawCirclesOn(ctx, batch, frame),
    drawSprites: (batch) => drawSpritesOn(ctx, batch, atlas, frame),
    end: () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    },
    getViewport: () => ({
      widthPx: canvas.clientWidth || canvas.width,
      heightPx: canvas.clientHeight || canvas.height,
    }),
    getStats: () => ({ renderer: 'canvas2d', sprites: frame.sprites, drawCalls: frame.drawCalls }),
  };
}
