// @ts-check
/**
 * Predictor: reconciliación pura. Sin divergencia, la posición predicha es
 * EXACTA (f32) a la del servidor tras re-aplicar; con una divergencia (otra
 * velocidad en el servidor), converge; las entradas perdidas (huecos de seq)
 * no rompen nada. Igualdad EXACTA contra un host real con la especie de
 * data/ (fixtures del host) y terreno, incluyendo una colisión.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createPredictor } from '../src/prediction.js';
import { createGameHost, statAt, componentsOf } from '../../sim/src/index.js';
import { validGameConfigs } from '../../sim/test/config-fixtures.js';

/** Snapshot de jugador mínimo para adoptSnapshot/reconcile. */
function snapOf(x, y, extra = {}) {
  return {
    id: 'jugador-1', species: 'carn', pos: [x, y],
    growth: 0, health: 10, stamina: 30, hunger: 100, thirst: 100,
    isDead: 0, isSitting: 0, canRun: 1,
    ...extra,
  };
}

test('sin divergencia, la predicha coincide EXACTO con el servidor tras reaplicar', () => {
  const cfgs = validGameConfigs();
  const pred = createPredictor({ getGameConfigs: () => cfgs, getGrid: () => null });
  pred.adoptSnapshot(snapOf(2, 3));
  for (let i = 0; i < 6; i += 1) pred.pushInput({ x: 1, y: 0 });
  const p1 = pred.getPosition();
  // El "servidor" aplicó las mismas 6 entradas al mismo estado.
  const sp = cfgs.species.carn;
  let sx = 2;
  let growth = 0;
  for (let i = 0; i < 6; i += 1) {
    sx = Math.fround(sx + statAt(sp.stats.speedWalk, growth, {}) * 0.05);
    growth = Math.fround(growth + 0.05 / sp.growth.timeToAdultSec);
  }
  const errorM = pred.reconcile(snapOf(sx, 3, { growth }), 6);
  assert.strictEqual(errorM, 0, 'cero corrección sin divergencia');
  assert.strictEqual(pred.getPosition().x, p1.x, 'la predicha no se mueve');
  assert.strictEqual(pred.getPosition().x, sx);
});

test('con divergencia (otra velocidad en el servidor), la reconciliación converge', () => {
  const cfgs = validGameConfigs();
  const pred = createPredictor({ getGameConfigs: () => cfgs, getGrid: () => null });
  pred.adoptSnapshot(snapOf(0, 0));
  for (let i = 0; i < 4; i += 1) pred.pushInput({ x: 1, y: 0 });
  const before = pred.getPosition();
  // El servidor tenía al jugador 2 m MÁS ADELANTE (velocidad distinta).
  const errorM = pred.reconcile(snapOf(before.x + 2, 0), 0);
  // La corrección es la divergencia (2 m) + lo que las 4 pendientes
  // re-aplicadas le suman a la verdad (4 × 0.1 m).
  assert.ok(errorM > 2.3 && errorM < 2.5, `corrección ~2.4 m (fue ${errorM})`);
  // Convergencia: re-aplicar las 4 pendientes desde la verdad deja la
  // predicha = verdad + desplazamiento de las pendientes.
  const sp = cfgs.species.carn;
  const step = statAt(sp.stats.speedWalk, 0, {}) * 0.05;
  const after = pred.getPosition();
  assert.ok(Math.abs(after.x - (before.x + 2 + 4 * step)) < 0.01, 're-aplicadas las pendientes');
  assert.ok(after.x > before.x + 2, 'adelantada respecto de la verdad del servidor');
});

test('las entradas perdidas (huecos de seq) no rompen nada', () => {
  const cfgs = validGameConfigs();
  const pred = createPredictor({ getGameConfigs: () => cfgs, getGrid: () => null });
  pred.adoptSnapshot(snapOf(0, 0));
  const a = pred.pushInput({ x: 1, y: 0 }); // seq 1 (perdida en la red)
  pred.pushInput({ x: 1, y: 0 }); // seq 2
  pred.pushInput({ x: 1, y: 0 }); // seq 3
  // El servidor ack 3 sin haber visto la 1 (hueco): se descartan las 3.
  const errorM = pred.reconcile(snapOf(0.1, 0, {}), 3);
  assert.ok(errorM >= 0);
  assert.strictEqual(pred.pendingCount(), 0, 'todo confirmado');
  assert.strictEqual(a.seq, 1);
});

test('igualdad EXACTA con un host real (misma secuencia, terreno y colisión)', () => {
  const cfgs = validGameConfigs();
  // Pared con cara en x = 4 (columna 4): el dino (radio 1) frena en x = 3.
  cfgs.map = {
    cellSizeM: 4,
    originM: [-12, -12],
    rows: ['......', '......', '......', '....#.', '......', '......'],
  };
  const host = createGameHost({ getGameConfigs: () => cfgs });
  host.addPlayer('jugador-1');
  const pred = createPredictor({ getGameConfigs: () => cfgs, getGrid: () => host.getGrid() });
  const entity = componentsOf(host.getWorld()).playerKey.indexOf('jugador-1');
  const i = entity * 2;
  const spawn = host.getWorld().components.pos;
  pred.adoptSnapshot(snapOf(spawn[i], spawn[i + 1], { species: 'carn' }));
  /** @type {Array<{ x: number, y: number }>} */
  const seqOf = [];
  for (let k = 0; k < 32; k += 1) seqOf.push({ x: 1, y: 0 }); // llega y choca
  for (let k = 0; k < 3; k += 1) seqOf.push({ x: 1, y: 1 }); // desliza
  for (let k = 0; k < 2; k += 1) seqOf.push({ x: 0, y: 1 });
  for (const intent of seqOf) {
    host.setInput('jugador-1', intent);
    host.advance(0.05); // exactamente 1 paso (0.05 = 1/tickHz)
    pred.pushInput(intent);
  }
  const hostPos = host.getWorld().components.pos;
  const p = pred.getPosition();
  assert.ok(hostPos[i] < 3.6, `el host chocó con la pared (x=${hostPos[i]})`);
  assert.strictEqual(p.x, hostPos[i], 'x EXACTA (f32) igual al host');
  assert.strictEqual(p.y, hostPos[i + 1], 'y EXACTA (f32) igual al host');
});

test('el tope de pendientes descarta las viejas y las cuenta', () => {
  const cfgs = validGameConfigs();
  cfgs.net.maxPendingInputs = 3;
  const pred = createPredictor({ getGameConfigs: () => cfgs, getGrid: () => null });
  pred.adoptSnapshot(snapOf(0, 0));
  for (let i = 0; i < 6; i += 1) pred.pushInput({ x: 1, y: 0 });
  assert.strictEqual(pred.pendingCount(), 3, 'acotada por maxPendingInputs');
  assert.strictEqual(pred.droppedCount(), 3, 'las viejas se cuentan para el overlay');
});
