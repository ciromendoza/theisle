// @ts-check
/**
 * Integración con ws REAL sobre 127.0.0.1 y simulación de red con los números
 * de la aceptación (150 ms de latencia, jitter, pérdida 5% con pausas de 200 ms
 * en ordered; descartes y reordenamiento en unreliable): el cliente A observa a
 * B caminando a velocidad constante. Los relojes son VIRTUALES bombeados por el
 * propio loop del test (sin tiempo real). Muestreo a 60 Hz virtuales: los pasos
 * de interpolación son regulares (desvío declarado y medido), sin retrocesos, y
 * sin saltos: la puesta al día tras una pausa nunca supera la distancia física
 * de la pausa (≪ teleportDistanceM). El retraso medido ≈ interpolationDelaySec
 * + 1 vía. Cada test imprime los números medidos que declara el informe.
 */
import test from 'node:test';
import assert from 'node:assert';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createGameHost, componentsOf } from '../../sim/src/index.js';
import { validGameConfigs } from '../../sim/test/config-fixtures.js';
import { createGameServer } from '../src/server.js';
import { createWebSocketTransport } from '../../net/src/transport.js';
import { wrapSimTransport } from '../../net/src/sim-transport.js';
import { createNetClient } from '../../client/src/net-client.js';
import { createRemoteGameView } from '../../client/src/game-view.js';

const cfgs = validGameConfigs();
const DT = 1 / 60;
const WARMUP_SEC = 1.5;
const SAMPLE_SEC = 2.0;
const LAG_SEC = 0.15;
const JITTER_SEC = 0.02;
const LOSS_PROB = 0.05;
const STALL_SEC = 0.2;
const REGULAR_TOLERANCE = 0.25; // desvío máximo del paso de interpolación (25% del nominal)

/** Posición [x, y] de la entidad viva con la playerKey dada, o null. */
function posOfKey(world, key) {
  const c = componentsOf(world);
  for (let e = 0; e < c.playerKey.length; e += 1) {
    if (c.playerKey[e] === key && world.alive[e] === 1) return [c.pos[e * 2], c.pos[e * 2 + 1]];
  }
  return null;
}

/**
 * Escenario completo: servidor real + dos clientes reales (A observa a B
 * caminando a velocidad constante), todo con relojes virtuales.
 * @param {{ mode: 'ordered' | 'unreliable' }} opts
 */
