// @ts-check
/**
 * Tinte de día/noche en la escena: el rect de cobertura cubre exactamente el
 * viewport para una cámara dada (función pura) y cuando el tinte tiene
 * alpha 0 no se dibuja el rect (un solo rect extra por frame cuando sí hay).
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import { createFoodNodes } from '../../sim/src/index.js';
import { createScene, tintRectOf } from '../src/scene.js';

/**
 * Renderer stub que registra los lotes de drawRects.
 * @returns {{ calls: Array<any[]>, renderer: any }}
 */
function stubRenderer() {
  /** @type {Array<any[]>} */
  const calls = [];
  return {
    calls,
    renderer: {
      begin: () => {},
      drawRects: (/** @type {any[]} */ batch) => calls.push(batch),
      drawCircles: () => {},
      drawSprites: () => {},
      end: () => {},
      getViewport: () => ({ widthPx: 640, heightPx: 360 }),
      getStats: () => ({ renderer: 'stub', sprites: 0, drawCalls: 0 }),
    },
  };
}

/**
 * Escena mínima (sin grilla ni dino) con un tinte dado.
 * @param {{ color: string, alpha: number, phaseName: string } | null} daylight
 */
function sceneWith(daylight) {
  const world = createWorld({ capacity: 2 });
  const view = {
    getWorld: () => world,
    getLocalEntity: () => 0,
    getLocalPos: () => ({ xM: 0, yM: 0 }),
    getFoodNodes: () => createFoodNodes(),
    getGrid: () => null,
    getDaylight: () => daylight,
    getRenderTick: () => 0,
    getSnapshotTick: () => 0,
    getLocalFacing: () => ({ x: 1, y: 0 }),
  };
  return createScene({
    view: /** @type {any} */ (view),
    getGameConfigs: () => /** @type {any} */ ({ sim: { tickHz: 20 } }),
    getRenderConfig: () => /** @type {any} */ ({
      pixelsPerMeter: 32,
      backgroundColor: '#000000',
      depletedNodeAlpha: 0.3,
      beaconRadiusM: 0.5,
      beaconColor: '#ffffff',
      sittingScale: 0.7,
      facingMarker: { color: '#0b0b0b', radiusFraction: 0.08, offsetFraction: 0.5 },
      hitFlashSec: 0.25,
      hitFlashColor: '#e5484d',
      testSprite: { sprite: 'x', posM: [0, 0] },
    }),
    getAudioConfig: () => /** @type {any} */ ({ events: { beacon: { posM: [0, 0] } } }),
    getAtlas: () => /** @type {any} */ ({ sprites: {} }),
  });
}

test('el rect de cobertura cubre exactamente el viewport', () => {
  const rect = tintRectOf(
    { xM: 3, yM: -2, pixelsPerMeter: 32, backgroundColor: '#000000' },
    { widthPx: 640, heightPx: 360 },
  );
  assert.deepStrictEqual(rect, { xM: 3, yM: -2, wM: 20, hM: 11.25 });
});

test('con alpha 0 no se dibuja el rect de tinte', () => {
  const { calls, renderer } = stubRenderer();
  sceneWith({ color: '#102030', alpha: 0, phaseName: 'noche' }).render(renderer, 1);
  assert.strictEqual(calls.length, 0, 'sin rects dibujados');
});

test('con alpha > 0 se dibuja UN rect de tinte al final, con el color muestreado', () => {
  const { calls, renderer } = stubRenderer();
  sceneWith({ color: '#102030', alpha: 0.5, phaseName: 'noche' }).render(renderer, 1);
  assert.strictEqual(calls.length, 1, 'un solo lote de rects');
  assert.deepStrictEqual(calls[0], [
    { xM: 0, yM: 0, wM: 20, hM: 11.25, color: 'rgba(16, 32, 48, 0.5)' },
  ]);
});

test('sin tinte (null) no se dibuja el rect', () => {
  const { calls, renderer } = stubRenderer();
  sceneWith(null).render(renderer, 1);
  assert.strictEqual(calls.length, 0);
});
