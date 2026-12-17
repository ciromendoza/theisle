// @ts-check
/**
 * Escena de combate (M5b1) sobre DOM/renderer falsos:
 * M2 — la marca del dino LOCAL sigue la última dirección NO nula del input al
 * instante, sin esperar ningún snapshot; los remotos toman la orientación del
 * snapshot (escalón). M1 — el centinela lastDamagedTick = -1 NUNCA destella.
 * M4 — el destello de los remotos mira el tick de render (renderServerTime ×
 * tickHz) y el del dino local el tick del último snapshot: un render anterior
 * al tick de la mordida NO destella; uno posterior sí, mientras dure
 * hitFlashSec.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import { componentsOf, createFoodNodes, createGameHost } from '../../sim/src/index.js';
import { createScene } from '../src/scene.js';
import { createLocalGameView } from '../src/game-view.js';
import { validGameConfigs } from '../../sim/test/config-fixtures.js';

const TICK_HZ = 20;

/** Escena con un dino 'herb' (world) y ticks de render controlables. */
function sceneWith(cfgs, setup) {
  cfgs.render.testSprite = { sprite: 'x', posM: [0, 0] };
  const world = createWorld({ capacity: 8 });
  const entity = world.createEntity();
  const c = componentsOf(world);
  c.speciesName[entity] = 'herb';
  const ticks = { render: 0, snapshot: 0, facing: { x: 1, y: 0 } };
  const view = {
    getWorld: () => world,
    getLocalEntity: () => entity,
    getLocalPos: () => ({ xM: world.components.pos[entity * 2], yM: 0 }),
    getFoodNodes: () => createFoodNodes(),
    getGrid: () => null,
    getDaylight: () => null,
    getRenderTick: () => ticks.render,
    getSnapshotTick: () => ticks.snapshot,
    getLocalFacing: () => ticks.facing,
  };
  setup(world, c, entity, ticks);
  const scene = createScene({
    view: /** @type {any} */ (view),
    getGameConfigs: () => cfgs,
    getRenderConfig: () => /** @type {any} */ (cfgs.render),
    getAudioConfig: () => /** @type {any} */ ({ events: { beacon: { posM: [0, 0] } } }),
    getAtlas: () => /** @type {any} */ ({ sprites: {} }),
  });
  /** @type {any[]} */
  const rects = [];
  /** @type {any[]} */
  const circles = [];
  const renderer = {
    begin: () => {},
    drawRects: (/** @type {any[]} */ batch) => rects.push(...batch),
    drawCircles: (/** @type {any[]} */ batch) => circles.push(...batch),
    drawSprites: () => {},
    end: () => {},
    getViewport: () => ({ widthPx: 640, heightPx: 360 }),
    getStats: () => ({ renderer: 'stub', sprites: 0, drawCalls: 0 }),
  };
  scene.render(/** @type {any} */ (renderer), 0);
  return { rects, circles, ticks, entity, world };
}

test('M2: la marca del dino local sigue el input al instante, sin snapshot', () => {
  const cfgs = validGameConfigs();
  cfgs.render.testSprite = { sprite: 'x', posM: [0, 0] };
  const gameHost = createGameHost({ getGameConfigs: () => cfgs });
  const view = createLocalGameView({ getGameConfigs: () => cfgs, gameHost });
  const scene = createScene({
    view,
    getGameConfigs: () => cfgs,
    getRenderConfig: () => /** @type {any} */ (cfgs.render),
    getAudioConfig: () => /** @type {any} */ ({ events: { beacon: { posM: [0, 0] } } }),
    getAtlas: () => /** @type {any} */ ({ sprites: {} }),
  });
  /** @type {any[]} */
  const circles = [];
  const renderer = {
    begin: () => {},
    drawRects: () => {},
    drawCircles: (/** @type {any[]} */ batch) => circles.push(...batch),
    drawSprites: () => {},
    end: () => {},
    getViewport: () => ({ widthPx: 640, heightPx: 360 }),
    getStats: () => ({ renderer: 'stub', sprites: 0, drawCalls: 0 }),
  };
  view.pushInput({ x: 0, y: 1 }); // sin advance ni snapshot alguno
  scene.render(/** @type {any} */ (renderer), 0);
  const marker = circles.find((ci) => ci.color === cfgs.render.facingMarker.color);
  assert.ok(marker, 'la marca se dibuja');
  // sizeM del host = 2 ⇒ borde a offsetFraction×sizeM = 1 hacia abajo (+y).
  assert.ok(Math.abs(marker.xM) < 1e-9 && Math.abs(marker.yM - 1) < 1e-9, `marca abajo (${marker.xM}, ${marker.yM})`);
});

