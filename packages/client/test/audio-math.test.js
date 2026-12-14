// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import { spatialGain, spatialPan, spatialize } from '../src/audio-math.js';

/** Parámetros de prueba (equivalen a data/audio.json validado). */
const P = {
  refDistanceM: 4,
  maxDistanceM: 60,
  audibleRadiusM: 40,
  fadeStartRatio: 0.6,
};

/**
 * @param {number} a
 * @param {number} b
 */
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('la ganancia maxima es 1 (dentro de refDistanceM) y nunca la supera', () => {
  assert.ok(near(spatialGain(0, P), 1));
  assert.ok(near(spatialGain(P.refDistanceM, P), 1));
  for (let d = 0; d <= 200; d += 0.5) {
    assert.ok(spatialGain(d, P) <= 1 + 1e-12, `ganancia > 1 en d=${d}`);
  }
});

test('la ganancia es 0 exactamente en audibleRadiusM y mas alla', () => {
  assert.strictEqual(spatialGain(P.audibleRadiusM, P), 0);
  assert.strictEqual(spatialGain(P.audibleRadiusM + 1, P), 0);
});

test('la curva inversa usa d = max(d, refDistanceM)', () => {
  assert.ok(near(spatialGain(1, P), 1));
  assert.ok(near(spatialGain(2, P), 1));
  assert.ok(near(spatialGain(8, P), P.refDistanceM / 8));
  assert.ok(near(spatialGain(40 * 0.5999, P), P.refDistanceM / (40 * 0.5999)));
});

test('el fundido lineal baja a 0 entre fadeStartRatio*audibleRadiusM y audibleRadiusM', () => {
  const fadeStart = P.fadeStartRatio * P.audibleRadiusM;
  const mid = (fadeStart + P.audibleRadiusM) / 2;
  assert.ok(near(spatialGain(mid, P), 0.5 * (P.refDistanceM / mid)));
  assert.ok(near(spatialGain(fadeStart + 1e-9, P), P.refDistanceM / (fadeStart + 1e-9)));
  assert.ok(spatialGain(mid, P) < spatialGain(fadeStart, P));
});

test('el tope maxDistanceM limita la caida de la curva inversa', () => {
  const q = { ...P, audibleRadiusM: 500, fadeStartRatio: 1 };
  assert.ok(near(spatialGain(200, q), P.refDistanceM / P.maxDistanceM));
});

test('pan 0 con la fuente alineada en x (dx = 0)', () => {
  assert.strictEqual(spatialize(0, 10, P).pan, 0);
  assert.strictEqual(spatialize(0, -3, P).pan, 0);
});

test('el signo del pan sigue al desplazamiento horizontal', () => {
  assert.ok(spatialize(5, 0, P).pan > 0);
  assert.ok(spatialize(-5, 0, P).pan < 0);
  assert.ok(spatialize(5, 7, P).pan > 0);
  assert.ok(spatialize(-5, 7, P).pan < 0);
});

test('pan = dx / max(d, refDistanceM), limitado a [-1, 1]', () => {
  assert.ok(near(spatialPan(3, 3, P), 0.75));
  assert.ok(near(spatialize(10, 0, P).pan, 1));
  for (let dx = -50; dx <= 50; dx += 1) {
    for (const dy of [-30, -5, 0, 7, 40]) {
      const { pan } = spatialize(dx, dy, P);
      assert.ok(pan >= -1 && pan <= 1, `pan=${pan} con dx=${dx}, dy=${dy}`);
    }
  }
});
