// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import { rectToUv } from '../src/atlas-uv.js';

test('UV de un sprite en el origen del atlas', () => {
  assert.deepStrictEqual(
    rectToUv({ x: 0, y: 0, w: 16, h: 8 }, 64),
    { u0: 0, v0: 0, u1: 0.25, v1: 0.125 },
  );
});

test('UV correcta en los bordes derecho e inferior del atlas', () => {
  assert.deepStrictEqual(
    rectToUv({ x: 48, y: 56, w: 16, h: 8 }, 64),
    { u0: 0.75, v0: 0.875, u1: 1, v1: 1 },
  );
});

test('UV de un sprite interior con fracciones exactas', () => {
  assert.deepStrictEqual(
    rectToUv({ x: 8, y: 24, w: 8, h: 8 }, 32),
    { u0: 0.25, v0: 0.75, u1: 0.5, v1: 1 },
  );
});
