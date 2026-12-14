// @ts-check
/**
 * Atlas procedural de prueba (data/atlas.json → source: "procedural"): un
 * canvas 2D con fondo blanco, el bloque blanco reservado ("white") y un color
 * sólido por sprite. Cada sprite se pinta en un bloque inflado 2 px: el gutter
 * de 2 px queda rellenado con la extensión del color del borde (los sprites de
 * prueba son sólidos, así el bloque inflado ES la extensión del borde). Un
 * atlas real (source: "image") necesita ese mismo gutter de 2 px. Los colores
 * son constantes de prueba del generador: el esquema del atlas no tiene campo
 * color (arte real = imagen propia).
 */

/** @typedef {import('./atlas-uv.js').AtlasRect} AtlasRect */

/**
 * @typedef {Object} AtlasConfig
 * @property {number} size Tamaño lateral en píxeles.
 * @property {Record<string, AtlasRect>} sprites
 */

/** Colores de prueba por orden de clave (salvo "white", que es el fondo). */
const PROBE_COLORS = ['#e0574f', '#4f81e0', '#57b95c'];

/** Gutter alrededor de cada sprite, en píxeles. */
const GUTTER_PX = 2;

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
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, config.size, config.size);
  const names = Object.keys(config.sprites).filter((name) => name !== 'white');
  names.forEach((name, i) => {
    const r = config.sprites[name];
    ctx.fillStyle = PROBE_COLORS[i % PROBE_COLORS.length];
    const g = GUTTER_PX;
    ctx.fillRect(r.x - g, r.y - g, r.w + 2 * g, r.h + 2 * g);
    ctx.fillRect(r.x, r.y, r.w, r.h);
  });
  return { image: canvas, size: config.size, sprites: config.sprites };
}
