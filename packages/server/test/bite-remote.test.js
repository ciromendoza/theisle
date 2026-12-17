// @ts-check
/**
 * Mordida remota (M5b1) sobre ws REAL en 127.0.0.1: A muerde a B y el daño
 * aparece en el snapshot (lastDamagedTick del tick); el evento viaja UNA vez
 * aunque la cola del servidor repita la intención; con red simulada de 150 ms
 * (sim-transport, modo ordered) la mordida cruza igual. M3: el join sin
 * protocolVersion o con una distinta recibe {"t":"error","reason":
 * "protocolVersion"} y cierre; el correcto recibe welcome con la versión.
 */
import test from 'node:test';
import assert from 'node:assert';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { startServer, connect, settle, inputMsg } from './helpers.js';
import { createWebSocketTransport } from '../../net/src/transport.js';
import { wrapSimTransport } from '../../net/src/sim-transport.js';

/** Entidad con el id externo dado. */
function entityOf(gameHost, key) {
  const world = gameHost.getWorld();
  for (let e = 0; e < world.capacity; e += 1) {
    if (world.alive[e] === 1 && world.components.playerKey[e] === key) return e;
  }
  return null;
}

/** Posiciones de jugador y salud plana para medir el daño exacto. */
function setupDuel(h) {
  h.cfgs.species.carn.stats.health = { min: 10, max: 10 };
  return h;
}

test('M3: join sin protocolVersion o con distinta recibe error y cierre; la correcta, welcome con la versión', async (t) => {
  const h = await startServer();
  t.after(() => h.server.close());
  for (const join of [
    { t: 'join' },
    { t: 'join', protocolVersion: 2 },
  ]) {
    const c = await connect(h.port);
    c.ws.send(JSON.stringify(join));
    const err = await c.next();
    assert.deepStrictEqual(err, { t: 'error', reason: 'protocolVersion' }, `rechaza ${JSON.stringify(join)}`);
    await once(c.ws, 'close');
  }
  const ok = await connect(h.port);
  ok.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const welcome = await ok.next();
  assert.strictEqual(welcome.t, 'welcome');
  assert.strictEqual(welcome.protocolVersion, 1, 'el welcome lleva la versión');
});

test('A muerde a B por ws: daño en el snapshot y lastDamagedTick del tick', async (t) => {
  const h = setupDuel(await startServer());
  t.after(() => h.server.close());
  const a = await connect(h.port);
  const b = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  b.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const wa = await a.next();
  const wb = await b.next();
  // B a 2.5 m de A (borde 0.5 ≤ rangeM 1).
  const eb = /** @type {number} */ (entityOf(h.gameHost, wb.playerId));
  h.gameHost.getWorld().components.pos[eb * 2] = 2.5;
  h.gameHost.getWorld().components.posPrev[eb * 2] = 2.5;
  a.ws.send(JSON.stringify(inputMsg(1, 1, 0, { bite: true })));
  await settle();
  h.tick(0.15); // 3 pasos: el mordisco en el paso 1 (growth 0 ⇒ daño exacto 4) y el snapshot sale
  await settle();
  const snap = await b.until((m) => m.t === 'snapshot');
  const playerB = snap.snapshot.players.find((p) => p.id === wb.playerId);
  assert.strictEqual(playerB.health, 6, 'daño 4 sobre salud 10 (growth 0 al morder)');
  // El daño se registró en un tick de este avance (la igualdad exacta con el
  // tick del snapshot se verifica en sim/test/bite-flow.test.js con 1 paso).
  assert.ok(playerB.lastDamagedTick >= 1 && playerB.lastDamagedTick <= snap.snapshot.tick, 'lastDamagedTick en el avance');
  void wa;
});

