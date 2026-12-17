// @ts-check
/**
 * Reglas semánticas: cada rechazo trae archivo y ruta; incluye las curvas.
 */
import test from 'node:test';
import assert from 'node:assert';
import { checkGameConfig } from '../src/config-rules.js';

/** @typedef {import('../src/curves.js').GameConfigs} GameConfigs */

/**
 * Especie válida de prueba (fixture).
 * @returns {import('../src/curves.js').SpeciesConfig}
 */
function validSpecies() {
  return {
    diet: 'carnivore',
    stages: [
      { name: 'cria', fromGrowth: 0 },
      { name: 'juvenil', fromGrowth: 0.25 },
      { name: 'adulto', fromGrowth: 0.75 },
    ],
    growth: { timeToAdultSec: 60 },
    stats: {
      health: { min: 10, max: 20, curve: 's' }, stamina: { min: 10, max: 20 },
      speedWalk: { min: 1, max: 2 }, speedRun: { min: 2, max: 4 },
      mass: { min: 1, max: 2 }, sizeM: { min: 1, max: 2 }, biteDamage: { min: 2, max: 8 },
    },
    metabolism: {
      hungerCapacity: { min: 100, max: 200 }, thirstCapacity: { min: 100, max: 200 },
      hungerDrainPerSec: { min: 2, max: 4 }, thirstDrainPerSec: { min: 2, max: 4 },
    },
    color: '#4fd1c5',
  };
}

/**
 * Config válida de partida (fixture).
 * @returns {GameConfigs}
 */
function valid() {
  return {
    entity: { species: 'carnivoro_a', startGrowth: 0 },
    species: { carnivoro_a: validSpecies() },
    curves: {
      curves: {
        linear: [[0, 0], [1, 1]],
        s: [[0, 0], [0.25, 0.5], [1, 1]],
      },
    },
    metabolism: {
      multipliers: {
        hunger: { rest: 0.5, walk: 1, run: 2 },
        thirst: { rest: 0.5, walk: 1, run: 2 },
      },
      hungerDamagePerSec: 1,
      thirstDamagePerSec: 1,
      stamina: {
        runDrainPerSec: 10,
        regenPerSecRest: 4,
        regenPerSecWalk: 2,
        runResumeRatio: 0.25,
      },
    },
    foods: validFoods(),
    world: validWorld(),
  };
}

/**
 * Foods válido de prueba (fixture).
 * @returns {Record<string, import('../src/curves.js').FoodTypeConfig>}
 */
function validFoods() {
  return {
    fern: {
      diets: ['herbivore'], amount: 6, hungerPerAmount: 12,
      eatPerSec: 2, respawnSec: 20, interactRadiusM: 1.5, color: '#4ade80',
    },
    carcass_test: {
      diets: ['carnivore'], amount: 8, hungerPerAmount: 10,
      eatPerSec: 2, respawnSec: 25, interactRadiusM: 1.5, color: '#b0563f',
    },
  };
}

/**
 * World válido de prueba (fixture).
 * @returns {import('../src/curves.js').WorldConfig}
 */
function validWorld() {
  return {
    spawn: { posM: [0, 0] },
    interaction: { requireStill: true, drinkPerSec: 25 },
    waterPoints: [{ id: 'water_a', posM: [2, 0], interactRadiusM: 2.5, color: '#38bdf8' }],
    foodNodes: [
      { id: 'fern_1', food: 'fern', posM: [4, -6] },
      { id: 'carcass_1', food: 'carcass_test', posM: [-5, 4] },
    ],
  };
}

/**
 * @param {ReturnType<typeof checkGameConfig>} result
 * @param {string} file
 * @param {string} path
 */
function assertReject(result, file, path) {
  assert.strictEqual(result.ok, false);
  const err = result.errors.find((e) => e.file === file && e.path === path);
  assert.ok(err, `falta error ${file} -> ${path}, hay: ${JSON.stringify(result.errors)}`);
  assert.ok(err.message.length > 0);
}

test('la config válida pasa y las ausencias se toleran', () => {
  assert.strictEqual(checkGameConfig(valid()).ok, true);
  assert.strictEqual(checkGameConfig({}).ok, true);
});

