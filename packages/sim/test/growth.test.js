// @ts-check
/**
 * Crecimiento determinista: misma secuencia de dt → mismo growth.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import { createGrowthSystem } from '../src/growth.js';
import { createSpeciesRegistry, spawnDino, componentsOf } from '../src/components.js';

/** @typedef {import('../src/curves.js').GameConfigs} GameConfigs */

/** @type {GameConfigs} */
const cfg = {
  species: {
    carnivoro_a: {
      diet: 'carnivore',
      stages: [{ name: 'cria', fromGrowth: 0 }, { name: 'adulto', fromGrowth: 0.75 }],
      growth: { timeToAdultSec: 60 },
      stats: {
        health: { min: 10, max: 20 }, stamina: { min: 10, max: 20 },
        speedWalk: { min: 1, max: 2 }, speedRun: { min: 2, max: 4 },
        mass: { min: 1, max: 2 }, sizeM: { min: 1, max: 2 }, biteDamage: { min: 2, max: 8 },
      },
      metabolism: {
        hungerCapacity: { min: 100, max: 200 }, thirstCapacity: { min: 100, max: 200 },
        hungerDrainPerSec: { min: 2, max: 4 }, thirstDrainPerSec: { min: 2, max: 4 },
      },
      color: '#4fd1c5',
    },
  },
  curves: { curves: { linear: [[0, 0], [1, 1]] } },
};

/**
 * @returns {{ world: import('../../core/src/types.js').World, id: number, c: import('../src/components.js').DinoComponents }}
 */
function spawnOne() {
  const world = createWorld({ capacity: 2 });
  const id = world.createEntity();
  spawnDino(world, id, {
    registry: createSpeciesRegistry(),
    name: 'carnivoro_a',
    startGrowth: 0,
    species: cfg.species.carnivoro_a,
    curves: cfg.curves.curves,
  });
  return { world, id, c: componentsOf(world) };
}

test('la misma secuencia de dt da siempre el mismo growth', () => {
  const dts = [0.125, 0.25, 0.5, 0.125, 1, 0.25, 0.125, 0.5];
  const run = () => {
    const { world, id, c } = spawnOne();
    const growth = createGrowthSystem(() => cfg);
    /** @type {number[]} */
    const trace = [];
    for (const dt of dts) {
      growth(world, dt);
      trace.push(c.growth[id]);
    }
    return trace;
  };
  const first = run();
  const second = run();
  assert.deepStrictEqual(first, second);
  // Los valores viven en Float32Array: el esperado replica el redondeo f32.
  const expected = dts.reduce((g, dt) => Math.fround(g + dt / 60), 0);
  assert.strictEqual(first[first.length - 1], expected);
});

test('growth sube dt / timeToAdultSec y topea en 1', () => {
  const { world, id, c } = spawnOne();
  const growth = createGrowthSystem(() => cfg);
  growth(world, 30);
  assert.strictEqual(c.growth[id], 0.5);
  c.growth[id] = 0.999;
  growth(world, 10);
  assert.strictEqual(c.growth[id], 1);
});

test('el crecimiento saltea a los muertos', () => {
  const { world, id, c } = spawnOne();
  const growth = createGrowthSystem(() => cfg);
  c.isDead[id] = 1;
  growth(world, 1);
  assert.strictEqual(c.growth[id], 0);
});
