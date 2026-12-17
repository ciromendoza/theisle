// @ts-check
/**
 * Metabolismo: stamina (gasto y reanudación con runResumeRatio), hambre/sed por
 * actividad, daño al llegar a cero, muerte con salud 0, proporción al cambiar
 * el máximo y salteo de muertos.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import { createMetabolismSystem } from '../src/metabolism.js';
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

/**
 * @returns {{ world: import('../../core/src/types.js').World, id: number, c: import('../src/components.js').DinoComponents, tick: (dt: number) => void }}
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
  const metabolism = createMetabolismSystem(() => cfg);
  return { world, id, c: componentsOf(world), tick: (dt) => metabolism(world, dt) };
}

test('correr gasta stamina y al llegar a 0 deja de poder correr', () => {
  const { world, id, c, tick } = spawnOne();
  c.intent[id * 2] = 1;
  c.intentRun[id] = 1;
  tick(1);
  assert.strictEqual(c.stamina[id], 0);
  assert.strictEqual(c.canRun[id], 0);
});

test('la stamina reanuda correr exactamente al llegar a runResumeRatio', () => {
  const { world, id, c, tick } = spawnOne();
  c.canRun[id] = 0;
  c.stamina[id] = 1.5;
  tick(0.125);
  assert.strictEqual(c.stamina[id], 2);
  assert.strictEqual(c.canRun[id], 0);
  c.stamina[id] = 2;
  tick(0.125);
  assert.strictEqual(c.stamina[id], 2.5);
  assert.strictEqual(c.canRun[id], 1);
});

test('el hambre y la sed bajan más al correr que en reposo', () => {
  const a = spawnOne();
  a.tick(2);
  const b = spawnOne();
  b.c.intent[b.id * 2] = 1;
  b.c.intentRun[b.id] = 1;
  b.tick(2);
  assert.strictEqual(a.c.hunger[a.id], 98);
  assert.strictEqual(a.c.thirst[a.id], 98);
  assert.strictEqual(b.c.hunger[b.id], 92);
  assert.strictEqual(b.c.thirst[b.id], 92);
});

test('en cero de hambre o sed la salud baja, y con salud en cero muere', () => {
  const { id, c, tick } = spawnOne();
  c.hunger[id] = 0;
  c.thirst[id] = 0;
  tick(1);
  assert.strictEqual(c.health[id], 4);
  c.health[id] = 3;
  tick(1);
  assert.strictEqual(c.health[id], 0);
  assert.strictEqual(c.isDead[id], 1);
});

test('los valores conservan la proporción al cambiar su máximo', () => {
  const { id, c, tick } = spawnOne();
  c.hunger[id] = 50;
  c.health[id] = 5;
  c.growth[id] = 1;
  tick(0);
  assert.strictEqual(c.maxHunger[id], 200);
  assert.strictEqual(c.hunger[id], 100);
  assert.strictEqual(c.health[id], 10);
});

test('el metabolismo saltea a los muertos', () => {
  const { id, c, tick } = spawnOne();
  c.isDead[id] = 1;
  c.growth[id] = 0.5;
  c.hunger[id] = 99;
  tick(1);
  assert.strictEqual(c.hunger[id], 99);
  assert.strictEqual(c.growth[id], 0.5);
});