test('el evento mordida viaja UNA vez aunque la cola repita la intención', async (t) => {
  const h = setupDuel(await startServer());
  t.after(() => h.server.close());
  const a = await connect(h.port);
  const b = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  b.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const wa = await a.next();
  const wb = await b.next();
  const eb = /** @type {number} */ (entityOf(h.gameHost, wb.playerId));
  h.gameHost.getWorld().components.pos[eb * 2] = 2.5;
  h.gameHost.getWorld().components.posPrev[eb * 2] = 2.5;
  a.ws.send(JSON.stringify(inputMsg(1, 0, 0, { bite: true })));
  await settle();
  for (let i = 0; i < 6; i += 1) h.tick(0.05); // la cola repite la intención 6 veces
  await settle();
  const w = h.gameHost.getWorld().components;
  assert.strictEqual(w.health[eb], 6, 'UN solo mordisco pese a 6 repeticiones de la cola');
  const cooldown = w.biteCooldownRemaining[/** @type {number} */ (entityOf(h.gameHost, wa.playerId))];
  assert.ok(cooldown < 1.0 && cooldown > 0, `el cooldown corre (${cooldown})`);
});

test('con red simulada de 150 ms: la mordida cruza la red y se resuelve igual', async (t) => {
  const h = setupDuel(await startServer());
  t.after(() => h.server.close());
  // Tubería con retardo virtual de 150 ms cada tramo (modo ordered).
  let nowSec = 0;
  /** @type {Array<{ at: number, fn: () => void }>} */
  const due = [];
  const schedule = (/** @type {() => void} */ fn, /** @type {number} */ delaySec) => {
    due.push({ at: nowSec + delaySec, fn });
  };
  const runDue = () => {
    for (let i = 0; i < due.length;) {
      if (due[i].at <= nowSec) { due.splice(i, 1)[0].fn(); } else i += 1;
    }
  };
  const pump = async () => {
    for (let i = 0; i < 40; i += 1) {
      nowSec += 0.05;
      runDue();
      h.tick(0.05);
      await settle(0);
    }
  };
  /** Conexión con tubería simulada de 150 ms. */
  const simConnect = async (seed) => {
    const socket = new WebSocket(`ws://127.0.0.1:${h.port}`);
    await once(socket, 'open');
    const transport = wrapSimTransport({
      transport: /** @type {any} */ (createWebSocketTransport({ socket })),
      mode: 'ordered', lagSec: 0.15, seed,
      now: () => nowSec, schedule,
    });
    /** @type {Record<string, any>[]} */
    const seen = [];
    socket.on('message', (d) => seen.push(JSON.parse(d.toString())));
    transport.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
    return { socket, transport, seen };
  };
  const mordedor = await simConnect(7777);
  const objetivo = await simConnect(8888);
  await pump();
  const welcomeA = mordedor.seen.find((m) => m.t === 'welcome');
  const welcomeB = objetivo.seen.find((m) => m.t === 'welcome');
  assert.ok(welcomeA && welcomeB, 'los welcome cruzaron los 150 ms de red');
  const eb = /** @type {number} */ (entityOf(h.gameHost, welcomeB.playerId));
  h.gameHost.getWorld().components.pos[eb * 2] = 2.5;
  h.gameHost.getWorld().components.posPrev[eb * 2] = 2.5;
  // El growth del mordedor se fija en 0: el daño del mordisco queda en ~4.
  h.gameHost.getWorld().components.growth[/** @type {number} */ (entityOf(h.gameHost, welcomeA.playerId))] = 0;
  mordedor.transport.send(JSON.stringify(inputMsg(1, 1, 0, { bite: true })));
  await pump();
  const snap = objetivo.seen.filter((m) => m.t === 'snapshot').pop();
  assert.ok(snap, 'llegaron snapshots');
  const player = snap.snapshot.players.find((p) => p.id === welcomeB.playerId);
  // Tolerancia 0.05 declarada: el growth del mordedor avanza con los ~2 s de bombeo.
  assert.ok(Math.abs(player.health - 6) < 0.05, `el daño cruzó la red simulada (${player.health})`);
  mordedor.transport.close();
  objetivo.transport.close();
  mordedor.socket.terminate();
  objetivo.socket.terminate();
});
