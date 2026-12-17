// @ts-check
/**
 * Robustez del servidor: JSON malformado, gigantes y binarios no lo tumban; el
 * exceso de mensajes por segundo se descarta y cierra tras rateViolationLimit
 * ventanas consecutivas (los ping también cuentan); sin join en joinTimeoutSec
 * se cierra; un bloqueo de 10 s del proceso no dispara una ráfaga de pasos (el
 * loop de paso fijo limita cada iteración a maxStepsPerFrame y DESCARTA el
 * tiempo excedente); un cliente que no lee no bloquea a los demás y sus
 * envíos se saltean.
 */
import test from 'node:test';
import assert from 'node:assert';
import { once } from 'node:events';
import { startServer, connect, settle, inputMsg } from './helpers.js';

test('JSON malformado, gigantes y binarios no tumban el servidor', async (t) => {
  const h = await startServer();
  t.after(() => h.server.close());
  const a = await connect(h.port);
  const b = await connect(h.port);
  a.ws.send('esto no es json{{{');
  a.ws.send(JSON.stringify({ t: 'baile' }));
  a.ws.send(JSON.stringify({ t: 'input', seq: 'x', x: 0, y: 0, run: false, interact: false, sitToggle: false }));
  a.ws.send(Buffer.from([1, 2, 3, 4]));
  a.ws.send(`{"t":"join","pad":"${'x'.repeat(5000)}"}`);
  await settle();
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const wa = await a.next();
  assert.strictEqual(wa.t, 'welcome', 'el servidor sigue vivo y acepta joins');
  b.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const wb = await b.next();
  assert.strictEqual(wb.t, 'welcome');
  await settle();
  h.tick(0.1);
  const snap = await b.until((m) => m.t === 'snapshot');
  assert.strictEqual(snap.snapshot.players.length, 2);
});

test('el exceso de msgs/seg se descarta y cierra tras rateViolationLimit ventanas', async (t) => {
  const h = await startServer({ maxInputsPerSec: 5, rateViolationLimit: 2 });
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const wa = await a.next();
  for (let seq = 1; seq <= 8; seq += 1) a.ws.send(JSON.stringify(inputMsg(seq, 1, 0)));
  await settle();
  // La ventana cuenta TODOS los mensajes (el join incluido): 9 recibidos,
  // los primeros 5 admitidos = join + inputs 1..4 (encolados); los 4
  // excedentes, no. La cola consume UNA entrada por paso (M7c): 5 pasos.
  h.tick(0.25);
  const snap = await a.until((m) => m.t === 'snapshot');
  assert.strictEqual(snap.lastSeqs[wa.playerId], 4, 'los excedentes de la ventana se descartan');
  assert.strictEqual(snap.queueDepths[wa.playerId], 0, 'cola vacía tras consumir las 4');
  h.tick(1.05);
  for (let seq = 9; seq <= 16; seq += 1) a.ws.send(JSON.stringify(inputMsg(seq, 1, 0)));
  await settle();
  const closed = once(a.ws, 'close');
  h.tick(1.05);
  await closed;
});

test('los ping cuentan para el límite de mensajes por segundo', async (t) => {
  const h = await startServer({ maxInputsPerSec: 4, rateViolationLimit: 5 });
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const wa = await a.next();
  a.ws.send(JSON.stringify(inputMsg(1, 1, 0)));
  a.ws.send(JSON.stringify(inputMsg(2, 1, 0)));
  a.ws.send(JSON.stringify({ t: 'ping', n: 1 }));
  a.ws.send(JSON.stringify({ t: 'ping', n: 2 }));
  await settle();
  // 5 mensajes en la ventana (join + 2 inputs + 2 pings) y límite 4: el
  // primer ping responde (mensaje 4) y el segundo se descarta (mensaje 5).
  assert.strictEqual(a.received.length, 1, 'solo el primer ping responde; el 4° ping se descarta');
  assert.deepStrictEqual(a.received[0], { t: 'pong', n: 1 });
  h.tick(0.1);
  const snap = await a.until((m) => m.t === 'snapshot');
  assert.strictEqual(snap.lastSeqs[wa.playerId], 2, 'los 2 inputs se procesaron');
});

test('sin join a tiempo se cierra; con join, no', async (t) => {
  const h = await startServer({ joinTimeoutSec: 10 });
  t.after(() => h.server.close());
  const a = await connect(h.port);
  const closed = once(a.ws, 'close');
  h.tick(10.5);
  await closed;
  const b = await connect(h.port);
  b.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  await b.next();
  h.tick(30);
  b.ws.send(JSON.stringify({ t: 'ping', n: 1 }));
  assert.deepStrictEqual(await b.until((m) => m.t === 'pong'), { t: 'pong', n: 1 }, 'con join sigue vivo');
});

test('un bloqueo de 10 s no dispara ráfaga: máx. maxStepsPerFrame pasos por iteración y el excedente se descarta', async (t) => {
  const h = await startServer();
  t.after(() => h.server.close());
  const a = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  await a.next();
  h.tick(0.1);
  const s0 = await a.until((m) => m.t === 'snapshot');
  h.tick(10);
  const s1 = await a.until((m) => m.t === 'snapshot' && m.snapshot.tick > s0.snapshot.tick);
  assert.strictEqual(s1.snapshot.tick - s0.snapshot.tick, 5, 'una iteración con 10 s avanza SOLO maxStepsPerFrame (5) pasos');
  let total = 0;
  for (let i = 0; i < 10; i += 1) {
    const before = h.gameHost.snapshot().tick;
    h.tick(0.05);
    const delta = h.gameHost.snapshot().tick - before;
    assert.ok(delta <= 5, `iteración ${i}: como mucho maxStepsPerFrame pasos (avanzó ${delta})`);
    total += delta;
  }
  assert.ok(
    total >= 10 && total <= 12,
    `sin catch-up: 10 iteraciones de 0.05 s avanzan ~10 pasos (${total}); el excedente del bloqueo se descartó`,
  );
});

test('un cliente que no lee no bloquea a los demás y sus envíos se saltean', async (t) => {
  const h = await startServer({ maxBufferedBytes: 1, maxPlayers: 64 });
  t.after(() => h.server.close());
  for (let i = 3; i <= 64; i += 1) h.gameHost.addPlayer(`p${i}`);
  const a = await connect(h.port);
  const b = await connect(h.port);
  a.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  b.ws.send(JSON.stringify({ t: 'join', protocolVersion: 1 }));
  const wa = await a.next();
  await b.next();
  /** @type {any} */ (a.ws)._socket.pause();
  const broadcasts = 800;
  let sawBuffer = false;
  for (let i = 0; i < broadcasts; i += 1) {
    h.tick(0.1);
    await settle(0);
    const sa = h.server.snapshotSessions().find((s) => s.playerId === wa.playerId);
    if (sa && sa.bufferedAmount > h.cfgs.net.maxBufferedBytes) sawBuffer = true;
  }
  h.tick(0.1);
  await settle(0);
  const last = await b.until((m) => m.t === 'snapshot' && m.snapshot.players.length === 64);
  assert.strictEqual(last.snapshot.players.length, 64, 'B recibió el último snapshot con todos');
  assert.ok(sawBuffer, 'el buffer del cliente flojo superó maxBufferedBytes');
  /** @type {any} */ (a.ws)._socket.resume();
  await settle(300);
  assert.ok(
    a.received.length < broadcasts,
    `a los envíos de A se los salteó (recibió ${a.received.length} de ${broadcasts})`,
  );
});
