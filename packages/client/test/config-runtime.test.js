// @ts-check
/**
 * ConfigRuntime: carga inicial desde fetch y hot reload por SSE. Además de la
 * validación de esquema, los archivos de juego pasan por las reglas
 * semánticas: primera carga inválida lanza ConfigError con archivo y ruta;
 * una recarga inválida conserva la última config válida y la avisa.
 */
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createConfigRuntime } from '../src/config-runtime.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

import { createFakeSource, createFakeFetch, validSpecies, validBodies, createDataFetch } from '../../sim/test/config-fixtures.js';

test('sin /__events el hot reload se desactiva en silencio (error del EventSource)', async () => {
  /** @type {string[]} */
  const calls = [];
  const fakeSource = createFakeSource();
  const runtime = createConfigRuntime({
    fetchImpl: createFakeFetch(calls),
    eventSourceFactory: () => /** @type {any} */ (fakeSource),
  });
  await runtime.init();
  runtime.startWatching();
  const before = calls.length;
  fakeSource.emit('config-changed', 'entity.json');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.strictEqual(calls.length, before + 1, 'antes del error, el evento sí recarga');
  fakeSource.emit('error', undefined);
  assert.strictEqual(fakeSource.closed, true, 'la conexión se cierra');
  fakeSource.emit('config-changed', 'entity.json');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.strictEqual(calls.length, before + 1, 'después del error no se recarga nada');
  assert.deepStrictEqual(runtime.getErrors(), [], 'sin errores en el overlay');
  runtime.stopWatching();
});

test('si el constructor de EventSource lanza, startWatching no lanza y no registra errores', async () => {
  const runtime = createConfigRuntime({
    fetchImpl: createFakeFetch([]),
    eventSourceFactory: () => {
      throw new Error('sin EventSource');
    },
  });
  await runtime.init();
  runtime.startWatching();
  assert.deepStrictEqual(runtime.getErrors(), []);
  runtime.stopWatching();
});

test('getConfigs devuelve el mapa de especies desempaquetado', async () => {
  const runtime = createConfigRuntime({ fetchImpl: createDataFetch(validBodies()) });
  await runtime.init();
  const cfgs = runtime.getConfigs();
  assert.strictEqual(cfgs.entity.species, 'carnivoro_a');
  assert.strictEqual(cfgs.species.carnivoro_a.growth.timeToAdultSec, 60);
  assert.strictEqual(cfgs.curves.curves.linear.length, 2);
  assert.strictEqual(cfgs.metabolism.stamina.runResumeRatio, 0.25);
  assert.strictEqual(cfgs.foods.fern.amount, 6);
  assert.strictEqual(cfgs.world.waterPoints[0].id, 'water_a');
});

test('species.json con min > max impide el arranque, con archivo y ruta', async () => {
  const bodies = validBodies();
  bodies.species.species.carnivoro_a.stats.health = { min: 5, max: 3 };
  const runtime = createConfigRuntime({ fetchImpl: createDataFetch(bodies) });
  await assert.rejects(
    () => runtime.init(),
    (error) => {
      assert.match(error.message, /species\.json -> carnivoro_a\.stats\.health/);
      return true;
    },
  );
});

test('curves.json con x fuera de orden impide el arranque, con archivo y ruta', async () => {
  const bodies = validBodies();
  bodies.curves = { version: 1, curves: { linear: [[0.5, 0], [1, 1]] } };
  const runtime = createConfigRuntime({ fetchImpl: createDataFetch(bodies) });
  await assert.rejects(
    () => runtime.init(),
    (error) => {
      assert.match(error.message, /curves\.json -> curves\.linear\[0\]\[0\]/);
      return true;
    },
  );
});

test('una recarga inválida conserva la última config válida y avisa con archivo y ruta', async () => {
  const bodies = validBodies();
  const fakeSource = createFakeSource();
  const runtime = createConfigRuntime({
    fetchImpl: createDataFetch(bodies),
    eventSourceFactory: () => /** @type {any} */ (fakeSource),
  });
  await runtime.init();
  runtime.startWatching();
  bodies.species.species.carnivoro_a.stats.health = { min: 5, max: 3 };
  fakeSource.emit('config-changed', 'species.json');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.strictEqual(runtime.get('species').species.carnivoro_a.stats.health.min, 10);
  const errors = runtime.getErrors();
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /species\.json -> carnivoro_a\.stats\.health/);
  runtime.stopWatching();
});