test('rechaza min > max con archivo y ruta', () => {
  const cfg = valid();
  cfg.species.carnivoro_a.stats.health = { min: 5, max: 3 };
  assertReject(checkGameConfig(cfg), 'species.json', 'carnivoro_a.stats.health');
  const cfg2 = valid();
  cfg2.species.carnivoro_a.metabolism.hungerCapacity = { min: 7, max: 6 };
  assertReject(checkGameConfig(cfg2), 'species.json', 'carnivoro_a.metabolism.hungerCapacity');
});

test('rechaza etapas que no arrancan en 0 o no son ascendentes', () => {
  const cfg = valid();
  cfg.species.carnivoro_a.stages[0].fromGrowth = 0.1;
  assertReject(checkGameConfig(cfg), 'species.json', 'carnivoro_a.stages[0].fromGrowth');
  const cfg2 = valid();
  cfg2.species.carnivoro_a.stages[2].fromGrowth = 0.2;
  assertReject(checkGameConfig(cfg2), 'species.json', 'carnivoro_a.stages[2].fromGrowth');
});

test('rechaza curvas nombradas que no existen', () => {
  const cfg = valid();
  cfg.species.carnivoro_a.stats.health.curve = 'no_existe';
  assertReject(checkGameConfig(cfg), 'species.json', 'carnivoro_a.stats.health.curve');
  // El default "linear" lo materializa el esquema (no el código): el test lo
  // fija explícito y exige que la tabla exista.
  const cfg2 = valid();
  cfg2.species.carnivoro_a.stats.stamina.curve = 'linear';
  delete cfg2.curves.curves.linear;
  assertReject(checkGameConfig(cfg2), 'species.json', 'carnivoro_a.stats.stamina.curve');
});

test('rechaza una especie de jugador inexistente', () => {
  const cfg = valid();
  if (cfg.entity) cfg.entity.species = 'otra';
  assertReject(checkGameConfig(cfg), 'entity.json', 'species');
});

test('rechaza curvas con x que no arranca en 0, no es ascendente o no termina en 1', () => {
  const cfg = valid();
  cfg.curves.curves.s = [[0.1, 0], [0.5, 0.5], [1, 1]];
  assertReject(checkGameConfig(cfg), 'curves.json', 'curves.s[0][0]');
  const cfg2 = valid();
  cfg2.curves.curves.s = [[0, 0], [0.5, 0.5], [0.4, 1]];
  assertReject(checkGameConfig(cfg2), 'curves.json', 'curves.s[2][0]');
  const cfg3 = valid();
  cfg3.curves.curves.s = [[0, 0], [0.5, 0.5], [0.5, 1]];
  assertReject(checkGameConfig(cfg3), 'curves.json', 'curves.s[2][0]');
});

test('rechaza curvas con x fuera de 0..1 con mensaje de rango', () => {
  const cfg = valid();
  cfg.curves.curves.s = [[-0.5, 0], [0.5, 0.5], [1, 1]];
  const result = checkGameConfig(cfg);
  assert.strictEqual(result.ok, false);
  const err = result.errors.find(
    (e) => e.file === 'curves.json' && e.path === 'curves.s[0][0]' && /entre 0 y 1/.test(e.message),
  );
  assert.ok(err, `falta error de rango, hay: ${JSON.stringify(result.errors)}`);
});

test('rechaza ids repetidos en waterPoints y en foodNodes', () => {
  const cfg = valid();
  cfg.world.waterPoints = [
    { id: 'w1', posM: [0, 0], interactRadiusM: 2, color: '#38bdf8' },
    { id: 'w1', posM: [1, 0], interactRadiusM: 2, color: '#38bdf8' },
  ];
  assertReject(checkGameConfig(cfg), 'world.json', 'waterPoints[1].id');
  const cfg2 = valid();
  cfg2.world.foodNodes = [
    { id: 'n1', food: 'fern', posM: [0, 0] },
    { id: 'n2', food: 'fern', posM: [1, 0] },
    { id: 'n2', food: 'fern', posM: [2, 0] },
  ];
  assertReject(checkGameConfig(cfg2), 'world.json', 'foodNodes[2].id');
});

test('rechaza un foodNodes[].food inexistente en foods.json', () => {
  const cfg = valid();
  cfg.world.foodNodes = [{ id: 'n1', food: 'no_existe', posM: [0, 0] }];
  assertReject(checkGameConfig(cfg), 'world.json', 'foodNodes[0].food');
});

