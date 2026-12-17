// @ts-check
/**
 * Movimiento: velocidad por especie y growth, run solo con canRun, muerto quieto.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import { createMovementSystem } from '../src/movement.js';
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
 * @param {number} [startGrowth]
 * @returns {{ world: import('../../core/src/types.js').World, id: number, c: import('../src/components.js').DinoComponents, move: ReturnType<typeof createMovementSystem> }}
 */
function spawnOne(startGrowth = 0) {
  const world = createWorld({ capacity: 2 });
  const id = world.createEntity();
  spawnDino(world, id, {
    registry: createSpeciesRegistry(),
    name: 'carnivoro_a',
    startGrowth,
    species: cfg.species.carnivoro_a,
    curves: cfg.curves.curves,
  });
  return { world, id, c: componentsOf(world), move: createMovementSystem(() => cfg) };
}

test('la velocidad caminando viene de speedWalk y el growth', () => {
  const { world, id, c, move } = spawnOne();
  c.intent[id * 2] = 1;
  move(world, 1);
  assert.strictEqual(world.components.pos[id * 2], 1);
});

test('corre con speedRun cuando la intención trae run y puede correr', () => {
  const { world, id, c, move } = spawnOne();
  c.intent[id * 2] = 1;
  c.intentRun[id] = 1;
  c.canRun[id] = 1;
  move(world, 1);
  assert.strictEqual(world.components.pos[id * 2], 2);
});

test('sin canRun camina aunque la intención traiga run', () => {
  const { world, id, c, move } = spawnOne();
  c.intent[id * 2] = 1;
  c.intentRun[id] = 1;
  c.canRun[id] = 0;
  move(world, 1);
  assert.strictEqual(world.components.pos[id * 2], 1);
});

test('con el growth al máximo la velocidad es la máxima de la especie', () => {
  const { world, id, c, move } = spawnOne(1);
  c.intent[id * 2] = 1;
  move(world, 1);
  assert.strictEqual(world.components.pos[id * 2], 2);
});

test('el dino muerto no se mueve', () => {
  const { world, id, c, move } = spawnOne();
  c.intent[id * 2] = 1;
  c.intentRun[id] = 1;
  c.isDead[id] = 1;
  move(world, 1);
  assert.strictEqual(world.components.pos[id * 2], 0);
});