async function runScenario({ mode }) {
  let vnow = 0;
  const now = () => vnow;
  /** @type {Array<{ at: number, fn: () => void }>} */
  const due = [];
  /** @type {(fn: () => void, delaySec: number) => void} */
  const schedule = (fn, delaySec) => { due.push({ at: vnow + delaySec, fn }); };
  const runDue = () => {
    for (let i = 0; i < due.length;) {
      if (due[i].at <= vnow) { const s = /** @type {{ fn: () => void }} */ (due.splice(i, 1)[0]); s.fn(); } else i += 1;
    }
  };
  /** Espera REAL (no virtual) a que los bytes ws vuelen por el loopback. */
  const settle = async () => {
    for (let i = 0; i < 4; i += 1) await new Promise((r) => setImmediate(r));
  };

  const gameHost = createGameHost({ getGameConfigs: () => cfgs });
  const server = createGameServer({ gameHost, getGameConfigs: () => cfgs, clock: now, bindHost: '127.0.0.1', port: 0 });
  await once(server.wss, 'listening');
  const port = /** @type {{ port: number }} */ (server.wss.address()).port;

  /** @param {number} seed */
  const connect = async (seed) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    await once(socket, 'open');
    const transport = wrapSimTransport({
      transport: /** @type {any} */ (createWebSocketTransport({ socket })),
      mode, lagSec: LAG_SEC, jitterSec: JITTER_SEC, lossProb: LOSS_PROB,
      stallSec: STALL_SEC, reorderRatio: 0.3, seed, now, schedule,
    });
    const net = createNetClient({ transport, pingIntervalSec: 1, pingExpireSec: 5, now });
    let key = /** @type {string | null} */ (null);
    net.onWelcome((m) => { key = m.playerId; });
    const view = createRemoteGameView({ getGameConfigs: () => cfgs, net, now });
    return {
      socket, net, view, keyOf: () => key,
      dispose() { net.close(); socket.terminate(); },
    };
  };

  /**
   * Conecta y bombea hasta recibir el welcome (puede perderse en unreliable:
   * se reconecta con otra semilla, determinista).
   * @param {number} seedBase
   */
  const connectUntilReady = async (seedBase) => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const c = await connect(seedBase + attempt * 101);
      for (let f = 0; f < 90 && c.keyOf() === null; f += 1) {
        vnow += DT;
        server.tick();
        await settle();
        runDue();
        c.view.advanceFrame(DT); // drena la cola de llegada (welcome)
      }
      if (c.keyOf() !== null) return c;
      c.dispose();
    }
    throw new Error('el welcome nunca llegó tras varios intentos');
  };

  const a = await connectUntilReady(7777);
  const b = await connectUntilReady(8888);
  /** @type {Array<{ xShown: number, xTrue: number }>} */
  const samples = [];
  try {
    const total = Math.round((WARMUP_SEC + SAMPLE_SEC) / DT);
    for (let f = 0; f < total; f += 1) {
      vnow += DT;
      server.tick();
      await settle();
      runDue();
      a.view.pushInput({ x: -1, y: 0, run: false, interact: false, sitToggle: false });
      b.view.pushInput({ x: 1, y: 0, run: false, interact: false, sitToggle: false });
      a.view.advanceFrame(DT);
      b.view.advanceFrame(DT);
      if (vnow >= WARMUP_SEC) {
        const shown = posOfKey(a.view.getWorld(), /** @type {string} */ (b.keyOf()));
        const truth = posOfKey(gameHost.getWorld(), /** @type {string} */ (b.keyOf()));
        assert.ok(shown && truth, `ambas posiciones resueltas en vnow=${vnow.toFixed(3)}`);
        samples.push({ xShown: shown[0], xTrue: truth[0] });
      }
    }
    const stats = a.view.getNetStats();
    return {
      samples,
      offsetMs: /** @type {number} */ (stats.clockOffsetMs),
      underrunsPerSec: /** @type {number} */ (stats.underrunsPerSec),
    };
  } finally {
    a.dispose();
    b.dispose();
    server.close();
  }
}

/**
 * Analiza la trayectoria mostrada vs. la verdadera y aserta las propiedades del
 * diseño, declarando los umbrales. Imprime los números medidos para el informe.
 * @param {{ samples: Array<{ xShown: number, xTrue: number }>, offsetMs: number, underrunsPerSec: number }} r
 * @param {string} label
 * @param {{ strictRegularity: boolean }} opts strictRegularity=true (ordered) exige además
 *   la banda de regularidad y el retraso ≈ delay + 1 vía; en unreliable la garantía del
 *   diseño es "lo mismo (sin saltos)": sin retrocesos, sin saltos y seguimiento acotado.
 */