test('rechaza diets inválidas en foods.json y valores no positivos', () => {
  const cfg = valid();
  cfg.foods.fern.diets = ['omnivoro'];
  assertReject(checkGameConfig(cfg), 'foods.json', 'foods.fern.diets[0]');
  const cfg2 = valid();
  cfg2.foods.fern.amount = 0;
  assertReject(checkGameConfig(cfg2), 'foods.json', 'foods.fern.amount');
  const cfg3 = valid();
  cfg3.foods.carcass_test.respawnSec = -1;
  assertReject(checkGameConfig(cfg3), 'foods.json', 'foods.carcass_test.respawnSec');
});

test('rechaza la dieta de la especie del jugador fuera del enum', () => {
  const cfg = valid();
  cfg.species.carnivoro_a.diet = 'omnivoro';
  assertReject(checkGameConfig(cfg), 'species.json', 'carnivoro_a.diet');
});

/** Config con net.json completo y válido. */
function validWithNet() {
  const cfg = valid();
  cfg.sim = { tickHz: 20, maxStepsPerFrame: 5 };
  cfg.net = {
    host: '127.0.0.1', port: 8081, snapshotHz: 10, maxPlayers: 16,
    maxInputsPerSec: 60, maxMessageBytes: 1024, maxBufferedBytes: 65536,
    joinTimeoutSec: 10, rateViolationLimit: 2,
    pingIntervalSec: 1, pingExpireSec: 5,
    maxInputQueue: 4, maxPendingInputs: 8,
    reconcileSmoothSec: 0.08, reconcileSnapDistanceM: 3,
    interpolationDelaySec: 0.15, snapshotBufferSec: 1.0, clockSyncWindowSec: 5,
    teleportDistanceM: 8, rateWindowSec: 1, simStallDefaultMs: 200,
  };
  return cfg;
}

test('net.json válido pasa y sus campos ausentes se toleran', () => {
  assert.strictEqual(checkGameConfig(validWithNet()).ok, true);
  const cfg = valid();
  cfg.sim = { tickHz: 20 };
  cfg.net = { version: 1 };
  assert.strictEqual(checkGameConfig(cfg).ok, true, 'parcial sin defaults materializados');
});

test('rechaza snapshotHz sin valor positivo o por encima del tickHz de sim.json', () => {
  const c1 = validWithNet();
  c1.net.snapshotHz = 25;
  assertReject(checkGameConfig(c1), 'net.json', 'snapshotHz');
  const c2 = validWithNet();
  c2.net.snapshotHz = 0;
  assertReject(checkGameConfig(c2), 'net.json', 'snapshotHz');
});

test('rechaza maxPlayers fuera de 1..64 (el tope del mundo de core)', () => {
  const c1 = validWithNet();
  c1.net.maxPlayers = 65;
  assertReject(checkGameConfig(c1), 'net.json', 'maxPlayers');
  const c2 = validWithNet();
  c2.net.maxPlayers = 0;
  assertReject(checkGameConfig(c2), 'net.json', 'maxPlayers');
  const c3 = validWithNet();
  c3.net.maxPlayers = 2.5;
  assertReject(checkGameConfig(c3), 'net.json', 'maxPlayers');
});

test('rechaza los valores no positivos de net.json', () => {
  for (const key of ['maxInputsPerSec', 'maxMessageBytes', 'maxBufferedBytes', 'joinTimeoutSec', 'rateViolationLimit']) {
    const cfg = validWithNet();
    cfg.net[key] = 0;
    assertReject(checkGameConfig(cfg), 'net.json', key);
    const cfg2 = validWithNet();
    cfg2.net[key] = -1;
    assertReject(checkGameConfig(cfg2), 'net.json', key);
  }
});

test('rechaza interpolationDelaySec menor que 1 / snapshotHz', () => {
  const c = validWithNet();
  c.net.interpolationDelaySec = 0.05; // < 1/10
  assertReject(checkGameConfig(c), 'net.json', 'interpolationDelaySec');
});

test('rechaza snapshotBufferSec que no supera 2 * interpolationDelaySec', () => {
  const c = validWithNet();
  c.net.interpolationDelaySec = 0.15;
  c.net.snapshotBufferSec = 0.3; // igual a 2 × 0.15: no basta
  assertReject(checkGameConfig(c), 'net.json', 'snapshotBufferSec');
});

