// @ts-check
/**
 * Integración total: servidor real (ws en 127.0.0.1) + cliente remoto con
 * predictor y el simulador de red (modo ordered: 150 ms de latencia y 5 % de
 * "pérdida" = pausas de stall, como TCP). Trayectoria programada: caminar,
 * girar, correr y chocar con una pared. Umbral declarado: error de
 * predicción máximo < 0.75 m; y tras detenerse, |predicha − servidor| ≤
 * 0.05 m. Los números medidos se imprimen (console.log de test).
 */
import test from 'node:test';
import assert from 'node:assert';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createGameHost } from '../../sim/src/game-host.js';
import { validGameConfigs } from '../../sim/test/config-fixtures.js';
import { createGameServer } from '../src/server.js';
import { createWebSocketTransport } from '../../net/src/transport.js';
import { wrapSimTransport } from '../../net/src/sim-transport.js';
import { createNetClient } from '../../client/src/net-client.js';
import { createRemoteGameView } from '../../client/src/game-view.js';

/** Servidor con bucle real (50 ms de paso) sobre ws de Node. */
async function startRealServer(cfgs) {
  const gameHost = createGameHost({ getGameConfigs: () => cfgs });
  let now = 0;
  const server = createGameServer({
    gameHost,
    getGameConfigs: () => cfgs,
    clock: () => now,
    bindHost: '127.0.0.1',
    port: 0,
  });
  await new Promise((resolve) => {
    server.wss.on('listening', resolve);
  });
  const timer = setInterval(() => {
    now += 0.05;
    server.tick();
  }, 50);
  return {
    gameHost,
    server,
    port: /** @type {any} */ (server.wss.address()).port,
    stop() {
      clearInterval(timer);
      server.close();
    },
  };
}

/** Trayectoria: caminar, girar, correr y contra la pared; después frenar. */
function intentAt(/** @type {number} */ t) {
  if (t < 1) return { x: 1, y: 0 };
  if (t < 2) return { x: 1, y: 1 };
  if (t < 3) return { x: 1, y: 0, run: true };
  if (t < 5) return { x: 1, y: 0 };
  return { x: 0, y: 0 };
}

test('150 ms y 5 % de pausas: error acotado y posición final == servidor', async () => {
  const cfgs = validGameConfigs();
  // Cara de pared en x = 4 (columna 4): la fase de correr choca contra ella.
  cfgs.map = {
    cellSizeM: 4,
    originM: [-12, -12],
    rows: ['......', '......', '......', '....#.', '......', '......'],
  };
  const h = await startRealServer(cfgs);
  const socket = new WebSocket(`ws://127.0.0.1:${h.port}`);
  await once(socket, 'open');
  const transport = wrapSimTransport({
    transport: createWebSocketTransport({ socket }),
    mode: 'ordered',
    lagSec: 0.15,
    jitterSec: 0,
    lossProb: 0.05,
    stallSec: 0.2,
    seed: 1,
    now: () => performance.now() / 1000,
    schedule: (fn, delaySec) => setTimeout(fn, delaySec * 1000),
  });
  const net = createNetClient({ transport, pingIntervalSec: 1, pingExpireSec: 5 });
  const view = createRemoteGameView({ getGameConfigs: () => cfgs, net });

  const t0 = performance.now();
  let maxErrorM = 0;
  let maxPending = 0;
  let corrections = 0;
  await new Promise((resolve) => {
    const frame = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      view.pushInput(intentAt(t));
      view.advanceFrame(0.025);
      const s = view.getNetStats();
      if (s.predictionErrorM !== null) maxErrorM = Math.max(maxErrorM, s.predictionErrorM);
      maxPending = Math.max(maxPending, s.pendingInputs);
      corrections = s.correctionsPerSec;
      if (t > 7) {
        clearInterval(frame);
        resolve(undefined);
      }
    }, 25);
  });
  await new Promise((resolve) => setTimeout(resolve, 400));

  const s = view.getNetStats();
  const me = /** @type {number} */ (view.getLocalEntity());
  const { pos } = h.gameHost.getWorld().components;
  const shown = view.getLocalPos(1);
  const serverX = pos[me * 2];
  const serverY = pos[me * 2 + 1];
  const finalErr = Math.hypot(shown.xM - serverX, shown.yM - serverY);
  console.log(`  medido: errorMax=${maxErrorM.toFixed(3)} m, pendMax=${maxPending}, `
    + `correcciones/s finales=${corrections}, final=${finalErr.toFixed(4)} m, `
    + `rtt=${s.rttMs === null ? '-' : s.rttMs.toFixed(0)} ms`);
  assert.ok(maxErrorM < 0.75, `error de predicción máximo ${maxErrorM} < 0.75 m`);
  assert.ok(finalErr <= 0.05, `posición final ${finalErr} <= 0.05 m del servidor`);
  assert.ok(maxPending > 0, 'hubo entradas pendientes (latencia simulada)');
  net.close();
  h.stop();
});