test('M1: un dino recién aparecido (lastDamagedTick = -1) NUNCA destella', () => {
  const cfgs = validGameConfigs();
  const out = sceneWith(cfgs, (world, c, e, ticks) => {
    assert.strictEqual(c.lastDamagedTick[e], -1, 'centinela intacto');
    ticks.render = 1000;
  });
  const rect = out.rects.find((r) => r.wM > 0);
  assert.strictEqual(rect.color, cfgs.species.herb.color, 'sin destello con el centinela');
});

test('M4: render anterior al tick de la mordida NO destella; posterior sí; la ventana es hitFlashSec', () => {
  const cfgs = validGameConfigs();
  const flash = (/** @type {number} */ render, /** @type {number} */ snapshot) => {
    const out = sceneWith(cfgs, (world, c, e, ticks) => {
      c.lastDamagedTick[e] = 10;
      ticks.render = render;
      ticks.snapshot = snapshot;
    });
    return out.rects.find((r) => r.wM > 0).color;
  };
  const hit = cfgs.render.hitFlashColor;
  const base = cfgs.species.herb.color;
  // El dino LOCAL mira el tick del último snapshot (M4).
  assert.strictEqual(flash(99, 9), base, 'snapshot anterior al tick: NO destella');
  assert.strictEqual(flash(99, 10), hit, 'snapshot == tick de la mordida: destella');
  assert.strictEqual(flash(99, 14.99), hit, 'dentro de la ventana (0.25 s): destella');
  assert.strictEqual(flash(99, 15), base, 'tick 15 = 0.25 s después: la ventana terminó');
});

test('M4: un dino remoto mira el tick de render (renderServerTime × tickHz), y su marca sale del snapshot', () => {
  const cfgs = validGameConfigs();
  const out = sceneWith(cfgs, (world, c, e, ticks) => {
    ticks.facing = { x: 1, y: 0 };
    ticks.render = 9;
    ticks.snapshot = 99;
    // Segundo dino "remoto" (no el local): dañado en tick 10, mirando +y.
    const r = world.createEntity();
    c.speciesName[r] = 'herb';
    c.facingX[r] = 0;
    c.facingY[r] = 1;
    c.lastDamagedTick[r] = 10;
  });
  const hit = cfgs.render.hitFlashColor;
  const base = cfgs.species.herb.color;
  const rects = out.rects.filter((r) => r.wM > 0);
  const remoto = rects[1];
  assert.strictEqual(remoto.color, base, 'render 9 < tick de la mordida 10: NO destella');
  // La marca del remoto sale del snapshot (facing +y ⇒ abajo del centro).
  const marcadas = out.circles.filter((ci) => ci.color === cfgs.render.facingMarker.color);
  assert.ok(Math.abs(marcadas[1].xM) < 1e-9 && marcadas[1].yM > 0, 'marca del remoto hacia +y');
  // Y con el render DENTRO de la ventana (tick 11) destella.
  const dentro = sceneWith(cfgs, (world, c, e, ticks) => {
    ticks.render = 11;
    ticks.snapshot = 99;
    const r = world.createEntity();
    c.speciesName[r] = 'herb';
    c.lastDamagedTick[r] = 10;
  });
  assert.strictEqual(dentro.rects.filter((r) => r.wM > 0)[1].color, hit, 'render 11 > 10: destella');
});
