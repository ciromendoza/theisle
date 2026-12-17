// @ts-check
/**
 * Integración del servidor: clientes ws REALES sobre 127.0.0.1 con puerto
 * efímero y reloj inyectado. join → welcome con configHash; los inputs mueven
 * al jugador y el snapshot acusa la última seq por jugador (sin mezclar); dos
 * clientes se ven; la desconexión elimina del siguiente snapshot; lleno →
 * error y cierre; ping → pong con el mismo n; cierre limpio.
 */
import test from 'node:test';
import assert from 'node:assert';
import { once } from 'node:events';
import { configHash } from '../../sim/src/config-hash.js';
import { startServer, connect, settle, inputMsg } from './helpers.js';

test('join devuelve welcome con playerId, configHash, tickHz y snapshotHz', async (t) => {
  const h = await startServer();
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1, species: 'herb' }));
  const welcome = await a.next();
  assert.strictEqual(welcome.t, 'welcome');
  assert.match(welcome.playerId, /^jugador-\d+$/);
  assert.strictEqual(welcome.configHash, configHash(h.cfgs));
  assert.strictEqual(welcome.tickHz, 20);
  assert.strictEqual(welcome.snapshotHz, 10);
});

test('join con especie desconocida devuelve error y cierra', async (t) => {
  const h = await startServer();
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1, species: 'nope' }));
  const err = await a.next();
  assert.deepStrictEqual(err, { t: 'error', reason: 'especie desconocida' });
  await once(a.ws, 'close');
});

test('los inputs mueven al jugador y el snapshot acusa la última seq por jugador', async (t) => {
  const h = await startServer();
  t.after(() => h.server.close());
  const a = await connect(h.port);
  const b = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1, species: 'herb' }));
  b.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1, species: 'carn' }));
  const wa = await a.next();
  const wb = await b.next();
  assert.notStrictEqual(wa.playerId, wb.playerId, 'ids distintos');
  for (let seq = 1; seq <= 5; seq += 1) a.ws.send(JSON.stringify(inputMsg(seq, 1, 0)));
  for (let seq = 1; seq <= 3; seq += 1) b.ws.send(JSON.stringify(inputMsg(seq, 0, 1)));
  await settle();
  // La cola consume UNA entrada por paso de simulación (M7c): 5 pasos de
  // 0.05 s para consumir las 5 de A y las 3 de B.
  h.tick(0.25);
  const snap = await a.until((m) => m.t === 'snapshot');
  assert.strictEqual(snap.lastSeqs[wa.playerId], 5, 'acuse de A = 5 (última consumida)');
  assert.strictEqual(snap.lastSeqs[wb.playerId], 3, 'acuse de B = 3 (sin mezclar)');
  assert.strictEqual(snap.queueDepths[wa.playerId], 0, 'cola de A vacía tras consumir');
  assert.strictEqual(snap.queueDepths[wb.playerId], 0, 'cola de B vacía tras consumir');
  const pa = snap.snapshot.players.find((/** @type {any} */ p) => p.id === wa.playerId);
  assert.ok(pa, 'A está en el snapshot');
  assert.ok(pa.pos[0] > 0, `A se movió: pos (${pa.pos[0]}, ${pa.pos[1]})`);
});

test('dos clientes se ven entre sí en el snapshot', async (t) => {
  const h = await startServer();
  t.after(() => h.server.close());
  const a = await connect(h.port);
  const b = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  b.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const wa = await a.next();
  const wb = await b.next();
  await settle();
  h.tick(0.1);
  const snap = await a.until((m) => m.t === 'snapshot');
  const ids = snap.snapshot.players.map((/** @type {any} */ p) => p.id).sort();
  assert.deepStrictEqual(ids, [wa.playerId, wb.playerId].sort());
  assert.strictEqual(snap.snapshot.players.length, 2);
});

test('la desconexión elimina al jugador del siguiente snapshot', async (t) => {
  const h = await startServer();
  t.after(() => h.server.close());
  const a = await connect(h.port);
  const b = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  b.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const wa = await a.next();
  await b.next();
  a.ws.close();
  await once(a.ws, 'close');
  await settle();
  h.tick(0.1);
  const snap = await b.until((m) => m.t === 'snapshot');
  assert.ok(!(wa.playerId in snap.lastSeqs), 'sin acuse de A');
  assert.ok(!snap.snapshot.players.some((/** @type {any} */ p) => p.id === wa.playerId), 'A sin snapshot');
  assert.strictEqual(snap.snapshot.players.length, 1);
});

test('con el servidor lleno, el join de más devuelve error y cierra', async (t) => {
  const h = await startServer({ maxPlayers: 1 });
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const wa = await a.next();
  assert.strictEqual(wa.t, 'welcome');
  const b = await connect(h.port);
  b.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const err = await b.next();
  assert.deepStrictEqual(err, { t: 'error', reason: 'servidor lleno' });
  await once(b.ws, 'close');
  await settle();
  h.tick(0.1);
  const snap = await a.until((m) => m.t === 'snapshot');
  assert.strictEqual(snap.snapshot.players.length, 1, 'el jugador de A sigue');
});

test('ping devuelve pong con el mismo n', async (t) => {
  const h = await startServer();
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  await a.next();
  a.ws.send(JSON.stringify({ t: 'ping', n: 42 }));
  const pong = await a.next();
  assert.deepStrictEqual(pong, { t: 'pong', n: 42 });
  a.ws.send(JSON.stringify({ t: 'ping', n: -7 }));
  assert.deepStrictEqual(await a.next(), { t: 'pong', n: -7 }, 'n entero cualquiera se ecosa');
});

test('el cierre limpio del servidor cierra los clientes sin errores', async (t) => {
  const h = await startServer();
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  await a.next();
  const closed = once(a.ws, 'close');
  h.server.close();
  await closed;
});
