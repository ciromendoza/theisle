// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import { ConfigStore, ConfigError } from '../src/config-store.js';

const entitySchema = {
  type: 'object',
  required: ['version', 'speedMps'],
  additionalProperties: false,
  properties: {
    version: { type: 'integer', minimum: 1 },
    speedMps: { type: 'number', minimum: 0, maximum: 100 },
    color: { type: 'string', default: '#ffffff' },
    events: {
      type: 'object',
      additionalProperties: false,
      properties: {
        beacon: {
          type: 'object',
          additionalProperties: false,
          properties: { gain: { type: 'number', minimum: 0, maximum: 1, default: 1 } },
        },
      },
    },
  },
};

/**
 * @param {() => string} read
 */
function makeStore(read) {
  return new ConfigStore({ fileName: 'entity.json', schema: entitySchema, read });
}

test('carga una config valida y aplica defaults', async () => {
  const store = makeStore(() => '{"version":1,"speedMps":5}');
  assert.strictEqual(await store.load(), true);
  assert.strictEqual(store.get('speedMps'), 5);
  assert.strictEqual(store.get('color'), '#ffffff');
});

test('get() resuelve rutas anidadas con puntos', async () => {
  const store = makeStore(() => '{"version":1,"speedMps":5,"events":{"beacon":{"gain":0.5}}}');
  await store.load();
  assert.strictEqual(store.get('events.beacon.gain'), 0.5);
  assert.strictEqual(store.get('events.beacon.nada'), undefined);
});

test('rechaza un JSON invalido inicial e indica archivo y ruta', async () => {
  const store = makeStore(() => '{"version":1,"speedMps":"rapido"}');
  await assert.rejects(store.load(), (e) => {
    assert.ok(e instanceof ConfigError);
    assert.match(e.message, /entity\.json/);
    assert.match(e.message, /speedMps/);
    return true;
  });
});

test('rechaza JSON con sintaxis invalida inicial', async () => {
  const store = makeStore(() => '{no es json');
  await assert.rejects(store.load(), /entity\.json/);
});

test('notifica a onChange cuando cambia speedMps', async () => {
  let text = '{"version":1,"speedMps":5}';
  const store = makeStore(() => text);
  await store.load();
  /** @type {Array<[number, number]>} */
  const calls = [];
  store.onChange('speedMps', (next, prev) => calls.push([next, prev]));
  text = '{"version":1,"speedMps":9}';
  await store.load();
  assert.deepStrictEqual(calls, [[9, 5]]);
  text = '{"version":1,"speedMps":9,"color":"#123456"}';
  await store.load();
  assert.deepStrictEqual(calls, [[9, 5]]);
});

test('una recarga invalida conserva la ultima config valida y expone el error', async () => {
  let text = '{"version":1,"speedMps":5}';
  const store = makeStore(() => text);
  await store.load();
  /** @type {string[]} */
  const seen = [];
  store.onError((e) => seen.push(e.message));
  text = '{"version":1}';
  assert.strictEqual(await store.load(), false);
  assert.strictEqual(store.get('speedMps'), 5);
  assert.ok(store.lastError instanceof ConfigError);
  assert.match(store.lastError.message, /speedMps/);
  assert.strictEqual(seen.length, 1);
});

test('fail con file propio por error usa ese archivo en el mensaje', () => {
  const store = new ConfigStore({ fileName: 'map.json', schema: { type: 'object' }, read: async () => '{}' });
  assert.throws(
    () => store.fail([{ file: 'world.json', path: 'spawn.posM', message: 'fuera del mapa' }]),
    (error) => {
      assert.match(error.message, /world\.json -> spawn\.posM: fuera del mapa/);
      return true;
    },
  );
});
