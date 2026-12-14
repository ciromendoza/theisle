// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import { createInstanceBatch, packInstance, INSTANCE_FLOATS } from '../src/instance-batch.js';

/** @typedef {import('../src/instance-batch.js').Instance} Instance */

/** @type {Instance} */
const RECT = {
  xM: 1.5, yM: -2, wM: 3, hM: 0.5,
  u0: 0, v0: 0, u1: 0.0625, v1: 0.0625,
  r: 1, g: 0, b: 0, a: 1, shape: 0,
};

/** @type {Instance} */
const CIRCLE = {
  xM: 8, yM: 0, wM: 1, hM: 1,
  u0: 0, v0: 0, u1: 0.0625, v1: 0.0625,
  r: 0.5, g: 0.25, b: 0.75, a: 1, shape: 1,
};

/** @type {Instance} */
const SPRITE = {
  xM: 3, yM: -2, wM: 0.25, hM: 0.25,
  u0: 0.25, v0: 0.25, u1: 0.375, v1: 0.375,
  r: 1, g: 1, b: 1, a: 1, shape: 0,
};

test('empaqueta un rect con los 13 valores exactos', () => {
  const arr = new Float32Array(INSTANCE_FLOATS);
  packInstance(arr, 0, RECT);
  assert.deepStrictEqual(
    [...arr],
    [1.5, -2, 3, 0.5, 0, 0, 0.0625, 0.0625, 1, 0, 0, 1, 0],
  );
});

test('empaqueta un círculo con forma 1 y sus colores exactos', () => {
  const arr = new Float32Array(INSTANCE_FLOATS);
  packInstance(arr, 0, CIRCLE);
  assert.deepStrictEqual(
    [...arr],
    [8, 0, 1, 1, 0, 0, 0.0625, 0.0625, 0.5, 0.25, 0.75, 1, 1],
  );
});

test('empaqueta un sprite con sus UV exactas', () => {
  const arr = new Float32Array(INSTANCE_FLOATS * 2);
  packInstance(arr, 1, SPRITE);
  assert.deepStrictEqual(
    [...arr.slice(INSTANCE_FLOATS)],
    [3, -2, 0.25, 0.25, 0.25, 0.25, 0.375, 0.375, 1, 1, 1, 1, 0],
  );
});

test('el flush ocurre exactamente al llenarse la capacidad', () => {
  /** @type {Array<{ count: number, first: number[] }>} */
  const flushes = [];
  const batch = createInstanceBatch({
    capacity: 3,
    onFlush: (data, count) => flushes.push({ count, first: [...data.slice(0, INSTANCE_FLOATS)] }),
  });
  batch.push(RECT);
  batch.push(RECT);
  batch.push(RECT);
  assert.strictEqual(batch.count(), 3);
  assert.deepStrictEqual(flushes, [], '3 instancias caben exactas: sin flush');
  batch.push(CIRCLE);
  assert.deepStrictEqual(flushes.map((f) => f.count), [3], 'la 4ta fuerza un flush de 3');
  assert.deepStrictEqual(flushes[0].first, [1.5, -2, 3, 0.5, 0, 0, 0.0625, 0.0625, 1, 0, 0, 1, 0]);
  assert.strictEqual(batch.count(), 1);
  batch.flush();
  assert.deepStrictEqual(flushes.map((f) => f.count), [3, 1]);
  batch.flush();
  assert.deepStrictEqual(flushes.map((f) => f.count), [3, 1], 'flush con buffer vacío no duplica');
});

test('rechaza capacidades inválidas', () => {
  assert.throws(() => createInstanceBatch({ capacity: 0, onFlush: () => {} }), /capacity/);
  assert.throws(() => createInstanceBatch({ capacity: 1.5, onFlush: () => {} }), /capacity/);
});
