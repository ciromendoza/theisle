// @ts-check
/**
 * Tests de deriva (20 s simulados, host real + cola real + predictor real):
 * (a) cliente 2 % más rápido que el servidor: la cola se acota por
 * maxInputQueue, el jugador NO se mueve más rápido que una entrada por paso
 * y el error de predicción queda acotado; (b) cliente más lento: el servidor
 * repite la última intención y la reconciliación corrige sin rebotes (el
 * offset del suavizado decae monótono en cada episodio).
 */
import test from 'node:test';
import assert from 'node:assert';
import { createGameHost } from '../../sim/src/game-host.js';
import { createInputQueue } from '../src/input-queue.js';
import { createPredictor } from '../../client/src/prediction.js';
import { createSmoothing } from '../../client/src/smoothing.js';
import { validGameConfigs } from '../../sim/test/config-fixtures.js';

const TICKS = 400; // 20 s a 20 Hz (tickHz de los fixtures)

/**
 * Corre una deriva con `inputsPerTick` entradas por tick del servidor.
 * @param {number} inputsPerTick
 */
function runDrift(inputsPerTick) {
  const cfgs = validGameConfigs();
  const queue = createInputQueue({ capacity: cfgs.net.maxInputQueue });
  /** @type {any} */
  let host = null;
  host = createGameHost({
    getGameConfigs: () => cfgs,
    beforeStep: () => {
      const item = queue.consume();
      if (item) host.setInput('jugador-1', item.intent);
    },
  });
  host.addPlayer('jugador-1');
  const pred = createPredictor({ getGameConfigs: () => cfgs, getGrid: () => host.getGrid() });
  const smoothing = createSmoothing({
    smoothSec: cfgs.net.reconcileSmoothSec,
    snapDistanceM: cfgs.net.reconcileSnapDistanceM,
  });
  /** @type {any} */
  const first = host.snapshot().players.find((/** @type {any} */ p) => p.id === 'jugador-1');
  pred.adoptSnapshot(first);
  const x0 = first.pos[0];
  let seq = 0;
  let maxDepth = 0;
  let maxErrorM = 0;
  let bounced = false;
  let episode = false;
  let prevMag = 0;
  for (let t = 0; t < TICKS; t += 1) {
    const n = Math.floor((t + 1) * inputsPerTick) - Math.floor(t * inputsPerTick);
    for (let k = 0; k < n; k += 1) {
      // intención que ALTERNA: los huecos y repeticiones generan divergencia real
      seq += 1;
      const intent = seq % 20 < 10 ? { x: 1, y: 0 } : { x: 0, y: 1 };
      queue.push(seq, intent);
      pred.pushInput(intent);
    }
    host.advance(0.05); // exactamente 1 paso de simulación
    maxDepth = Math.max(maxDepth, queue.depth());
    if (t % 2 === 1) {
      // reconciliación como con cada snapshot: mostrado = predicha + offset
      const snap = host.snapshot().players.find((/** @type {any} */ p) => p.id === 'jugador-1');
      const off = smoothing.getOffset();
      const before = pred.getPosition();
      const shown = { x: before.x + off.x, y: before.y + off.y };
      const errorM = pred.reconcile(snap, queue.lastConsumedSeq());
      maxErrorM = Math.max(maxErrorM, errorM);
      const after = pred.getPosition();
      const mode = smoothing.setError(shown.x - after.x, shown.y - after.y);
      episode = mode === 'smooth';
      prevMag = Math.hypot(shown.x - after.x, shown.y - after.y);
    }
    smoothing.step(0.05);
    const mag = Math.hypot(smoothing.getOffset().x, smoothing.getOffset().y);
    if (episode) {
      if (mag > prevMag + 1e-9) bounced = true;
      prevMag = mag;
      if (mag === 0) episode = false;
    }
  }
  const end = host.snapshot().players.find((/** @type {any} */ p) => p.id === 'jugador-1');
  return {
    maxDepth, maxErrorM, bounced, x0,
    xEnd: end.pos[0], yEnd: end.pos[1],
    predPos: pred.getPosition(),
  };
}

test('(a) cliente 2 % más rápido: cola acotada, sin acelerar y error acotado', () => {
  const r = runDrift(1.02);
  console.log(`  deriva (a): colaMax=${r.maxDepth}, errorMax=${r.maxErrorM.toFixed(3)} m, `
    + `x ${r.x0.toFixed(2)} -> ${r.xEnd.toFixed(2)}`);
  assert.ok(r.maxDepth <= 5, `cola acotada por maxInputQueue (${r.maxDepth} <= 5)`);
  const speedMax = 2.2; // speedWalk.max del fixture hostSpecies, con holgura
  assert.ok(r.xEnd - r.x0 <= speedMax * 0.05 * TICKS + 1, 'sin acelerar');
  assert.ok(r.maxErrorM < 0.75, `error acotado (${r.maxErrorM.toFixed(3)} < 0.75 m)`);
});

test('(b) cliente más lento: la repetición corrige sin rebotes y converge', () => {
  const r = runDrift(0.98);
  console.log(`  deriva (b): colaMax=${r.maxDepth}, errorMax=${r.maxErrorM.toFixed(3)} m, `
    + `predicha (${r.predPos.x.toFixed(2)}, ${r.predPos.y.toFixed(2)})`);
  assert.strictEqual(r.bounced, false, 'el suavizado decae sin rebotes');
  assert.ok(r.maxErrorM < 0.75, `error acotado (${r.maxErrorM.toFixed(3)} < 0.75 m)`);
  const d = Math.hypot(r.predPos.x - r.xEnd, r.predPos.y - r.yEnd);
  assert.ok(d <= 0.05, `predicha == servidor tras asentar (${d.toFixed(4)} m)`);
});
