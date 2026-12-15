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

/** Doble de EventSource que registra handlers y respeta close(). */
function createFakeSource() {
  /** @type {Map<string, Array<(e: any) => void>>} */
  const handlers = new Map();
  return {
    closed: false,
    addEventListener(type, cb) {
      handlers.set(type, [...(handlers.get(type) ?? []), cb]);
    },
    close() {
      this.closed = true;
    },
    emit(type, data) {
      if (this.closed) return;
      for (const cb of handlers.get(type) ?? []) cb({ data });
    },
  };
}

/**
 * fetch falso: esquemas mínimos y configs válidas para las cinco configs.
 * @param {string[]} calls
 */
function createFakeFetch(calls) {
  /** @type {typeof fetch} */
  const fakeFetch = (input) => {
    calls.push(String(input));
    const body = String(input).includes('/schema/') ? '{"type":"object"}' : '{"version":1}';
    return Promise.resolve(/** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      status: 200,
      text: async () => body,
    })));
  };
  return fakeFetch;
}

/** Especie válida de prueba. */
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
 * Cuerpos de data/ válidos por nombre de archivo.
 * @returns {Record<string, any>}
 */
function validBodies() {
  return {
    entity: { version: 1, species: 'carnivoro_a', startGrowth: 0 },
    species: { version: 1, species: { carnivoro_a: validSpecies() } },
    curves: { version: 1, curves: { linear: [[0, 0], [1, 1]] } },
    metabolism: {
      version: 1,
      multipliers: {
        hunger: { rest: 0.5, walk: 1, run: 2 },
        thirst: { rest: 0.5, walk: 1, run: 2 },
      },
      hungerDamagePerSec: 1,
      thirstDamagePerSec: 1,
      stamina: {
        runDrainPerSec: 10, regenPerSecRest: 4,
        regenPerSecWalk: 2, runResumeRatio: 0.25,
      },
    },
    sim: { version: 1 },
    foods: validFoodsBody(),
    world: validWorldBody(),
    audio: { version: 1 },
    render: { version: 1 },
    atlas: { version: 1 },
  };
}

/** Foods válido de prueba. */
function validFoodsBody() {
  return {
    version: 1,
    foods: {
      fern: {
        diets: ['herbivore'], amount: 6, hungerPerAmount: 12,
        eatPerSec: 2, respawnSec: 20, interactRadiusM: 1.5, color: '#4ade80',
      },
      carcass_test: {
        diets: ['carnivore'], amount: 8, hungerPerAmount: 10,
        eatPerSec: 2, respawnSec: 25, interactRadiusM: 1.5, color: '#b0563f',
      },
    },
  };
}

/** World válido de prueba. */
function validWorldBody() {
  return {
    version: 1,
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
 * fetch falso con cuerpos por archivo, mutables para simular hot reload.
 * @param {Record<string, any>} bodies
 * @returns {typeof fetch}
 */
function createDataFetch(bodies) {
  return /** @type {typeof fetch} */ ((input) => {
    const url = String(input);
    const body = url.includes('/schema/')
      ? '{"type":"object"}'
      : JSON.stringify(bodies[url.replace(/^.*data\//, '').replace(/\.json$/, '')] ?? { version: 1 });
    return Promise.resolve(/** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      status: 200,
      text: async () => body,
    })));
  });
}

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
