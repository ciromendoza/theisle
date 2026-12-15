// @ts-check
/**
 * Grilla de terreno: convierte las filas de map.json en un typed array de ids
 * de terreno y responde consultas por punto del mundo. Puro: sin DOM, sin
 * relojes, sin azar. Fuera del mapa todo es no caminable. Expone también el
 * despeje firmado a las celdas bloqueadas (para la colisión por ejes del
 * movimiento), un BFS de 4 vecinos (para la alcanzabilidad de las
 * validaciones) y un estado que reconstruye la grilla cuando map.json o
 * terrain.json cambian en caliente.
 */

/** @typedef {import('./curves.js').MapConfig} MapConfig */
/** @typedef {import('./curves.js').TerrainType} TerrainType */
/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {ReturnType<typeof createTerrainGrid>} TerrainGrid */

/**
 * @typedef {Object} TerrainGrid
 * @property {number} cols
 * @property {number} rows
 * @property {number} cellSizeM
 * @property {number[]} originM Esquina superior izquierda [x, y] en metros.
 * @property {Uint8Array} ids Id de terreno por celda (fila mayor).
 * @property {string[]} keys Carácter por id.
 * @property {TerrainType[]} types Tipo por id; el último es el pseudo-tipo desconocido.
 * @property {Float32Array} blocked [x0, y0] de cada celda no caminable, fila mayor.
 */

/**
 * Construye la grilla de un mapa. Los caracteres sin tipo propio quedan como
 * desconocidos: celda no caminable.
 * @param {MapConfig} map
 * @param {Record<string, TerrainType>} terrains
 * @returns {TerrainGrid}
 */
export function createTerrainGrid(map, terrains) {
  const keys = Object.keys(terrains);
  const types = keys.map((key) => terrains[key]);
  const unknownId = types.length;
  keys.push('?');
  types.push({ name: 'desconocido', color: '#000000', walkable: false, speedMultiplier: 1 });
  /** @type {Record<string, number>} */
  const idOf = {};
  keys.forEach((key, id) => { idOf[key] = id; });
  const cols = map.rows[0].length;
  const rows = map.rows.length;
  const ids = new Uint8Array(cols * rows);
  const blocked = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const id = idOf[map.rows[r][c]] ?? unknownId;
      ids[r * cols + c] = id;
      if (!types[id].walkable) blocked.push(c, r);
    }
  }
  return {
    cols, rows,
    cellSizeM: map.cellSizeM,
    originM: map.originM,
    ids, keys, types,
    blocked: Float32Array.from(blocked),
  };
}

/**
 * Despeje firmado del punto a un rectángulo: distancia si está afuera,
 * negativo hacia adentro (más adentro = menor).
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
function rectSd(x0, y0, x1, y1, x, y) {
  const dx = Math.max(x0 - x, 0, x - x1);
  const dy = Math.max(y0 - y, 0, y - y1);
  if (dx > 0 || dy > 0) return Math.hypot(dx, dy);
  return Math.max(x0 - x, x - x1, y0 - y, y - y1);
}

/**
 * Despeje firmado del punto al terreno no caminable: celdas bloqueadas y el
 * exterior del mapa. Positivo si el punto está en zona libre, 0 en la
 * frontera y negativo hacia adentro de lo bloqueado.
 * @param {TerrainGrid} grid
 * @param {number} xM
 * @param {number} yM
 * @returns {number}
 */
export function minClearance(grid, xM, yM) {
  const { cellSizeM, originM, cols, rows, blocked } = grid;
  const minX = originM[0];
  const minY = originM[1];
  let best = -rectSd(minX, minY, minX + cols * cellSizeM, minY + rows * cellSizeM, xM, yM);
  for (let i = 0; i < blocked.length; i += 2) {
    const x0 = minX + blocked[i] * cellSizeM;
    const y0 = minY + blocked[i + 1] * cellSizeM;
    const sd = rectSd(x0, y0, x0 + cellSizeM, y0 + cellSizeM, xM, yM);
    if (sd < best) best = sd;
  }
  return best;
}

