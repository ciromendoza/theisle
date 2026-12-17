// @ts-check
/**
 * Movimiento con terreno: la colisión por ejes frena contra paredes, se
 * desliza por ellas, respeta esquinas y el borde del mapa, y con la regla de
 * escape el dino que ya se superpone puede salir sin meterse más adentro (al
 * crecer pegado a una pared o al quedar dentro de una celda bloqueada por una
 * recarga). La velocidad efectiva multiplica por el terreno bajo el centro
 * (barro × 0.6, pasto × 1) con caminar y correr. Determinismo: misma entrada,
 * mismo estado final.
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
} from '../src/index.js';

/** Terreno de prueba: roca '#' y barro 'm'. */
const TERRAINS = {
  '.': { name: 'pasto', color: '#4ade80', walkable: true, speedMultiplier: 1 },
  m: { name: 'barro', color: '#7a5c3e', walkable: true, speedMultiplier: 0.6 },
  '#': { name: 'roca', color: '#666666', walkable: false, speedMultiplier: 1 },
};

/**
 * Mapa de prueba (6 × 5 celdas de 4 m, origen [0, 0]): pared de roca en la
 * columna 3 (cara en x = 12) y barro en la celda (1, 3).
 * @returns {import('../src/curves.js').MapConfig}
 */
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
};

/**
 * Mundo con un dino en (x, y) y el sistema de movimiento sobre la grilla.
 * @param {number} x
 * @param {number} y
 * @param {number} [growth]
 */
function spawnOne(x, y, growth = 0) {
  const world = createWorld({ capacity: 2 });
  const id = world.createEntity();
  spawnDino(world, id, {
    registry: createSpeciesRegistry(),
    name: 'carn',
    startGrowth: growth,
    species: SPECIES,
    curves: {},
  });
  const grid = createTerrainGrid(testMap(), TERRAINS);
  const move = createMovementSystem(() => CFG, () => grid);
  const c = componentsOf(world);
  c.pos[id * 2] = x;
  c.pos[id * 2 + 1] = y;
  c.posPrev[id * 2] = x;
  c.posPrev[id * 2 + 1] = y;
  return { world, id, c, move, grid };
}

test('pared: el círculo frena a un radio de la cara y no la atraviesa', () => {
  const a = spawnOne(10, 2);
  a.c.intent[a.id * 2] = 1;
  a.move(a.world, 0.5);
  assert.strictEqual(a.c.pos[a.id * 2], 11, 'avanza hasta tocar (radio 1)');
  a.move(a.world, 0.5);
  a.move(a.world, 0.5);
  assert.strictEqual(a.c.pos[a.id * 2], 11, 'la pared lo frena');
});

test('deslizamiento: la y avanza con la x bloqueada', () => {
  const a = spawnOne(11, 2);
  a.c.intent[a.id * 2] = 1;
  a.c.intent[a.id * 2 + 1] = 1;
  a.move(a.world, 0.5);
  assert.strictEqual(a.c.pos[a.id * 2], 11, 'x no avanza');
  assert.strictEqual(a.c.pos[a.id * 2 + 1], 3, 'y desliza');
});

test('esquina y borde del mapa: los dos ejes frenan', () => {
  const corner = spawnOne(11, 1);
  corner.c.intent[corner.id * 2] = 1;
  corner.c.intent[corner.id * 2 + 1] = -1;
  corner.move(corner.world, 0.5);
  assert.strictEqual(corner.c.pos[corner.id * 2], 11, 'x frenado por la pared');
  assert.strictEqual(corner.c.pos[corner.id * 2 + 1], 1, 'y frenado por el borde');
  const edge = spawnOne(2, 1);
  edge.c.intent[edge.id * 2 + 1] = -1;
  edge.move(edge.world, 0.5);
  assert.strictEqual(edge.c.pos[edge.id * 2 + 1], 1, 'no sale del mapa');
});

test('crece pegado a la pared y no puede atravesarla empujando', () => {
  const a = spawnOne(11, 2, 0);
  a.c.growth[a.id] = 1;
  a.c.intent[a.id * 2] = 1;
  a.move(a.world, 0.5);
  assert.strictEqual(a.c.pos[a.id * 2], 11, 'crecido (radio 2) superpuesto: no se mete más');
  a.c.intent[a.id * 2] = -1;
  a.move(a.world, 0.5);
  assert.strictEqual(a.c.pos[a.id * 2], 10, 'pero sí puede alejarse');
});

test('dentro de una celda bloqueada puede salir pero no ir más adentro', () => {
  const out = spawnOne(14, 2);
  out.c.intent[out.id * 2] = -1;
  out.move(out.world, 0.5);
  assert.strictEqual(out.c.pos[out.id * 2], 13, 'sale hacia el borde de la celda');
  const deeper = spawnOne(13, 2);
  deeper.c.intent[deeper.id * 2] = 1;
  deeper.move(deeper.world, 0.5);
  assert.strictEqual(deeper.c.pos[deeper.id * 2], 13, 'no va más adentro');
});

test('velocidad: barro × 0.6 y pasto × 1, caminando y corriendo', () => {
  const mud = spawnOne(6, 14);
  mud.c.intent[mud.id * 2 + 1] = 1;
  mud.move(mud.world, 0.5);
  assert.strictEqual(mud.c.pos[mud.id * 2 + 1], Math.fround(14 + 2 * 0.6 * 0.5), 'barro caminando');
  const mudRun = spawnOne(6, 14);
  mudRun.c.intentRun[mudRun.id] = 1;
  mudRun.c.canRun[mudRun.id] = 1;
  mudRun.c.intent[mudRun.id * 2 + 1] = 1;
  mudRun.move(mudRun.world, 0.5);
  assert.strictEqual(mudRun.c.pos[mudRun.id * 2 + 1], Math.fround(14 + 4 * 0.6 * 0.5), 'barro corriendo');
  const grass = spawnOne(2, 2);
  grass.c.intent[grass.id * 2 + 1] = 1;
  grass.move(grass.world, 0.5);
  assert.strictEqual(grass.c.pos[grass.id * 2 + 1], 3, 'pasto caminando');
  const grassRun = spawnOne(2, 2);
  grassRun.c.intentRun[grassRun.id] = 1;
  grassRun.c.canRun[grassRun.id] = 1;
  grassRun.c.intent[grassRun.id * 2 + 1] = 1;
  grassRun.move(grassRun.world, 0.5);
  assert.strictEqual(grassRun.c.pos[grassRun.id * 2 + 1], 4, 'pasto corriendo');
});

test('determinismo: misma entrada, mismo estado final', () => {
  /** @param {ReturnType<typeof spawnOne>} s */
  const run = (s) => {
    const seq = [[1, 0], [0, 1], [1, 1], [-1, 0], [0, -1], [1, -0.5]];
    for (const [x, y] of seq) {
      s.c.intent[s.id * 2] = x;
      s.c.intent[s.id * 2 + 1] = y;
      s.move(s.world, 0.5);
    }
    return [s.c.pos[s.id * 2], s.c.pos[s.id * 2 + 1]];
  };
  assert.deepStrictEqual(run(spawnOne(10, 2)), run(spawnOne(10, 2)));
});
