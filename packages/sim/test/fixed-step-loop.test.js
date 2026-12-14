// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import { createFixedStepLoop } from '../src/fixed-step-loop.js';

/** Config fija de prueba: 20 Hz (dt = 0.05 s) y tope de 5 pasos por frame. */
const simConfig = () => ({ tickHz: 20, maxStepsPerFrame: 5 });

/**
 * @param {number[]} sequence
 * @returns {number[]} pasos ejecutados en cada avance
 */
function runSequence(sequence) {
  /** @type {number[]} */
  const steps = [];
  const loop = createFixedStepLoop({ step: () => {}, simConfig });
  for (const elapsed of sequence) steps.push(loop.advance(elapsed).steps);
  return steps;
}

test('la misma secuencia de tiempos produce la misma cantidad de pasos', () => {
  const sequence = [0.02, 0.04, 0.1, 0.03, 0.07, 0.05, 0.01, 0.2, 0, 0.31];
  assert.deepStrictEqual(runSequence(sequence), runSequence(sequence));
});

test('acumula restos entre frames hasta completar un paso', () => {
  assert.deepStrictEqual(runSequence([0.03, 0.03, 0.03]), [0, 1, 0]);
});

test('avances exactos de un paso ejecutan un paso cada uno', () => {
  assert.deepStrictEqual(runSequence([0.05, 0.05, 0.05, 0.05, 0.05]), [1, 1, 1, 1, 1]);
});

test('respeta maxStepsPerFrame y descarta el exceso de deuda', () => {
  /** @type {number[]} */
  const calls = [];
  const loop = createFixedStepLoop({ step: () => calls.push(1), simConfig });
  const result = loop.advance(1);
  assert.strictEqual(result.steps, 5);
  assert.strictEqual(calls.length, 5);
  assert.ok(result.alpha >= 0 && result.alpha < 1);
});

test('alpha queda siempre en [0, 1)', () => {
  const loop = createFixedStepLoop({ step: () => {}, simConfig });
  for (const elapsed of [0, 0.01, 0.05, 0.123, 1.5, 0]) {
    const { alpha } = loop.advance(elapsed);
    assert.ok(alpha >= 0 && alpha < 1);
  }
});

test('lee tickHz y maxStepsPerFrame de la config en cada avance', () => {
  /** @type {{ tickHz: number, maxStepsPerFrame: number }} */
  let cfg = { tickHz: 20, maxStepsPerFrame: 5 };
  const loop = createFixedStepLoop({ step: () => {}, simConfig: () => cfg });
  assert.strictEqual(loop.advance(1).steps, 5);
  cfg = { tickHz: 10, maxStepsPerFrame: 3 };
  assert.strictEqual(loop.advance(1).steps, 3);
});
