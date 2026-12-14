// @ts-check
/**
 * Implementación Canvas 2D de la interfaz Renderer.
 * Los batches vienen en metros; la cámara define escala (pixelsPerMeter) y
 * centro (el jugador). Un solo canvas, dos lotes por frame: alcanza para este
 * paso y se reemplaza cuando el benchmark de render lo pida.
 */

/**
 * @typedef {import('../../core/src/types.js').Camera} Camera
 * @typedef {import('../../core/src/types.js').RectItem} RectItem
 * @typedef {import('../../core/src/types.js').CircleItem} CircleItem
 * @typedef {import('../../core/src/types.js').Renderer} Renderer
 */

/**
 * Ajusta el buffer al tamaño mostrado.
 * @param {HTMLCanvasElement} canvas
 */
function syncSize(canvas) {
  const w = canvas.clientWidth || canvas.width;
  const h = canvas.clientHeight || canvas.height;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLCanvasElement} canvas
 * @param {Camera} camera
 */
function beginFrame(ctx, canvas, camera) {
  syncSize(canvas);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = camera.backgroundColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const s = camera.pixelsPerMeter;
  ctx.setTransform(s, 0, 0, s, canvas.width / 2 - camera.xM * s, canvas.height / 2 - camera.yM * s);
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {RectItem[]} batch
 */
function drawRects(ctx, batch) {
  for (const r of batch) {
    ctx.fillStyle = r.color;
    ctx.fillRect(r.xM - r.wM / 2, r.yM - r.hM / 2, r.wM, r.hM);
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {CircleItem[]} batch
 */
function drawCircles(ctx, batch) {
  for (const c of batch) {
    ctx.fillStyle = c.color;
    ctx.beginPath();
    ctx.arc(c.xM, c.yM, c.rM, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 */
function endFrame(ctx) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {Renderer}
 */
export function createCanvas2DRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('sin contexto 2d en el canvas');
  return {
    begin: (camera) => beginFrame(ctx, canvas, camera),
    drawRects: (batch) => drawRects(ctx, batch),
    drawCircles: (batch) => drawCircles(ctx, batch),
    end: () => endFrame(ctx),
  };
}
