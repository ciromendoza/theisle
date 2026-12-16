// @ts-check
/**
 * Suavizado del error de reconciliación: un error chico decae sin saltos (el
 * display nunca salta: el offset va de error a cero); un error mayor que
 * reconcileSnapDistanceM salta directo (offset cero).
 */
import test from 'node:test';
import assert from 'node:assert';
import { createSmoothing } from '../src/smoothing.js';

test('error chico: el display decae sin saltos hacia la predicha', () => {
  const s = createSmoothing({ smoothSec: 0.2, snapDistanceM: 3 });
  const mode = s.setError(0.4, -0.3); // error 0.5 m
  assert.strictEqual(mode, 'smooth');
  let shownX = 0.4;
  let shownY = -0.3;
  let prevDist = Math.hypot(shownX, shownY);
  for (let i = 0; i < 10; i += 1) {
    s.step(0.02);
    const off = s.getOffset();
    shownX = off.x;
    shownY = off.y;
    const dist = Math.hypot(shownX, shownY);
    assert.ok(dist <= prevDist + 1e-12, 'decae monotono, sin rebotes');
    assert.ok(dist < 0.5 || i > 0, 'sin saltos hacia afuera');
    prevDist = dist;
  }
  const off = s.getOffset();
  assert.ok(Math.hypot(off.x, off.y) < 0.06, 'casi en cero tras 0.2 s');
  assert.ok(Math.abs(off.x / 0.4 - off.y / -0.3) < 0.01, 'decae proporcional');
});

test('error mayor que reconcileSnapDistanceM salta (offset cero)', () => {
  const s = createSmoothing({ smoothSec: 0.2, snapDistanceM: 3 });
  const mode = s.setError(4, 0); // 4 m > 3 m
  assert.strictEqual(mode, 'snap');
  assert.deepStrictEqual(s.getOffset(), { x: 0, y: 0 }, 'sin desplazamiento: salto');
  s.step(0.1);
  assert.deepStrictEqual(s.getOffset(), { x: 0, y: 0 });
});

test('sin error no hay corrección y el offset queda en cero', () => {
  const s = createSmoothing({ smoothSec: 0.2, snapDistanceM: 3 });
  assert.strictEqual(s.setError(0, 0), 'none');
  assert.deepStrictEqual(s.getOffset(), { x: 0, y: 0 });
});

test('un error justo en el umbral suaviza (estrictamente mayor salta)', () => {
  const s = createSmoothing({ smoothSec: 0.2, snapDistanceM: 3 });
  assert.strictEqual(s.setError(0, 3), 'smooth');
  const s2 = createSmoothing({ smoothSec: 0.2, snapDistanceM: 3 });
  assert.strictEqual(s2.setError(0, 3.01), 'snap');
});
