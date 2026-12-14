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
    diet: 'carnivoro',
    stages: [
      { name: 'cria', fromGrowth: 0 },
      { name: 'juvenil', fromGrowth: 0.25 },
      { name: 'adulto', fromGrowth: 0.75 },
    ],
    growth: { timeToAdultSec: 60, curve: 's' },
    stats: {
      health: { min: 10, max: 20 }, stamina: { min: 10, max: 20 },
      speedWalk: { min: 1, max: 2 }, speedRun: { min: 2, max: 4 },
      mass: { min: 1, max: 2 }, sizeM: { min: 1, max: 2 },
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
  cfg.species.carnivoro_a.growth.curve = 'no_existe';
  assertReject(checkGameConfig(cfg), 'species.json', 'carnivoro_a.growth.curve');
  const cfg2 = valid();
  cfg2.species.carnivoro_a.growth.curve = 'linear';
  delete cfg2.curves.curves.linear;
  assertReject(checkGameConfig(cfg2), 'species.json', 'carnivoro_a.stats.health.curve');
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
