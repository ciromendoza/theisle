// @ts-check
/**
 * Reglas semánticas de terreno y mapa: cada validación rechaza con archivo y
 * ruta (claves de ≠1 carácter, speedMultiplier y cellSizeM no positivos,
 * filas de distinto largo, filas faltantes, carácter desconocido, objetos
 * fuera del mapa, sobre celda no caminable o inalcanzables por celdas
 * caminables, y desplazamiento por tick ≥ cellSizeM/2), y un mapa rectangular
 * válido pasa.
 */
import test from 'node:test';
import assert from 'node:assert';
import { checkGameConfig } from '../src/config-rules.js';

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

/** Config de juego válida de prueba. */
function valid() {
  return {
    species: {
      carn: {
        diet: 'carnivore',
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
      },
    },
    terrain: {
      '.': { name: 'pasto', color: '#4ade80', walkable: true, speedMultiplier: 1 },
      m: { name: 'barro', color: '#7a5c3e', walkable: true, speedMultiplier: 0.6 },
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
      waterPoints: [{ id: 'w1', posM: [2, 0], interactRadiusM: 2, color: '#38bdf8' }],
      foodNodes: [{ id: 'f1', food: 'fern', posM: [4, -6] }],
    },
    sim: { tickHz: 20, maxStepsPerFrame: 5 },
  };
}

test('la config válida pasa, también con mapa rectangular', () => {
  assert.strictEqual(checkGameConfig(valid()).ok, true);
  const rectangular = valid();
  rectangular.map = {
    cellSizeM: 4,
    originM: [-12, -16],
    rows: ['######', '#....#', '#....#', '#....#', '#....#', '#....#', '#....#', '######'],
  };
  const result = checkGameConfig(rectangular);
  assert.strictEqual(result.ok, true, JSON.stringify(result.errors));
});

test('rechaza claves de terrain que no son de exactamente un carácter', () => {
  const cfg = valid();
  cfg.terrain.ab = { name: 'doble', color: '#000', walkable: true, speedMultiplier: 1 };
  assertReject(checkGameConfig(cfg), 'terrain.json', 'terrains.ab');
});

test('rechaza speedMultiplier y cellSizeM no positivos', () => {
  const cfg = valid();
  cfg.terrain.m.speedMultiplier = 0;
  assertReject(checkGameConfig(cfg), 'terrain.json', 'terrains.m.speedMultiplier');
  const cfg2 = valid();
  cfg2.map.cellSizeM = -1;
  assertReject(checkGameConfig(cfg2), 'map.json', 'cellSizeM');
});

test('rechaza filas de distinto largo y mapas sin filas', () => {
  const cfg = valid();
  cfg.map.rows = ['########', '#.....#', '#......#', '########', '#......#', '#......#', '#......#', '########'];
  assertReject(checkGameConfig(cfg), 'map.json', 'rows[1]');
  const cfg2 = valid();
  cfg2.map.rows = [];
  assertReject(checkGameConfig(cfg2), 'map.json', 'rows');
});

test('rechaza un carácter del mapa que no existe en terrain.json', () => {
  const cfg = valid();
  cfg.map.rows[2] = '#...z..#';
  assertReject(checkGameConfig(cfg), 'map.json', 'rows[2][4]');
});

test('rechaza objetos fuera del mapa o sobre celda no caminable', () => {
  const cfg = valid();
  cfg.world.spawn = { posM: [100, 100] };
  assertReject(checkGameConfig(cfg), 'world.json', 'spawn.posM');
  const cfg2 = valid();
  cfg2.world.waterPoints = [{ id: 'w1', posM: [-16, -16], interactRadiusM: 2, color: '#38bdf8' }];
  assertReject(checkGameConfig(cfg2), 'world.json', 'waterPoints[0].posM');
});

test('rechaza un objeto encerrado por roca (inalcanzable desde el spawn)', () => {
  const cfg = valid();
  cfg.map.rows = ['########', '#....#.#', '#...#.##', '#....#.#', '#......#', '#......#', '#......#', '########'];
  assertReject(checkGameConfig(cfg), 'world.json', 'foodNodes[0].posM');
});

test('rechaza un desplazamiento por tick mayor o igual que cellSizeM/2', () => {
  const cfg = valid();
  cfg.species.carn.stats.speedRun = { min: 4, max: 1000 };
  assertReject(checkGameConfig(cfg), 'species.json', 'carn.stats.speedRun.max');
});
