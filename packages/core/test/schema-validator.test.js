// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import { validateSchema, formatErrors } from '../src/schema-validator.js';

/** Esquema de ejemplo para las pruebas (subconjunto soportado). */
const schema = {
  type: 'object',
  required: ['version', 'speedMps'],
  additionalProperties: false,
  properties: {
    version: { type: 'integer', minimum: 1 },
    speedMps: { type: 'number', minimum: 0.1, maximum: 100 },
    color: { type: 'string', default: '#4fd1c5' },
    flag: { type: 'boolean' },
    posM: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
    listener: {
      type: 'object',
      additionalProperties: false,
      properties: {
        pan: { type: 'string', enum: ['equal_power', 'linear'], default: 'equal_power' },
        refDistanceM: { type: 'number', minimum: 0.1, default: 4 },
      },
    },
    tuning: {
      type: 'object',
      additionalProperties: false,
      properties: { gain: { type: 'number', default: 0.5 } },
      default: {},
    },
  },
};

test('acepta una config valida y la devuelve con defaults', () => {
  const r = validateSchema({ version: 1, speedMps: 5, listener: {} }, schema);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.errors.length, 0);
  assert.strictEqual(r.value.speedMps, 5);
});

test('rechaza un tipo incorrecto e indica la ruta', () => {
  const r = validateSchema({ version: 1, speedMps: 'rapido' }, schema);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors.length, 1);
  assert.strictEqual(r.errors[0].path, 'speedMps');
  assert.match(r.errors[0].message, /number/);
  assert.match(formatErrors('entity.json', r.errors), /entity\.json -> speedMps/);
});

test('rechaza una propiedad requerida faltante e indica la ruta', () => {
  const r = validateSchema({ version: 1 }, schema);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors[0].path, 'speedMps');
  assert.match(r.errors[0].message, /requerida/);
});

test('rechaza valores fuera de rango con minimum y maximum', () => {
  const bajo = validateSchema({ version: 1, speedMps: 0 }, schema);
  assert.strictEqual(bajo.ok, false);
  assert.strictEqual(bajo.errors[0].path, 'speedMps');
  assert.match(bajo.errors[0].message, /minimo/);
  const alto = validateSchema({ version: 1, speedMps: 200 }, schema);
  assert.strictEqual(alto.ok, false);
  assert.match(alto.errors[0].message, /maximo/);
});

test('rechaza propiedades no permitidas con additionalProperties:false', () => {
  const r = validateSchema({ version: 1, speedMps: 5, extra: 1 }, schema);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors[0].path, 'extra');
  assert.match(r.errors[0].message, /no permitida/);
});

test('rechaza un valor fuera del enum con la ruta anidada', () => {
  const r = validateSchema(
    { version: 1, speedMps: 5, listener: { pan: 'hrtf' } },
    schema,
  );
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors[0].path, 'listener.pan');
  assert.match(r.errors[0].message, /permitido/);
});

test('rechaza un entero con fraccion', () => {
  const r = validateSchema({ version: 1.5, speedMps: 5 }, schema);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors[0].path, 'version');
  assert.match(r.errors[0].message, /integer/);
});

test('valida los elementos de un arreglo con la ruta posM[i]', () => {
  const r = validateSchema({ version: 1, speedMps: 5, posM: [1, 'x'] }, schema);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors[0].path, 'posM[1]');
  assert.match(r.errors[0].message, /number/);
});

test('rechaza un arreglo mas corto que minItems e indica archivo y ruta', () => {
  const r = validateSchema({ version: 1, speedMps: 5, posM: [1] }, schema);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors[0].path, 'posM');
  assert.match(r.errors[0].message, /minimo/);
  assert.match(formatErrors('audio.json', r.errors), /audio\.json -> posM/);
});

test('rechaza un arreglo mas largo que maxItems e indica archivo y ruta', () => {
  const r = validateSchema({ version: 1, speedMps: 5, posM: [1, 2, 3] }, schema);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors[0].path, 'posM');
  assert.match(r.errors[0].message, /maximo/);
  assert.match(formatErrors('audio.json', r.errors), /audio\.json -> posM/);
});

test('acepta un arreglo con la longitud exacta de minItems y maxItems', () => {
  const r = validateSchema({ version: 1, speedMps: 5, posM: [8, 0] }, schema);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.errors.length, 0);
  assert.deepStrictEqual(r.value.posM, [8, 0]);
});

test('aplica los defaults del esquema, tambien anidados y en objetos ausentes', () => {
  const r = validateSchema({ version: 1, speedMps: 5, listener: {} }, schema);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.value.color, '#4fd1c5');
  assert.strictEqual(r.value.listener.pan, 'equal_power');
  assert.strictEqual(r.value.listener.refDistanceM, 4);
  assert.strictEqual(r.value.tuning.gain, 0.5);
});

test('rechaza una raiz con tipo incorrecto', () => {
  const r = validateSchema(42, schema);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors[0].path, '');
  assert.match(formatErrors('sim.json', r.errors), /^sim\.json: /);
});

test('rechaza tipos de esquema no soportados', () => {
  const r = validateSchema({ a: 1 }, { type: 'object', properties: { a: { type: 'tuple' } } });
  assert.strictEqual(r.ok, false);
  assert.match(r.errors[0].message, /no soportado/);
});

/** Esquema con claves dinámicas: additionalProperties como esquema. */
const speciesSchema = {
  type: 'object',
  required: ['species'],
  additionalProperties: false,
  properties: {
    species: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        required: ['diet', 'stats'],
        properties: {
          diet: { type: 'string', enum: ['carnivoro', 'herbivoro'] },
          stats: {
            type: 'object',
            required: ['health'],
            properties: {
              health: {
                type: 'object',
                required: ['max'],
                properties: {
                  max: { type: 'number', minimum: 1 },
                  regen: { type: 'number', default: 0 },
                },
              },
            },
          },
        },
      },
    },
  },
};

test('valida un mapa de claves dinamicas y aplica los defaults de su esquema', () => {
  const r = validateSchema({
    species: {
      carnivoro_a: { diet: 'carnivoro', stats: { health: { max: 10 } } },
      herbivoro_b: { diet: 'herbivoro', stats: { health: { max: 5, regen: 1 } } },
    },
  }, speciesSchema);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.errors.length, 0);
  assert.strictEqual(r.value.species.carnivoro_a.stats.health.regen, 0);
  assert.strictEqual(r.value.species.herbivoro_b.stats.health.regen, 1);
});

test('rechaza un tipo incorrecto en una clave dinamica con la ruta completa', () => {
  const r = validateSchema({
    species: { carnivoro_a: { diet: 'carnivoro', stats: { health: { max: 'alto' } } } },
  }, speciesSchema);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors[0].path, 'species.carnivoro_a.stats.health.max');
  assert.match(formatErrors('species.json', r.errors),
    /species\.json -> species\.carnivoro_a\.stats\.health\.max: se esperaba number/);
});

test('rechaza un campo faltante en una clave dinamica e indica archivo y ruta', () => {
  const r = validateSchema({
    species: { carnivoro_a: { stats: { health: { max: 10 } } } },
  }, speciesSchema);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.errors[0].path, 'species.carnivoro_a.diet');
  assert.match(formatErrors('species.json', r.errors),
    /species\.json -> species\.carnivoro_a\.diet: falta la propiedad requerida/);
});