function analyzeAndAssert(r, label, { strictRegularity }) {
  const { samples, offsetMs, underrunsPerSec } = r;
  /** @type {number[]} */
  const steps = [];
  for (let i = 1; i < samples.length; i += 1) steps.push(samples[i].xShown - samples[i - 1].xShown);
  const vTrue = (samples[samples.length - 1].xTrue - samples[0].xTrue) / ((samples.length - 1) * DT);
  const nominal = vTrue * DT;
  const minStep = Math.min(...steps);
  const maxStep = Math.max(...steps);
  const holds = steps.filter((s) => s < 1e-9).length;
  const inBand = steps.filter((s) => s >= 1e-9 && Math.abs(s - nominal) <= REGULAR_TOLERANCE * nominal);
  const catchUps = steps.filter((s) => s > (1 + REGULAR_TOLERANCE) * nominal);
  const regularPct = (inBand.length / steps.length) * 100;
  const maxBandDev = inBand.length ? Math.max(...inBand.map((s) => Math.abs(s - nominal) / nominal)) : 0;
  const catchUpBound = vTrue * (STALL_SEC + 0.1); // la puesta al día tras una pausa
  const delays = samples.map((s) => (s.xTrue - s.xShown) / vTrue).sort((x, y) => x - y);
  const medianDelayMs = delays[Math.floor(delays.length / 2)] * 1000;
  const expectedMs = (cfgs.net.interpolationDelaySec + LAG_SEC) * 1000;
  console.log(`[${label}] muestras=${samples.length} v=${vTrue.toFixed(3)} m/s | paso nominal=${(nominal * 1000).toFixed(2)} mm | ` +
    `en banda ±25%=${regularPct.toFixed(1)}% (desvío máx ${(maxBandDev * 100).toFixed(2)}%) holds=${holds} puestasAlDía=${catchUps.length} | ` +
    `paso mín=${(minStep * 1000).toFixed(2)} mm | paso máx=${(maxStep * 1000).toFixed(2)} mm (techo puesta al día ${(catchUpBound * 1000).toFixed(0)} mm) | ` +
    `retraso medido=${medianDelayMs.toFixed(1)} ms (esperado=${expectedMs.toFixed(1)} ms) | offset=${offsetMs.toFixed(1)} ms | underruns/s=${underrunsPerSec}`);
  assert.ok(vTrue > 0.1, 'B se mueve a velocidad positiva y constante');
  // Sin retrocesos: los holds son pasos 0; ningún paso negativo.
  assert.ok(minStep >= -1e-6, `sin retrocesos (paso mínimo ${minStep})`);
  assert.ok(holds + inBand.length + catchUps.length === steps.length, 'cada paso se clasifica: hold, banda regular o puesta al día');
  if (strictRegularity) {
    // Pasos regulares a frecuencia de pantalla: umbral declarado ±25% del nominal
    // (nominal = v verdadera / 60, medido sobre la trayectoria del servidor).
    assert.ok(maxBandDev <= REGULAR_TOLERANCE, `pasos en banda: desvío máximo ${(maxBandDev * 100).toFixed(2)}% <= 25%`);
    assert.ok(regularPct >= 70, `los frames en banda son la mayoría (${regularPct.toFixed(1)}% >= 70%)`);
    assert.ok(Math.abs(medianDelayMs - expectedMs) <= 60, `retraso ${medianDelayMs.toFixed(1)} ms ≈ interpolationDelaySec + 1 vía (${expectedMs.toFixed(1)} ms, tolerancia ±60 ms)`);
  } else {
    // Unreliable: el estimador toma el mínimo de llegada y el reordenamiento trae
    // paquetes más rápidos (offset menor → más underruns/holds, DEGRADACIÓN
    // DECLARADA). La garantía del diseño para unreliable: sin retrocesos ni
    // saltos, y la vista sigue a B con error acotado.
    const trackErrSec = delays[Math.floor(delays.length / 2)];
    const trackBoundSec = cfgs.net.interpolationDelaySec + 2 * LAG_SEC + STALL_SEC;
    assert.ok(trackErrSec <= trackBoundSec, `seguimiento de B acotado: retraso mediano ${trackErrSec.toFixed(3)} s <= ${trackBoundSec.toFixed(3)} s (declarado)`);
  }
  // Sin saltos: la puesta al día tras una pausa nunca supera su distancia física.
  assert.ok(maxStep <= catchUpBound, `sin saltos: paso máximo ${(maxStep * 1000).toFixed(2)} mm <= techo ${(catchUpBound * 1000).toFixed(0)} mm (≪ teleportDistanceM 8000 mm)`);
}

test('modo ordered (150 ms + jitter + pausas de 200 ms): regularidad, sin retrocesos ni saltos, retraso ≈ delay + 1 vía', async () => {
  const r = await runScenario({ mode: 'ordered' });
  analyzeAndAssert(r, 'ordered', { strictRegularity: true });
});

test('modo unreliable (150 ms + jitter + descartes y reordenamiento): mismas garantías sin saltos', async () => {
  const r = await runScenario({ mode: 'unreliable' });
  analyzeAndAssert(r, 'unreliable', { strictRegularity: false });
});
