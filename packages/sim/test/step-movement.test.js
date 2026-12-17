// @ts-check
/**
 * stepEntityMovement: MISMOS resultados que el sistema de movimiento actual
 * (que la usa por entidad). Casos: caminar, correr (y correr con canRun=0),
 * barro (multiplicador de terreno), colisión con pared (deslizamiento),
 * sentado (movimiento cero), muerto (movimiento cero) y la fidelidad f32
 * (Math.fround) del almacén del servidor.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import {
  createTerrainGrid,
  createMovementSystem,
  createSpeciesRegistry,
  spawnDino,
  componentsOf,
  statAt,
  stepEntityMovement,
} from '../src/index.js';

const TERRAINS = {
  '.': { name: 'pasto', color: '#4ade80', walkable: true, speedMultiplier: 1 },
  m: { name: 'barro', color: '#7a5c3e', walkable: true, speedMultiplier: 0.6 },
  '#': { name: 'roca', color: '#666666', walkable: false, speedMultiplier: 1 },
};

/** Mapa 6 × 5 de celdas de 4 m: pared en la columna 3, barro en (1, 3). */
function testMap() {
  return {
    cellSizeM: 4,
    originM: [0, 0],
    rows: ['...#..', '...#..', '...#..', '.m.#..', '...#..'],
  };
}

const SPECIES = /** @type {import('../src/curves.js').SpeciesConfig} */ ({
  diet: 'carnivore',
  stages: [{ name: 'adulto', fromGrowth: 0 }],
  growth: { timeToAdultSec: 60 },
  stats: {
    health: { min: 10, max: 10 }, stamina: { min: 10, max: 10 },
    speedWalk: { min: 2, max: 2 }, speedRun: { min: 4, max: 4 },
    mass: { min: 1, max: 1 }, sizeM: { min: 2, max: 4 }, biteDamage: { min: 2, max: 8 },
  },
  metabolism: {
    hungerCapacity: { min: 100, max: 100 }, thirstCapacity: { min: 100, max: 100 },
    hungerDrainPerSec: { min: 1, max: 1 }, thirstDrainPerSec: { min: 1, max: 1 },
  },
  color: '#4fd1c5',
});

const CFG = {
  species: { carn: SPECIES },
  curves: { curves: {} },
  sim: { tickHz: 20, maxStepsPerFrame: 5 },
};

/**
 * Corre el sistema (por entidad) y la función pura sobre el MISMO caso y
 * devuelve las posiciones para compararlas de forma EXACTA.
 * @param {{ x: number, y: number, growth?: number, ix: number, iy: number, run?: boolean, canRun?: number, isSitting?: number, isDead?: number, dt?: number }} c
 */
function runBoth(c) {
  const grid = createTerrainGrid(testMap(), TERRAINS);
  const world = createWorld({ capacity: 2 });
  const id = world.createEntity();
  spawnDino(world, id, {
    registry: createSpeciesRegistry(), name: 'carn',
    startGrowth: c.growth ?? 0, species: SPECIES, curves: {},
  });
  const comps = componentsOf(world);
  const i = id * 2;
  comps.pos[i] = c.x;
  comps.pos[i + 1] = c.y;
  comps.growth[id] = c.growth ?? 0;
  comps.intent[i] = c.ix;
  comps.intent[i + 1] = c.iy;
  comps.intentRun[id] = c.run ? 1 : 0;
  comps.canRun[id] = c.canRun === undefined ? 1 : c.canRun;
  comps.isSitting[id] = c.isSitting ?? 0;
  comps.isDead[id] = c.isDead ?? 0;
  const dt = c.dt ?? 0.05;
  createMovementSystem(() => CFG, () => grid)(world, dt);
  const growth = c.growth ?? 0;
  const state = {
    x: Math.fround(c.x), y: Math.fround(c.y),
    sizeM: statAt(SPECIES.stats.sizeM, growth, {}),
    speedWalk: statAt(SPECIES.stats.speedWalk, growth, {}),
    speedRun: statAt(SPECIES.stats.speedRun, growth, {}),
    canRun: comps.canRun[id], isSitting: c.isSitting ?? 0, isDead: c.isDead ?? 0,
  };
  stepEntityMovement(
    state,
    { x: c.ix, y: c.iy, run: c.run === true },
    { maxIntentLength: 1 },
    grid,
    dt,
  );
  return { system: [comps.pos[i], comps.pos[i + 1]], fn: [state.x, state.y] };
}

test('caminar y correr: la función da el MISMO resultado que el sistema', () => {
  const walk = runBoth({ x: 2, y: 2, ix: 1, iy: 0 });
  assert.deepStrictEqual(walk.fn, walk.system, 'caminar');
  assert.strictEqual(walk.system[0], Math.fround(2 + 2 * 0.05));
  const run = runBoth({ x: 2, y: 2, ix: 1, iy: 0, run: true });
  assert.deepStrictEqual(run.fn, run.system, 'correr');
  assert.strictEqual(run.system[0], Math.fround(2 + 4 * 0.05));
  const tired = runBoth({ x: 2, y: 2, ix: 1, iy: 0, run: true, canRun: 0 });
  assert.deepStrictEqual(tired.fn, tired.system, 'run con canRun=0 camina');
  assert.strictEqual(tired.system[0], Math.fround(2 + 2 * 0.05));
});

test('barro: el multiplicador del terreno aplica igual en función y sistema', () => {
  // celda (1, 3) es barro (x 4..8, y 12..16)
  const mud = runBoth({ x: 6, y: 14, ix: 1, iy: 0 });
  assert.deepStrictEqual(mud.fn, mud.system);
  assert.strictEqual(mud.system[0], Math.fround(6 + 2 * 0.6 * 0.05), 'velocidad × 0.6');
});

test('colisión: la x frena contra la pared y la y desliza igual en ambos', () => {
  const slide = runBoth({ x: 11, y: 2, ix: 1, iy: 1 });
  assert.deepStrictEqual(slide.fn, slide.system);
  assert.strictEqual(slide.system[0], 11, 'x no avanza');
  assert.strictEqual(slide.system[1], Math.fround(2 + 2 * 0.05), 'y desliza a velocidad plena');
});

test('sentado y muerto: movimiento cero en función y sistema', () => {
  const sitting = runBoth({ x: 2, y: 2, ix: 1, iy: 0, isSitting: 1 });
  assert.deepStrictEqual(sitting.fn, sitting.system);
  assert.strictEqual(sitting.system[0], 2);
  const dead = runBoth({ x: 2, y: 2, ix: 1, iy: 0, isDead: 1 });
  assert.deepStrictEqual(dead.fn, dead.system);
  assert.strictEqual(dead.system[0], 2);
});

test('la posición mutada queda en f32 (el almacén del servidor)', () => {
  // 2 + 2 * 0.05 = 2.1: la f32 más cercana es 2.0999999046325684
  const walk = runBoth({ x: 2, y: 2, ix: 1, iy: 0 });
  assert.strictEqual(walk.fn[0], Math.fround(2.1));
  assert.strictEqual(walk.fn[0], walk.system[0], 'el sistema guarda en Float32Array');
});
