// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import { evalCurve, statAt, stageOf, nextGrowth } from '../src/curves.js';

/** Curvas de prueba con valores binarios exactos. */
const curves = {
  s: [[0, 0], [0.25, 0.5], [1, 1]],
  linear: [[0, 0], [1, 1]],
};

test('evalCurve da los valores exactos en los puntos y entre puntos', () => {
  assert.strictEqual(evalCurve(curves.s, 0), 0);
  assert.strictEqual(evalCurve(curves.s, 0.25), 0.5);
  assert.strictEqual(evalCurve(curves.s, 1), 1);
  assert.strictEqual(evalCurve(curves.s, 0.125), 0.25);
  assert.strictEqual(evalCurve(curves.s, 0.625), 0.75);
});

test('evalCurve recorta x fuera de rango', () => {
  assert.strictEqual(evalCurve(curves.s, -10), 0);
  assert.strictEqual(evalCurve(curves.s, 10), 1);
});

test('statAt interpola min..max con la curva lineal', () => {
  const field = { min: 2, max: 6 };
  assert.strictEqual(statAt(field, 0, curves), 2);
  assert.strictEqual(statAt(field, 0.25, curves), 3);
  assert.strictEqual(statAt(field, 1, curves), 6);
});

test('statAt usa la curva nombrada', () => {
  const field = { min: 2, max: 6, curve: 's' };
  assert.strictEqual(statAt(field, 0.25, curves), 4);
  assert.strictEqual(statAt(field, 0.125, curves), 3);
});

test('stageOf da el nombre correcto exactamente en los límites', () => {
  const stages = [
    { name: 'cria', fromGrowth: 0 },
    { name: 'juvenil', fromGrowth: 0.25 },
    { name: 'adulto', fromGrowth: 0.75 },
  ];
  assert.strictEqual(stageOf(stages, 0), 'cria');
  assert.strictEqual(stageOf(stages, 0.2499), 'cria');
  assert.strictEqual(stageOf(stages, 0.25), 'juvenil');
  assert.strictEqual(stageOf(stages, 0.75), 'adulto');
  assert.strictEqual(stageOf(stages, 1), 'adulto');
});

test('nextGrowth avanza dt / timeToAdultSec y topea en 1', () => {
  assert.strictEqual(nextGrowth(0, 1, 60), 1 / 60);
  assert.strictEqual(nextGrowth(0.5, 30, 60), 1);
  assert.strictEqual(nextGrowth(0.999, 10, 60), 1);
});
