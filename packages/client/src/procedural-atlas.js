// @ts-check
/**
 * Atlas procedural de prueba (data/atlas.json → source: "procedural"): un
 * canvas 2D con fondo configurable (también el color del sprite "white") y un
 * color sólido por sprite. Cada sprite se pinta en un bloque inflado gutterPx
 * píxeles: el gutter queda rellenado con la extensión del color del borde
 * (los sprites de prueba son sólidos, así el bloque inflado ES la extensión
 * del borde). Un atlas real (source: "image") necesita ese mismo gutter. El
 * fondo, los colores de prueba y el gutter salen de data/atlas.json.
 */

/** @typedef {import('./atlas-uv.js').AtlasRect} AtlasRect */

/**
 * @typedef {Object} AtlasConfig
 * @property {number} size Tamaño lateral en píxeles.
 * @property {string} background Color de fondo (también el sprite "white").
 * @property {string[]} probeColors Colores de prueba por orden de clave.
 * @property {number} gutterPx Gutter en píxeles alrededor de cada sprite.
 * @property {Record<string, AtlasRect>} sprites
 */

/**
 * Genera el atlas y devuelve la imagen con sus metadatos.
 * @param {AtlasConfig} config
 * @returns {{ image: HTMLCanvasElement, size: number, sprites: Record<string, AtlasRect> }}
 */
export function createProceduralAtlas(config) {
  const canvas = document.createElement('canvas');
  canvas.width = config.size;
  canvas.height = config.size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('sin contexto 2d para el atlas procedural');
  ctx.fillStyle = config.background;
  ctx.fillRect(0, 0, config.size, config.size);
  const names = Object.keys(config.sprites).filter((name) => name !== 'white');
  names.forEach((name, i) => {
    const r = config.sprites[name];
    ctx.fillStyle = config.probeColors[i % config.probeColors.length];
    const g = config.gutterPx;
    ctx.fillRect(r.x - g, r.y - g, r.w + 2 * g, r.h + 2 * g);
    ctx.fillRect(r.x, r.y, r.w, r.h);
  });
  return { image: canvas, size: config.size, sprites: config.sprites };
}
