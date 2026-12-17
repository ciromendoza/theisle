// @ts-check
/**
 * Cola del servidor sobre ws real (127.0.0.1): un avance que cubre N pasos
 * consume N entradas EN ORDEN (o repite la última), no la misma N veces; un
 * cliente que envía el doble de entradas por segundo NO avanza el doble (una
 * entrada por paso de simulación) y la cola se mantiene acotada.
 */
import test from 'node:test';
import assert from 'node:assert';
import { startServer, connect, settle, inputMsg } from './helpers.js';
import { statAt } from '../../sim/src/index.js';

/**
 * Posición del jugador en un snapshot (del mensaje o del host).
 * @param {any} snap
 * @param {string} id
 */
function posOf(snap, id) {
  const players = snap.snapshot ? snap.snapshot.players : snap.players;
  const p = players.find((/** @type {any} */ x) => x.id === id);
  assert.ok(p, `jugador ${id} en el snapshot`);
  return p.pos;
}

/**
 * Velocidad máxima de caminar de la especie del jugador (para topes).
 * @param {any} cfgs
 */
function maxWalk(cfgs) {
  const sp = cfgs.species[cfgs.entity.species];
  return statAt(sp.stats.speedWalk, 1, cfgs.curves.curves);
}

test('un advance de 3 pasos consume 3 entradas en orden, no la misma 3 veces', async (t) => {
  const h = await startServer({ maxInputsPerSec: 60 });
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const w = await a.next();
  // 3 entradas con direcciones distintas: x+, y+, x−
  a.ws.send(JSON.stringify(inputMsg(1, 1, 0)));
  a.ws.send(JSON.stringify(inputMsg(2, 0, 1)));
  a.ws.send(JSON.stringify(inputMsg(3, -1, 0)));
  await settle();
  h.tick(0.16); // exactamente 3 pasos de 0.05 (sin polvo de coma)
  const snap = await a.until((m) => m.t === 'snapshot');
  assert.strictEqual(snap.lastSeqs[w.playerId], 3, 'las 3 consumidas');
  assert.strictEqual(snap.queueDepths[w.playerId], 0);
  const spawn = h.cfgs.world.spawn.posM;
  const [x, y] = posOf(snap, w.playerId);
  // EN ORDEN: 1 paso x+, 1 y+, 1 x− → la x vuelve al spawn y solo la y avanza.
  // Si fuera la misma entrada 3 veces, la x habría avanzado 3 pasos.
  assert.ok(Math.abs(x - spawn[0]) < 0.05, `x vuelve al spawn (${x} ~ ${spawn[0]})`);
  assert.ok(y > spawn[1] + 0.05, `y avanza un paso (${y} > ${spawn[1]})`);
  assert.ok(y - spawn[1] < maxWalk(h.cfgs) * 0.05 * 1.5, 'un solo paso de y');
});

test('el cliente que envía el doble NO avanza el doble y la cola queda acotada', async (t) => {
  const h = await startServer({ maxInputsPerSec: 120, maxInputQueue: 5 });
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const w = await a.next();
  // 20 entradas a la derecha "de golpe" y luego 10 pasos: consume una por
  // paso y descarta las viejas (cola de 5).
  for (let seq = 1; seq <= 20; seq += 1) a.ws.send(JSON.stringify(inputMsg(seq, 1, 0)));
  await settle();
  const [x0] = posOf(h.gameHost.snapshot(), w.playerId);
  h.tick(0.26); // 5 pasos (tope maxStepsPerFrame)
  h.tick(0.26); // 5 pasos más: 10 en total
  await settle();
  const [x1] = posOf(h.gameHost.snapshot(), w.playerId);
  const expectedMax = x0 + maxWalk(h.cfgs) * 0.05 * 10 + 1e-6;
  assert.ok(x1 <= expectedMax, `sin acelerar: ${x1} <= ${expectedMax}`);
  assert.ok(x1 > x0, 'pero sí avanzó');
  const snap = await a.until((m) => m.t === 'snapshot' && m.lastSeqs[w.playerId] === 20);
  assert.ok(snap.queueDepths[w.playerId] <= 5, 'cola acotada por maxInputQueue');
  assert.strictEqual(snap.lastSeqs[w.playerId], 20, 'el acuse llegó a la mayor aceptada');
});

test('con cola vacía el servidor repite la última intención (sigue moviéndose)', async (t) => {
  const h = await startServer({ maxInputsPerSec: 60 });
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const w = await a.next();
  a.ws.send(JSON.stringify(inputMsg(1, 1, 0)));
  await settle();
  h.tick(0.05); // consume la entrada 1
  await settle();
  const [x0] = posOf(h.gameHost.snapshot(), w.playerId);
  h.tick(0.26); // 5 pasos sin entradas: repite x=1
  h.tick(0.26); // 5 más
  await settle();
  const [x1] = posOf(h.gameHost.snapshot(), w.playerId);
  assert.ok(x1 > x0 + 0.4, `la repetición lo sigue moviendo: ${x0} -> ${x1}`);
  const snap = await a.until((m) => m.t === 'snapshot' && m.lastSeqs[w.playerId] === 1);
  assert.strictEqual(snap.queueDepths[w.playerId], 0, 'cola vacía');
});

test('las entradas con seq vieja o repetida no encolan (ack no retrocede)', async (t) => {
  const h = await startServer({ maxInputsPerSec: 60 });
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const w = await a.next();
  a.ws.send(JSON.stringify(inputMsg(1, 1, 0)));
  a.ws.send(JSON.stringify(inputMsg(2, 1, 0)));
  await settle();
  h.tick(0.1); // consume 1 y 2
  await settle();
  a.ws.send(JSON.stringify(inputMsg(1, 0, 1)));
  a.ws.send(JSON.stringify(inputMsg(2, 0, 1)));
  a.ws.send(JSON.stringify(inputMsg(2, 0, 1)));
  await settle();
  h.tick(0.1);
  const snap = await a.until((m) => m.t === 'snapshot');
  assert.strictEqual(snap.lastSeqs[w.playerId], 2, 'las viejas/repetidas se ignoran');
  assert.strictEqual(snap.queueDepths[w.playerId], 0);
});
