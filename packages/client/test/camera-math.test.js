// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import { worldToClip, cameraUniforms } from '../src/camera-math.js';

test('punto en el centro de la cámara da clip (0, 0)', () => {
  const camera = { xM: 10, yM: 5, pixelsPerMeter: 32 };
  const viewport = { widthPx: 320, heightPx: 160 };
  const p = worldToClip(10, 5, camera, viewport);
  assert.strictEqual(p.x, 0);
  assert.strictEqual(p.y, 0);
});

test('bordes del viewport con valores exactos', () => {
  const camera = { xM: 0, yM: 0, pixelsPerMeter: 32 };
  const viewport = { widthPx: 256, heightPx: 256 };
  assert.deepStrictEqual(worldToClip(0, 0, camera, viewport), { x: 0, y: 0 });
  assert.deepStrictEqual(worldToClip(4, 0, camera, viewport), { x: 1, y: 0 });
  assert.deepStrictEqual(worldToClip(0, 4, camera, viewport), { x: 0, y: -1 });
  assert.deepStrictEqual(worldToClip(-2, -2, camera, viewport), { x: -0.5, y: 0.5 });
});

test('la cámara desplazada resta su posición antes de escalar', () => {
  const camera = { xM: 2, yM: -1, pixelsPerMeter: 32 };
  const viewport = { widthPx: 256, heightPx: 256 };
  assert.deepStrictEqual(worldToClip(2, -1, camera, viewport), { x: 0, y: 0 });
  assert.deepStrictEqual(worldToClip(2.5, -1.5, camera, viewport), { x: 0.125, y: 0.125 });
});

test('cameraUniforms expone viewport, cámara y escala', () => {
  const camera = { xM: 1.5, yM: -2, pixelsPerMeter: 32 };
  const viewport = { widthPx: 256, heightPx: 128 };
  assert.deepStrictEqual(cameraUniforms(camera, viewport), {
    viewportW: 256,
    viewportH: 128,
    camXM: 1.5,
    camYM: -2,
    ppm: 32,
  });
});
