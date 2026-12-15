// @ts-check
/**
 * Culling del terreno: para una cámara y un viewport dados, el conjunto de
 * celdas dibujadas es exactamente el esperado (rango recortado a la grilla),
 * y con la cámara afuera no se dibuja nada.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createTerrainGrid } from '../../sim/src/index.js';
import { visibleCellRange } from '../src/scene.js';

/** Terreno de prueba. */
const TERRAINS = {
  '.': { name: 'pasto', color: '#4ade80', walkable: true, speedMultiplier: 1 },
};

/**
 * Grilla de prueba: 8 × 8 celdas de 4 m con origen en [0, 0] (mundo [0, 32)).
 * @returns {ReturnType<typeof createTerrainGrid>}
 */
function testGrid() {
  return createTerrainGrid(
    { cellSizeM: 4, originM: [0, 0], rows: Array.from({ length: 8 }, () => '........') },
    TERRAINS,
  );
}

/**
 * @param {{ col0: number, col1: number, row0: number, row1: number }} range
 * @returns {Array<[number, number]>}
 */
function cellsOf(range) {
  /** @type {Array<[number, number]>} */
  const out = [];
  for (let r = range.row0; r <= range.row1; r += 1) {
    for (let c = range.col0; c <= range.col1; c += 1) out.push([c, r]);
  }
  return out;
}

test('el rango visible es exactamente las celdas que se cruzan con el viewport', () => {
  const grid = testGrid();
  // cámara en (7, 5), 16 px/m, viewport 64×48 px → vista x [5, 9], y [3.5, 6.5]
  const range = visibleCellRange(
    grid,
    { xM: 7, yM: 5, pixelsPerMeter: 16, backgroundColor: '#000' },
    { widthPx: 64, heightPx: 48 },
  );
  assert.deepStrictEqual(range, { col0: 1, col1: 2, row0: 0, row1: 1 });
  assert.deepStrictEqual(cellsOf(range), [[1, 0], [2, 0], [1, 1], [2, 1]], 'conjunto exacto');
});

test('el rango se recorta a la grilla y con la cámara afuera no dibuja nada', () => {
  const grid = testGrid();
  const whole = visibleCellRange(
    grid,
    { xM: 16, yM: 16, pixelsPerMeter: 4, backgroundColor: '#000' },
    { widthPx: 512, heightPx: 512 },
  );
  assert.deepStrictEqual(whole, { col0: 0, col1: 7, row0: 0, row1: 7 }, 'toda la grilla');
  const outside = visibleCellRange(
    grid,
    { xM: -50, yM: -50, pixelsPerMeter: 16, backgroundColor: '#000' },
    { widthPx: 64, heightPx: 64 },
  );
  assert.strictEqual(cellsOf(outside).length, 0, 'sin celdas visibles');
});