/**
 * Índice de columna de la celda que contiene xM (puede quedar fuera de rango).
 * @param {TerrainGrid} grid
 * @param {number} xM
 * @returns {number}
 */
export function cellColAt(grid, xM) {
  return Math.floor((xM - grid.originM[0]) / grid.cellSizeM);
}

/**
 * Índice de fila de la celda que contiene yM (puede quedar fuera de rango).
 * @param {TerrainGrid} grid
 * @param {number} yM
 * @returns {number}
 */
export function cellRowAt(grid, yM) {
  return Math.floor((yM - grid.originM[1]) / grid.cellSizeM);
}

/**
 * Tipo de terreno de la celda que contiene el punto; undefined fuera del mapa.
 * @param {TerrainGrid} grid
 * @param {number} xM
 * @param {number} yM
 * @returns {TerrainType | undefined}
 */
export function terrainAt(grid, xM, yM) {
  const c = cellColAt(grid, xM);
  const r = cellRowAt(grid, yM);
  if (c < 0 || c >= grid.cols || r < 0 || r >= grid.rows) return undefined;
  return grid.types[grid.ids[r * grid.cols + c]];
}

/**
 * Si la celda del punto es caminable. Fuera del mapa: no caminable.
 * @param {TerrainGrid} grid
 * @param {number} xM
 * @param {number} yM
 * @returns {boolean}
 */
export function isWalkableAt(grid, xM, yM) {
  const type = terrainAt(grid, xM, yM);
  return type !== undefined && type.walkable;
}

/**
 * Multiplicador de velocidad de la celda del punto. Fuera del mapa: 1.
 * @param {TerrainGrid} grid
 * @param {number} xM
 * @param {number} yM
 * @returns {number}
 */
export function speedMultiplierAt(grid, xM, yM) {
  const type = terrainAt(grid, xM, yM);
  return type ? type.speedMultiplier : 1;
}

/**
 * Celdas caminables alcanzables desde (col, row) con adyacencia de 4 vecinos.
 * Devuelve un Uint8Array fila mayor con 1 en las alcanzables. Si la celda
 * inicial no es caminable, ninguna lo es.
 * @param {TerrainGrid} grid
 * @param {number} col
 * @param {number} row
 * @returns {Uint8Array}
 */
export function reachableCells(grid, col, row) {
  const seen = new Uint8Array(grid.cols * grid.rows);
  const start = row * grid.cols + col;
  if (col < 0 || col >= grid.cols || row < 0 || row >= grid.rows) return seen;
  if (!grid.types[grid.ids[start]].walkable) return seen;
  const queue = [start];
  seen[start] = 1;
  while (queue.length > 0) {
    const at = /** @type {number} */ (queue.shift());
    const c = at % grid.cols;
    const r = Math.floor(at / grid.cols);
    for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= grid.cols || nr < 0 || nr >= grid.rows) continue;
      const next = nr * grid.cols + nc;
      if (seen[next] || !grid.types[grid.ids[next]].walkable) continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  return seen;
}

/**
 * Estado de la grilla para el juego: reconstruye cuando cambia la referencia
 * de map o de terrain (hot reload); sin config devuelve null.
 * @param {() => GameConfigs} getGameConfigs
 * @returns {() => TerrainGrid | null}
 */
export function createTerrainState(getGameConfigs) {
  /** @type {MapConfig | undefined} */
  let mapRef;
  /** @type {Record<string, TerrainType> | undefined} */
  let terrainRef;
  /** @type {TerrainGrid | null} */
  let grid = null;
  return function terrainGrid() {
    const cfgs = getGameConfigs();
    if (cfgs.map !== mapRef || cfgs.terrain !== terrainRef) {
      mapRef = cfgs.map;
      terrainRef = cfgs.terrain;
      grid = cfgs.map && cfgs.terrain ? createTerrainGrid(cfgs.map, cfgs.terrain) : null;
    }
    return grid;
  };
}
