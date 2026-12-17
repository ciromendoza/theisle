// @ts-check
/**
 * Dietas y la segunda especie: el herbívoro come fern y NO carcass_test (aun
 * con la carne más cerca), el carnívoro sigue sin comer fern, y las reglas
 * semánticas cubren a herbivoro_a (min > max, dieta del jugador y
 * desplazamiento máximo por tick) con archivo y ruta.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createFoodNodes, syncFoodNodes, nearestInteractable, checkGameConfig } from '../src/index.js';

/**
 * @param {ReturnType<typeof checkGameConfig>} result
 * @param {string} file
 * @param {string} path
 */
function assertReject(result, file, path) {
  assert.strictEqual(result.ok, false);
  const err = result.errors.find((e) => e.file === file && e.path === path);
  assert.ok(err, `falta error ${file} -> ${path}, hay: ${JSON.stringify(result.errors)}`);
}

const FOODS = {
  fern: { diets: ['herbivore'], amount: 100, hungerPerAmount: 1, eatPerSec: 25, interactRadiusM: 2.5, respawnSec: 30, color: '#6fbf73' },
  carcass_test: { diets: ['carnivore'], amount: 100, hungerPerAmount: 1, eatPerSec: 25, interactRadiusM: 2.5, respawnSec: 30, color: '#b08968' },
};

const WORLD = {
  spawn: { posM: [0, 0] },
  interaction: { requireStill: true, drinkPerSec: 25 },
  waterPoints: [],
  foodNodes: [
    { id: 'fern_1', food: 'fern', posM: [2, 0] },
    { id: 'carcass_1', food: 'carcass_test', posM: [1, 0] },
  ],
};

/**
 * Especie válida de prueba.
 * @param {string} diet
 * @param {{ health: number[], stamina: number[], speedRun: number[] }} r
 * @param {string} color
 */
function sp(diet, r, color) {
  return {
    diet,
    stages: [{ name: 'adulto', fromGrowth: 0 }],
    growth: { timeToAdultSec: 60 },
    stats: {
      health: { min: r.health[0], max: r.health[1] }, stamina: { min: r.stamina[0], max: r.stamina[1] },
      speedWalk: { min: 2, max: 3 }, speedRun: { min: r.speedRun[0], max: r.speedRun[1] },
      mass: { min: 1, max: 2 }, sizeM: { min: 1, max: 2 }, biteDamage: { min: 2, max: 8 },
    },
    metabolism: {
      hungerCapacity: { min: 100, max: 160 }, thirstCapacity: { min: 100, max: 160 },
      hungerDrainPerSec: { min: 0.3, max: 0.5 }, thirstDrainPerSec: { min: 0.3, max: 0.5 },
    },
    color,
  };
}

/** Config de juego válida de prueba, con herbivoro_a como jugador. */
function valid() {
  return {
    species: {
      carn: sp('carnivore', { health: [10, 20], stamina: [10, 20], speedRun: [4, 6] }, '#d9644a'),
      herbivoro_a: sp('herbivore', { health: [7, 14], stamina: [8, 17], speedRun: [3.5, 4.5] }, '#5fa865'),
    },
    entity: { species: 'herbivoro_a', startGrowth: 0 },
    terrain: {
      '.': { name: 'pasto', color: '#4ade80', walkable: true, speedMultiplier: 1 },
      '#': { name: 'roca', color: '#666666', walkable: false, speedMultiplier: 1 },
    },
    map: {
      cellSizeM: 4,
      originM: [-16, -16],
      rows: ['########', '#......#', '#......#', '#......#', '#......#', '#......#', '#......#', '########'],
    },
    world: {
      spawn: { posM: [0, 0] },
      interaction: { requireStill: true, drinkPerSec: 25 },
      waterPoints: [],
      foodNodes: [],
    },
    sim: { tickHz: 20, maxStepsPerFrame: 5 },
  };
}

test('herbivoro come fern y NO carcass_test, incluso con la carne más cerca', () => {
  const nodes = createFoodNodes();
  syncFoodNodes(nodes, WORLD, FOODS);
  const target = nearestInteractable({ x: 0, y: 0 }, 'herbivore', { world: WORLD, foods: FOODS }, nodes);
  assert.strictEqual(target?.id, 'fern_1', 'elige el fern pese al carcass más cerca');
  assert.strictEqual(target?.food, 'fern');
});

test('carnivoro come carcass_test y NO fern', () => {
  const nodes = createFoodNodes();
  syncFoodNodes(nodes, WORLD, FOODS);
  const target = nearestInteractable({ x: 0, y: 0 }, 'carnivore', { world: WORLD, foods: FOODS }, nodes);
  assert.strictEqual(target?.id, 'carcass_1');
  const away = nearestInteractable({ x: 5, y: 0 }, 'carnivore', { world: WORLD, foods: FOODS }, nodes);
  assert.strictEqual(away, null, 'el fern fuera de rango no cuenta para el carnívoro');
});

test('semántica con herbivoro_a: la config válida con la segunda especie pasa', () => {
  const result = checkGameConfig(valid());
  assert.strictEqual(result.ok, true, JSON.stringify(result.errors));
});

test('semántica con herbivoro_a: min > max rechaza con archivo y ruta', () => {
  const cfg = valid();
  cfg.species.herbivoro_a.stats.health = { min: 20, max: 14 };
  assertReject(checkGameConfig(cfg), 'species.json', 'herbivoro_a.stats.health');
});

test('semántica con herbivoro_a: dieta del jugador y desplazamiento por tick, con archivo y ruta', () => {
  const cfg = valid();
  cfg.species.herbivoro_a.diet = /** @type {any} */ ('omnivore');
  assertReject(checkGameConfig(cfg), 'species.json', 'herbivoro_a.diet');
  const cfg2 = valid();
  cfg2.species.herbivoro_a.stats.speedRun = { min: 3.5, max: 1000 };
  assertReject(checkGameConfig(cfg2), 'species.json', 'herbivoro_a.stats.speedRun.max');
});