test('al cambiar entity.species se notifica (el juego respawnea el dino)', async () => {
  const bodies = validBodies();
  bodies.species.species.herbivoro_b = validSpecies();
  const fakeSource = createFakeSource();
  const runtime = createConfigRuntime({
    fetchImpl: createDataFetch(bodies),
    eventSourceFactory: () => /** @type {any} */ (fakeSource),
  });
  await runtime.init();
  runtime.startWatching();
  /** @type {Array<[any, any]>} */
  const changes = [];
  runtime.onChange('entity', 'species', (next, prev) => changes.push([next, prev]));
  bodies.entity = { version: 1, species: 'herbivoro_b', startGrowth: 0.2 };
  fakeSource.emit('config-changed', 'entity.json');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepStrictEqual(changes, [['herbivoro_b', 'carnivoro_a']]);
  assert.strictEqual(runtime.getConfigs().entity.startGrowth, 0.2);
  runtime.stopWatching();
});

test('una recarga válida de species se refleja en caliente en getConfigs', async () => {
  const bodies = validBodies();
  const fakeSource = createFakeSource();
  const runtime = createConfigRuntime({
    fetchImpl: createDataFetch(bodies),
    eventSourceFactory: () => /** @type {any} */ (fakeSource),
  });
  await runtime.init();
  runtime.startWatching();
  bodies.species.species.carnivoro_a.growth.timeToAdultSec = 120;
  fakeSource.emit('config-changed', 'species.json');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.strictEqual(runtime.getConfigs().species.carnivoro_a.growth.timeToAdultSec, 120);
  assert.deepStrictEqual(runtime.getErrors(), []);
  runtime.stopWatching();
});

test('la dieta del jugador fuera del enum impide el arranque, con archivo y ruta', async () => {
  const bodies = validBodies();
  bodies.species.species.carnivoro_a.diet = 'omnivoro';
  const runtime = createConfigRuntime({ fetchImpl: createDataFetch(bodies) });
  await assert.rejects(
    () => runtime.init(),
    (error) => {
      assert.match(error.message, /species\.json -> carnivoro_a\.diet/);
      return true;
    },
  );
});

test('una foodNode con comida inexistente impide el arranque, con archivo y ruta', async () => {
  const bodies = validBodies();
  bodies.world.foodNodes[0].food = 'no_existe';
  const runtime = createConfigRuntime({ fetchImpl: createDataFetch(bodies) });
  await assert.rejects(
    () => runtime.init(),
    (error) => {
      assert.match(error.message, /world\.json -> foodNodes\[0\]\.food/);
      return true;
    },
  );
});

test('un id repetido en waterPoints impide el arranque, con archivo y ruta', async () => {
  const bodies = validBodies();
  bodies.world.waterPoints.push({ id: 'water_a', posM: [0, 0], interactRadiusM: 2, color: '#38bdf8' });
  const runtime = createConfigRuntime({ fetchImpl: createDataFetch(bodies) });
  await assert.rejects(
    () => runtime.init(),
    (error) => {
      assert.match(error.message, /world\.json -> waterPoints\[1\]\.id/);
      return true;
    },
  );
});

test('una dieta inválida en foods impide el arranque, con archivo y ruta', async () => {
  const bodies = validBodies();
  bodies.foods.foods.fern.diets = ['omnivoro'];
  const runtime = createConfigRuntime({ fetchImpl: createDataFetch(bodies) });
  await assert.rejects(
    () => runtime.init(),
    (error) => {
      assert.match(error.message, /foods\.json -> foods\.fern\.diets\[0\]/);
      return true;
    },
  );
});

test('un spawn.posM con longitud distinta de 2 impide el arranque, con archivo y ruta', async () => {
  const bodies = validBodies();
  bodies.world.spawn = { posM: [1, 2, 3] };
  const base = createDataFetch(bodies);
  const worldSchema = readFileSync(path.join(root, 'data/schema/world.schema.json'), 'utf8');
  const fetchImpl = /** @type {typeof fetch} */ ((input) => {
    const url = String(input);
    if (url.endsWith('data/schema/world.schema.json')) {
      return Promise.resolve(/** @type {Response} */ (/** @type {unknown} */ ({
        ok: true,
        status: 200,
        text: async () => worldSchema,
      })));
    }
    return base(input);
  });
  const runtime = createConfigRuntime({ fetchImpl });
  await assert.rejects(
    () => runtime.init(),
    (error) => {
      assert.match(error.message, /world\.json -> spawn\.posM/);
      return true;
    },
  );
});

test('una comida encerrada por roca impide el arranque, con archivo y ruta', async () => {
  const bodies = validBodies();
  bodies.map.rows = [
    '########',
    '#....#.#',
    '#...#.##',
    '#....#.#',
    '#......#',
    '#......#',
    '#......#',
    '########',
  ];
  const runtime = createConfigRuntime({ fetchImpl: createDataFetch(bodies) });
  await assert.rejects(
    () => runtime.init(),
    (error) => {
      assert.match(error.message, /world\.json -> foodNodes\[0\]\.posM/);
      assert.match(error.message, /alcanzable/);
      return true;
    },
  );
});
