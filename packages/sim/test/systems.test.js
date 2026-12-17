// @ts-check
/**
 * Integración de sistemas: determinismo del conjunto, registry estable ante el
 * reorden de claves del mapa de especies y resolución por nombre.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import { createMovementSystem } from '../src/movement.js';
import { createMetabolismSystem } from '../src/metabolism.js';
import { createGrowthSystem } from '../src/growth.js';
import {
  createSpeciesRegistry,
  spawnDino,
  componentsOf,
} from '../src/components.js';

/** @typedef {import('../src/curves.js').GameConfigs} GameConfigs */
/** @typedef {import('../src/curves.js').SpeciesConfig} SpeciesConfig */

const A = /** @type {SpeciesConfig} */ ({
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
});
const B = /** @type {SpeciesConfig} */ ({
  diet: 'herbivore',
  stages: [{ name: 'cria', fromGrowth: 0 }, { name: 'adulto', fromGrowth: 1 }],
  growth: { timeToAdultSec: 30 },
  stats: {
    health: { min: 30, max: 60 }, stamina: { min: 5, max: 10 },
    speedWalk: { min: 0.5, max: 1 }, speedRun: { min: 1, max: 1.5 },
    mass: { min: 2, max: 4 }, sizeM: { min: 1.5, max: 3 }, biteDamage: { min: 2, max: 8 },
  },
  metabolism: {
    hungerCapacity: { min: 200, max: 400 }, thirstCapacity: { min: 200, max: 400 },
    hungerDrainPerSec: { min: 1, max: 2 }, thirstDrainPerSec: { min: 1, max: 2 },
  },
  color: '#9ae6b4',
});

/** @type {GameConfigs} */
const cfg = {
  species: { carnivoro_a: A, herbivoro_b: B },
  curves: { curves: { linear: [[0, 0], [1, 1]] } },
  metabolism: {
    multipliers: {
      hunger: { rest: 0.5, walk: 1, run: 2 },
      thirst: { rest: 0.5, walk: 1, run: 2 },
    },
    hungerDamagePerSec: 3,
    thirstDamagePerSec: 3,
    stamina: {
      runDrainPerSec: 10,
      regenPerSecRest: 4,
      regenPerSecWalk: 2,
      runResumeRatio: 0.25,
    },
  },
};

test('el conjunto de sistemas es determinista con la misma secuencia de entradas', () => {
  const run = () => {
    const world = createWorld({ capacity: 2 });
    const id = world.createEntity();
    spawnDino(world, id, {
      registry: createSpeciesRegistry(),
      name: 'carnivoro_a',
      startGrowth: 0,
      species: cfg.species.carnivoro_a,
      curves: cfg.curves.curves,
    });
    const c = componentsOf(world);
    const move = createMovementSystem(() => cfg);
    const metabolism = createMetabolismSystem(() => cfg);
    const growth = createGrowthSystem(() => cfg);
    for (let k = 0; k < 30; k += 1) {
      c.intent[id * 2] = k % 3 === 0 ? 1 : 0;
      c.intent[id * 2 + 1] = k % 5 === 0 ? 1 : 0;
      c.intentRun[id] = k % 2;
      move(world, 0.05);
      metabolism(world, 0.05);
      growth(world, 0.05);
    }
    return [
      ...Array.from(world.components.pos),
      ...Array.from(c.growth),
      ...Array.from(c.health),
      ...Array.from(c.stamina),
      ...Array.from(c.hunger),
      ...Array.from(c.thirst),
    ];
  };
  assert.deepStrictEqual(run(), run());
});

test('el registry de especies solo agrega y no reordena ni reutiliza ids', () => {
  const registry = createSpeciesRegistry();
  const a1 = registry.idOf('carnivoro_a');
  const b = registry.idOf('herbivoro_b');
  const a2 = registry.idOf('carnivoro_a');
  assert.strictEqual(a1, 0);
  assert.strictEqual(b, 1);
  assert.strictEqual(a2, 0);
  assert.strictEqual(registry.nameOf(0), 'carnivoro_a');
  assert.strictEqual(registry.nameOf(1), 'herbivoro_b');
  assert.strictEqual(registry.nameOf(2), '');
});

test('reordenar las claves del mapa no cambia la especie del dino', () => {
  const world = createWorld({ capacity: 2 });
  const registry = createSpeciesRegistry();
  const id = world.createEntity();
  spawnDino(world, id, {
    registry,
    name: 'carnivoro_a',
    startGrowth: 0.5,
    species: cfg.species.carnivoro_a,
    curves: cfg.curves.curves,
  });
  const c = componentsOf(world);
  const ordenNormal = cfg.species;
  const ordenInverso = /** @type {typeof cfg.species} */ (
    Object.fromEntries(Object.entries(cfg.species).reverse())
  );
  for (const mapa of [ordenNormal, ordenInverso]) {
    const sp = mapa[c.speciesName[id]];
    assert.strictEqual(sp.stats.health.min, 10);
    assert.strictEqual(sp.growth.timeToAdultSec, 60);
    assert.strictEqual(sp.color, '#4fd1c5');
    assert.strictEqual(registry.idOf(c.speciesName[id]), c.speciesId[id]);
  }
});
