// @ts-check
/**
 * Grilla de terreno: parseo de filas a typed array de ids, consulta de celda
 * por punto del mundo (bordes de celda incluidos), fuera del mapa no
 * caminable con multiplicador 1, mapa rectangular válido, BFS de
 * alcanzabilidad y reconstrucción de la grilla al recargar el mapa en caliente.
 */
import test from 'node:test';
import assert from 'node:assert';
import {
  createTerrainGrid,
  createTerrainState,
  terrainAt,
  isWalkableAt,
  speedMultiplierAt,
  minClearance,
  reachableCells,
  cellColAt,
  cellRowAt,
} from '../src/terrain-grid.js';

/** Tipos de terreno de prueba. */
const TERRAINS = {
  '.': { name: 'pasto', color: '#4ade80', walkable: true, speedMultiplier: 1 },
  ',': { name: 'tierra', color: '#8a6f4d', walkable: true, speedMultiplier: 1 },
  m: { name: 'barro', color: '#7a5c3e', walkable: true, speedMultiplier: 0.6 },
  '#': { name: 'roca', color: '#666666', walkable: false, speedMultiplier: 1 },
};

/**
 * Mapa rectangular de prueba (5 columnas × 3 filas, celdas de 4 m, origen en
 * [0, 0]): fila 1 con roca en las columnas 1 y 3 y barro en la 2.
 * @returns {import('../src/curves.js').MapConfig}
 */
function testMap() {
  return { cellSizeM: 4, originM: [0, 0], rows: ['.....', '.#m#.', '.....'] };
}

test('parseo: ids por celda y consultas por punto, con bordes de celda', () => {
  const grid = createTerrainGrid(testMap(), TERRAINS);
  assert.strictEqual(grid.cols, 5, 'mapa rectangular: 5 columnas');
  assert.strictEqual(grid.rows, 3, '3 filas');
  assert.strictEqual(grid.ids.length, 15);
  assert.strictEqual(terrainAt(grid, 2, 2)?.name, 'pasto');
  assert.strictEqual(terrainAt(grid, 6, 6)?.name, 'roca');
  assert.strictEqual(terrainAt(grid, 10, 6)?.name, 'barro');
  assert.strictEqual(terrainAt(grid, 2, 10)?.name, 'pasto');
  // el borde exacto de celda cae en la celda que empieza ahí
  assert.strictEqual(terrainAt(grid, 4, 6)?.name, 'roca', 'x = 4 es la columna 1');
  assert.strictEqual(terrainAt(grid, 3.999, 6)?.name, 'pasto', 'x < 4 sigue en la columna 0');
  assert.strictEqual(terrainAt(grid, 6, 4)?.name, 'roca', 'y = 4 es la fila 1');
});

test('fuera del mapa: no caminable, sin tipo y multiplicador 1', () => {
  const grid = createTerrainGrid(testMap(), TERRAINS);
  for (const [x, y] of [[-0.1, 2], [2, -0.1], [20, 2], [2, 12], [100, 100]]) {
    assert.strictEqual(terrainAt(grid, x, y), undefined, `sin tipo en (${x}, ${y})`);
    assert.strictEqual(isWalkableAt(grid, x, y), false, `no caminable en (${x}, ${y})`);
    assert.strictEqual(speedMultiplierAt(grid, x, y), 1, `multiplicador 1 en (${x}, ${y})`);
  }
  assert.strictEqual(isWalkableAt(grid, 6, 6), false, 'roca no caminable');
  assert.strictEqual(speedMultiplierAt(grid, 10, 6), 0.6, 'barro × 0.6');
  assert.strictEqual(speedMultiplierAt(grid, 2, 2), 1, 'pasto × 1');
});

test('despeje firmado: positivo en zona libre, negativo dentro de lo bloqueado', () => {
  const grid = createTerrainGrid(testMap(), TERRAINS);
  assert.strictEqual(minClearance(grid, 2, 2), 2, 'centro de celda libre: al borde más cercano');
  assert.strictEqual(minClearance(grid, 6, 6), -2, 'centro de celda bloqueada');
  assert.strictEqual(minClearance(grid, -1, 2), -1, 'fuera del mapa');
});

test('alcanzabilidad: BFS de 4 vecinos sobre celdas caminables', () => {
  const grid = createTerrainGrid(testMap(), TERRAINS);
  const seen = reachableCells(grid, 0, 0);
  let count = 0;
  for (const v of seen) count += v;
  assert.strictEqual(count, 13, 'todas las caminables menos las dos rocas');
  assert.strictEqual(seen[1 * 5 + 2], 1, 'el barro se alcanza');
  assert.strictEqual(seen[1 * 5 + 1], 0, 'la roca no');
  const none = reachableCells(grid, 1, 1);
  assert.strictEqual(none[1 * 5 + 1], 0, 'desde una roca no se alcanza nada');
});

test('recarga: al cambiar el mapa en caliente se reconstruye la grilla', () => {
  const cfgs = { map: testMap(), terrain: TERRAINS };
  const state = createTerrainState(() => cfgs);
  const first = state();
  assert.strictEqual(first?.types[first.ids[1 * 5 + 2]].name, 'barro');
  cfgs.map = { cellSizeM: 4, originM: [0, 0], rows: ['.....', '.....', '.....'] };
  const second = state();
  assert.notStrictEqual(second, first, 'grilla nueva');
  assert.strictEqual(second?.types[second.ids[1 * 5 + 2]].name, 'pasto', 'con el nuevo mapa');
  assert.strictEqual(state(), second, 'sin cambios: misma grilla');
});