test('rechaza teleportDistanceM que no supera reconcileSnapDistanceM', () => {
  const c = validWithNet();
  c.net.reconcileSnapDistanceM = 3;
  c.net.teleportDistanceM = 3;
  assertReject(checkGameConfig(c), 'net.json', 'teleportDistanceM');
});

test('rechaza los valores no positivos de los campos de interpolación y tasa', () => {
  for (const key of ['interpolationDelaySec', 'snapshotBufferSec', 'clockSyncWindowSec', 'teleportDistanceM', 'rateWindowSec']) {
    const cfg = validWithNet();
    cfg.net[key] = 0;
    assertReject(checkGameConfig(cfg), 'net.json', key);
    const cfg2 = validWithNet();
    cfg2.net[key] = -1;
    assertReject(checkGameConfig(cfg2), 'net.json', key);
  }
});

test('rechaza simStallDefaultMs negativo (0 es válido)', () => {
  const c = validWithNet();
  c.net.simStallDefaultMs = -1;
  assertReject(checkGameConfig(c), 'net.json', 'simStallDefaultMs');
  const ok = validWithNet();
  ok.net.simStallDefaultMs = 0;
  assert.strictEqual(checkGameConfig(ok).ok, true);
});

/**
 * Config con el bloque de combate y render de M5b1 completa.
 * @returns {GameConfigs}
 */
function validCombat() {
  const c = valid();
  c.combat = {
    bite: { rangeM: 1, arcDeg: 90, cooldownSec: 1, staminaCost: 15 },
    massFactorMin: 0.5, massFactorMax: 2,
  };
  c.render = {
    sittingScale: 0.7,
    facingMarker: { color: '#0b0b0b', radiusFraction: 0.08, offsetFraction: 0.5 },
    hitFlashSec: 0.25, hitFlashColor: '#e5484d',
  };
  return /** @type {any} */ (c);
}

test('combate (M5b1): cada regla nueva rechaza con archivo y ruta', () => {
  const cases = [
    ['combat', (/** @type {any} */ c) => { c.combat.bite.rangeM = 0; }, 'bite.rangeM'],
    ['combat', (/** @type {any} */ c) => { c.combat.bite.arcDeg = 0; }, 'bite.arcDeg'],
    ['combat', (/** @type {any} */ c) => { c.combat.bite.arcDeg = 361; }, 'bite.arcDeg'],
    ['combat', (/** @type {any} */ c) => { c.combat.bite.cooldownSec = -1; }, 'bite.cooldownSec'],
    ['combat', (/** @type {any} */ c) => { c.combat.bite.staminaCost = -1; }, 'bite.staminaCost'],
    ['combat', (/** @type {any} */ c) => { c.combat.massFactorMin = -0.5; }, 'massFactorMin'],
    ['combat', (/** @type {any} */ c) => { c.combat.massFactorMin = 2; c.combat.massFactorMax = 1; }, 'massFactorMax'],
  ];
  for (const [, mutate, path] of cases) {
    const cfg = validCombat();
    mutate(cfg);
    assertReject(checkGameConfig(cfg), 'combat.json', path);
  }
  const sp = validCombat();
  sp.species.carnivoro_a.stats.biteDamage = { min: -1, max: 3 };
  assertReject(checkGameConfig(sp), 'species.json', 'carnivoro_a.stats.biteDamage');
  const flash = validCombat();
  flash.render.hitFlashSec = 0;
  assertReject(checkGameConfig(flash), 'render.json', 'hitFlashSec');
  const mark = validCombat();
  mark.render.facingMarker.radiusFraction = 0;
  assertReject(checkGameConfig(mark), 'render.json', 'facingMarker.radiusFraction');
  const off = validCombat();
  off.render.facingMarker.offsetFraction = -0.1;
  assertReject(checkGameConfig(off), 'render.json', 'facingMarker.offsetFraction');
  assert.strictEqual(checkGameConfig(validCombat()).ok, true, 'la config válida pasa');
  const edge = validCombat();
  edge.combat.bite.arcDeg = 360;
  assert.strictEqual(checkGameConfig(edge).ok, true, 'arcDeg = 360 es válido (borde)');
});
