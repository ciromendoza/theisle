// @ts-check
/**
 * Dino sentado en la escena: se dibuja con su sizeM de ancho pero con escala
 * vertical reducida (render.json -> sittingScale); de pie, sin cambios.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import { createFoodNodes, componentsOf } from '../../sim/src/index.js';
import { createScene } from '../src/scene.js';

/** Especie de prueba con sizeM fijo de 2. */
const SPECIES = /** @type {any} */ ({
  diet: 'herbivore',
  stages: [{ name: 'adulto', fromGrowth: 0 }],
  growth: { timeToAdultSec: 60 },
  stats: {
    health: { min: 10, max: 10 }, stamina: { min: 10, max: 10 },
    speedWalk: { min: 2, max: 2 }, speedRun: { min: 4, max: 4 },
    mass: { min: 1, max: 1 }, sizeM: { min: 2, max: 2 }, biteDamage: { min: 2, max: 8 },
  },
  metabolism: {
    hungerCapacity: { min: 100, max: 100 }, thirstCapacity: { min: 100, max: 100 },
    hungerDrainPerSec: { min: 1, max: 1 }, thirstDrainPerSec: { min: 1, max: 1 },
  },
  color: '#5fa865',
});

/**
 * Escena con un dino (sin terreno) y renderer stub que captura drawRects.
 * @param {number} sittingScale
 */
function sceneWith(sittingScale) {
  const world = createWorld({ capacity: 2 });
  const entity = world.createEntity();
  componentsOf(world).speciesName[entity] = 'herb';
  const view = {
    getWorld: () => world,
    getLocalEntity: () => entity,
    getLocalPos: () => ({ xM: world.components.pos[entity * 2], yM: world.components.pos[entity * 2 + 1] }),
    getFoodNodes: () => createFoodNodes(),
    getGrid: () => null,
    getDaylight: () => null,
    getRenderTick: () => 0,
    getSnapshotTick: () => 0,
    getLocalFacing: () => ({ x: 1, y: 0 }),
  };
  const scene = createScene({
    view: /** @type {any} */ (view),
    getGameConfigs: () => /** @type {any} */ ({ species: { herb: SPECIES }, curves: { curves: {} }, sim: { tickHz: 20 } }),
    getRenderConfig: () => /** @type {any} */ ({
      pixelsPerMeter: 32,
      backgroundColor: '#000000',
      depletedNodeAlpha: 0.3,
      beaconRadiusM: 0.5,
      beaconColor: '#ffffff',
      sittingScale,
      facingMarker: { color: '#0b0b0b', radiusFraction: 0.08, offsetFraction: 0.5 },
      hitFlashSec: 0.25,
      hitFlashColor: '#e5484d',
      testSprite: { sprite: 'x', posM: [0, 0] },
    }),
    getAudioConfig: () => /** @type {any} */ ({ events: { beacon: { posM: [0, 0] } } }),
    getAtlas: () => /** @type {any} */ ({ sprites: {} }),
  });
  /** @type {Array<any[]>} */
  const calls = [];
  const renderer = {
    begin: () => {},
    drawRects: (/** @type {any[]} */ batch) => calls.push(batch),
    drawCircles: () => {},
    drawSprites: () => {},
    end: () => {},
    getViewport: () => ({ widthPx: 640, heightPx: 360 }),
    getStats: () => ({ renderer: 'stub', sprites: 0, drawCalls: 0 }),
  };
  return { world, scene, renderer, calls };
}

test('de pie el dino se dibuja con sizeM sin escalar', () => {
  const { scene, renderer, calls } = sceneWith(0.7);
  scene.render(renderer, 1);
  assert.deepStrictEqual(calls[0], [{ xM: 0, yM: 0, wM: 2, hM: 2, color: '#5fa865' }]);
});

test('sentado el dino se dibuja con escala vertical sittingScale', () => {
  const { world, scene, renderer, calls } = sceneWith(0.7);
  componentsOf(world).isSitting[0] = 1;
  scene.render(renderer, 1);
  assert.deepStrictEqual(calls[0], [{ xM: 0, yM: 0, wM: 2, hM: 2 * 0.7, color: '#5fa865' }]);
});
