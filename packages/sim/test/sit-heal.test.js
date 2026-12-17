// @ts-check
/**
 * Sentado con los valores de data/metabolism.json: la salud sube
 * healFractionPerSec × salud máxima × dt hasta el máximo, no cura con hambre
 * o sed en cero si healRequiresFed (y sí si es false), la stamina regenera
 * exactamente sitting.staminaRegenPerSec (REEMPLAZA la de reposo: no se
 * suma), el hambre y la sed bajan más lento con el multiplicador sit, y
 * interactuar (E) funciona sentado (sentado cuenta como quieto para
 * requireStill).
 */
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createWorld } from '../../core/src/index.js';
import {
  createSitSystem,
  createMetabolismSystem,
  createInteractSystem,
  createFoodNodes,
  syncFoodNodes,
  markSitToggle,
  createSpeciesRegistry,
  spawnDino,
  componentsOf,
} from '../src/index.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const data = /** @param {string} name */ (name) => JSON.parse(readFileSync(path.join(root, 'data', name), 'utf8'));

/** Especie mínima de prueba (salud y stamina de 10 para números exactos). */
const SPECIES = /** @type {import('../src/curves.js').SpeciesConfig} */ ({
  diet: 'herbivore',
  stages: [{ name: 'adulto', fromGrowth: 0 }],
  growth: { timeToAdultSec: 60 },
  stats: {
    health: { min: 10, max: 10 }, stamina: { min: 30, max: 30 },
    speedWalk: { min: 2, max: 2 }, speedRun: { min: 4, max: 4 },
    mass: { min: 1, max: 1 }, sizeM: { min: 2, max: 2 }, biteDamage: { min: 2, max: 8 },
  },
  metabolism: {
    hungerCapacity: { min: 100, max: 100 }, thirstCapacity: { min: 100, max: 100 },
    hungerDrainPerSec: { min: 1, max: 1 }, thirstDrainPerSec: { min: 1, max: 1 },
  },
  color: '#4fd1c5',
});

/** Config con el metabolism.json real de data/ y world/foods para interactuar. */
function cfgOf() {
  return {
    species: { herb: SPECIES },
    curves: { curves: {} },
    metabolism: data('metabolism.json'),
    foods: data('foods.json').foods,
    world: data('world.json'),
  };
}

/**
 * Mundo con un dino sentado (tras marcar y alternar).
 * @param {ReturnType<typeof cfgOf>} cfg
 */
function sittingOne(cfg) {
  const world = createWorld({ capacity: 2 });
  const id = world.createEntity();
  spawnDino(world, id, {
    registry: createSpeciesRegistry(),
    name: 'herb',
    startGrowth: 0,
    species: SPECIES,
    curves: {},
  });
  const c = componentsOf(world);
  markSitToggle(c, id);
  const sit = createSitSystem(() => cfg);
  sit(world, 0.5);
  assert.strictEqual(c.isSitting[id], 1);
  return { world, id, c, sit };
}

test('cura: la salud sube healFractionPerSec × salud máxima × dt hasta el máximo', () => {
  const cfg = cfgOf();
  const a = sittingOne(cfg);
  a.c.health[a.id] = 5;
  a.sit(a.world, 1);
  assert.strictEqual(a.c.health[a.id], Math.fround(5 + 0.02 * 10 * 1), 'un segundo sentado');
  a.c.health[a.id] = 9.9;
  a.sit(a.world, 10);
  assert.strictEqual(a.c.health[a.id], 10, 'no pasa del máximo');
});

test('cura: healRequiresFed true no cura con hambre o sed en cero; false, sí', () => {
  const cfg = cfgOf();
  const a = sittingOne(cfg);
  a.c.health[a.id] = 5;
  a.c.hunger[a.id] = 0;
  a.sit(a.world, 1);
  assert.strictEqual(a.c.health[a.id], 5, 'sin hambre no cura');
  a.c.hunger[a.id] = 50;
  a.c.thirst[a.id] = 0;
  a.sit(a.world, 1);
  assert.strictEqual(a.c.health[a.id], 5, 'sin sed no cura');
  cfg.metabolism = { ...cfg.metabolism, sitting: { ...cfg.metabolism.sitting, healRequiresFed: false } };
  a.sit(a.world, 1);
  assert.strictEqual(a.c.health[a.id], Math.fround(5 + 0.02 * 10), 'sin healRequiresFed cura igual');
});

test('stamina: sentado regenera exactamente staminaRegenPerSec y reemplaza a la de reposo', () => {
  const cfg = cfgOf();
  const sitting = sittingOne(cfg);
  sitting.c.stamina[sitting.id] = 0;
  sitting.sit(sitting.world, 1);
  assert.strictEqual(sitting.c.stamina[sitting.id], cfg.metabolism.sitting.staminaRegenPerSec, '12 por segundo (data/)');
  // reposo: una entidad de pie con la misma config suma regenPerSecRest (8), menos que sentado
  const world = createWorld({ capacity: 2 });
  const id = world.createEntity();
  spawnDino(world, id, { registry: createSpeciesRegistry(), name: 'herb', startGrowth: 0, species: SPECIES, curves: {} });
  const c = componentsOf(world);
  c.stamina[id] = 0;
  createMetabolismSystem(() => cfg)(world, 1);
  assert.strictEqual(c.stamina[id], cfg.metabolism.stamina.regenPerSecRest, '8 en reposo');
  assert.ok(cfg.metabolism.sitting.staminaRegenPerSec > cfg.metabolism.stamina.regenPerSecRest, 'sentado más rápido que en reposo');
});

test('hambre y sed: bajan más lento sentado (multiplicador sit de data/)', () => {
  const cfg = cfgOf();
  const a = sittingOne(cfg);
  a.c.hunger[a.id] = 100;
  a.c.thirst[a.id] = 100;
  createMetabolismSystem(() => cfg)(a.world, 1);
  const mult = cfg.metabolism.multipliers.hunger.sit;
  assert.strictEqual(a.c.hunger[a.id], Math.fround(100 - 1 * mult * 1), 'drain × sit');
  assert.ok(mult < 1, 'sit consume menos que walk (1)');
  assert.strictEqual(a.c.thirst[a.id], Math.fround(100 - 1 * mult * 1));
});

test('sentado + E: puede beber y comer con requireStill (sentado cuenta como quieto)', () => {
  const cfg = cfgOf();
  const nodes = createFoodNodes();
  syncFoodNodes(nodes, cfg.world, cfg.foods);
  const interact = createInteractSystem(() => cfg, nodes);
  const a = sittingOne(cfg);
  a.c.pos[a.id * 2] = 2;
  a.c.pos[a.id * 2 + 1] = 0;
  a.c.intentInteract[a.id] = 1;
  interact(a.world, 0.5);
  assert.strictEqual(a.c.isInteracting[a.id], 1, 'bebe sentado junto a water_a');
  // y sentado cuenta como quieto incluso con intención de movimiento
  const b = sittingOne(cfg);
  b.c.pos[b.id * 2] = 4;
  b.c.pos[b.id * 2 + 1] = -6;
  b.c.intent[b.id * 2] = 1;
  b.c.intentInteract[b.id] = 1;
  interact(b.world, 0.5);
  assert.strictEqual(b.c.isInteracting[b.id], 1, 'come en fern_1 sentado');
});
