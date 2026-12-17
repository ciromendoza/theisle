// @ts-check
/**
 * Estado sentado: el evento sitToggle es un latch que se consume exactamente
 * una vez por paso (0 pasos lo conservan; varios, solo el primero lo ve),
 * alterna el estado, moverse o correr levanta en el mismo tick, un dino
 * muerto no se sienta, consume la marca y se levanta, y al reaparecer queda
 * de pie sin marca. Determinismo: misma entrada, mismo estado final.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import {
  createSitSystem,
  markSitToggle,
  consumeSitToggle,
  createSpeciesRegistry,
  spawnDino,
  componentsOf,
} from '../src/index.js';

/** Especie mínima de prueba. */
const SPECIES = /** @type {import('../src/curves.js').SpeciesConfig} */ ({
  diet: 'herbivore',
  stages: [{ name: 'adulto', fromGrowth: 0 }],
  growth: { timeToAdultSec: 60 },
  stats: {
    health: { min: 10, max: 10 }, stamina: { min: 10, max: 10 },
    speedWalk: { min: 2, max: 2 }, speedRun: { min: 4, max: 4 },
    mass: { min: 1, max: 1 }, sizeM: { min: 2, max: 2 }, biteDamage: { min: 2, max: 8 },
  },
  metabolism: {
    hungerCapacity: { min: 100, max: 100 }, thirstCapacity: { min: 100, max: 100 },
    hungerDrainPerSec: { min: 1, max: 1 }, thirstDrainPerSec: { min: 1, max: 1 },
  },
  color: '#4fd1c5',
});

const CFG = {
  species: { herb: SPECIES },
  curves: { curves: {} },
  metabolism: {
    multipliers: { hunger: { sit: 0.6 }, thirst: { sit: 0.6 } },
    stamina: { runDrainPerSec: 12, regenPerSecRest: 8, regenPerSecWalk: 4, runResumeRatio: 0.25 },
    sitting: { healFractionPerSec: 0, staminaRegenPerSec: 0, healRequiresFed: true },
  },
};

/** Mundo con un dino de prueba y el sistema de sentado. */
function spawnOne() {
  const world = createWorld({ capacity: 2 });
  const id = world.createEntity();
  spawnDino(world, id, {
    registry: createSpeciesRegistry(),
    name: 'herb',
    startGrowth: 0,
    species: SPECIES,
    curves: {},
  });
  return { world, id, c: componentsOf(world), sit: createSitSystem(() => CFG) };
}

test('evento: 0 pasos por frame conserva la marca hasta el siguiente paso', () => {
  const a = spawnOne();
  markSitToggle(a.c, a.id);
  // frame sin pasos de simulación: nadie consume
  assert.strictEqual(a.c.intentSitToggle[a.id], 1, 'la marca se conserva');
  a.sit(a.world, 0.5);
  assert.strictEqual(a.c.isSitting[a.id], 1, 'el siguiente paso la consume y sienta');
});

test('evento: 1 paso lo consume exactamente una vez', () => {
  const a = spawnOne();
  markSitToggle(a.c, a.id);
  assert.strictEqual(consumeSitToggle(a.c, a.id), true);
  assert.strictEqual(consumeSitToggle(a.c, a.id), false, 'segunda lectura: ya consumida');
  a.sit(a.world, 0.5);
  assert.strictEqual(a.c.isSitting[a.id], 0, 'sin marca no alterna');
});

test('evento: varios pasos por frame, solo el primero lo ve', () => {
  const a = spawnOne();
  markSitToggle(a.c, a.id);
  a.sit(a.world, 0.5);
  a.sit(a.world, 0.5);
  a.sit(a.world, 0.5);
  assert.strictEqual(a.c.isSitting[a.id], 1, 'alterna una sola vez: sigue sentado');
});

test('alternar: sentado y de pie con el evento', () => {
  const a = spawnOne();
  markSitToggle(a.c, a.id);
  a.sit(a.world, 0.5);
  assert.strictEqual(a.c.isSitting[a.id], 1);
  markSitToggle(a.c, a.id);
  a.sit(a.world, 0.5);
  assert.strictEqual(a.c.isSitting[a.id], 0);
});

test('moverse levanta en el mismo tick y el movimiento se aplica', () => {
  const a = spawnOne();
  markSitToggle(a.c, a.id);
  a.sit(a.world, 0.5);
  a.c.intent[a.id * 2] = 1;
  a.sit(a.world, 0.5);
  assert.strictEqual(a.c.isSitting[a.id], 0, 'la x lo levanta');
  const b = spawnOne();
  markSitToggle(b.c, b.id);
  b.sit(b.world, 0.5);
  b.c.intentRun[b.id] = 1;
  b.sit(b.world, 0.5);
  assert.strictEqual(b.c.isSitting[b.id], 0, 'correr lo levanta');
});

test('muerto: no se sienta, consume la marca y se levanta', () => {
  const a = spawnOne();
  a.c.isDead[a.id] = 1;
  markSitToggle(a.c, a.id);
  a.sit(a.world, 0.5);
  assert.strictEqual(a.c.isSitting[a.id], 0, 'muerto no se sienta');
  assert.strictEqual(a.c.intentSitToggle[a.id], 0, 'sin marca pendiente');
  const b = spawnOne();
  markSitToggle(b.c, b.id);
  b.sit(b.world, 0.5);
  b.c.isDead[b.id] = 1;
  b.sit(b.world, 0.5);
  assert.strictEqual(b.c.isSitting[b.id], 0, 'se levanta al morir');
});

test('reaparecer deja al dino de pie y sin marca (cambio de especie incluido)', () => {
  const a = spawnOne();
  markSitToggle(a.c, a.id);
  a.sit(a.world, 0.5);
  assert.strictEqual(a.c.isSitting[a.id], 1);
  markSitToggle(a.c, a.id);
  spawnDino(a.world, a.id, {
    registry: createSpeciesRegistry(),
    name: 'otra',
    startGrowth: 0,
    species: { ...SPECIES, color: '#00ff00' },
    curves: {},
  });
  assert.strictEqual(a.c.isSitting[a.id], 0, 'de pie al reaparecer');
  assert.strictEqual(a.c.intentSitToggle[a.id], 0, 'sin marca pendiente');
  assert.strictEqual(a.c.speciesName[a.id], 'otra', 'con la nueva especie');
});

test('determinismo: misma entrada, mismo estado final', () => {
  /** @param {ReturnType<typeof spawnOne>} s */
  const run = (s) => {
    for (let step = 0; step < 6; step += 1) {
      if (step % 2 === 0) markSitToggle(s.c, s.id);
      s.c.intent[s.id * 2] = step % 3 === 0 ? 1 : 0;
      s.sit(s.world, 0.5);
    }
    return [s.c.isSitting[s.id], s.c.intentSitToggle[s.id]];
  };
  assert.deepStrictEqual(run(spawnOne()), run(spawnOne()));
});
