// @ts-check
/**
 * NetClient y la cola de llegada (Cambio 1 de M7d): la hora de llegada de cada
 * snapshot se sella con el reloj inyectado en el instante en que el Transport
 * ENTREGA el mensaje (incluye la latencia del simulador), se conserva aunque el
 * mensaje se consuma muchos frames después, y los eventos se despachan en orden
 * de llegada (un welcome puede llegar detrás de snapshots viejos).
 */
import test from 'node:test';
import assert from 'node:assert';
import { createNetClient } from '../src/net-client.js';
import { createClockSync } from '../../net/src/clock-sync.js';

/** Transporte falso: captura el handler y permite entregar mensajes. */
function fakeTransport() {
  /** @type {((data: string) => void) | null} */
  let onMessage = null;
  /** @type {(() => void) | null} */
  let onClose = null;
  return {
    onMessage(/** @type {(data: string) => void} */ cb) { onMessage = cb; },
    onClose(/** @type {() => void} */ cb) { onClose = cb; },
    send() {},
    close() { onClose?.(); },
    /** @param {Record<string, any>} obj */
    deliver(obj) { onMessage?.(JSON.stringify(obj)); },
  };
}

test('la hora de llegada se sella al entregar el Transport y sobrevive al consumo tardío', () => {
  const clock = { t: 0 };
  const transport = fakeTransport();
  const net = createNetClient({ transport, pingIntervalSec: 1, pingExpireSec: 5, now: () => clock.t });
  try {
  /** @type {Array<{ m: any, at: number }>} */
  const seen = [];
  net.onSnapshot((m, at) => seen.push({ m, at }));

  clock.t = 10;
  transport.deliver({ t: 'snapshot', snapshot: { tick: 100, timeOfDay: 0.5, foodNodes: [], players: [] }, lastSeqs: {}, queueDepths: {} });
  clock.t = 15.5; // 5.5 s después: muchos frames después del envío
  net.drainMessages();

  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].at, 10, 'la hora es la de ENTREGA (t=10), no la de consumo (t=15.5)');
  assert.strictEqual(seen[0].m.snapshot.tick, 100);

  // El offset estimado a partir de ese sello no cambia por el consumo tardío:
  const sync = createClockSync({ windowSec: 5 });
  sync.observe(100, seen[0].at, 100 / 20); // serverTime = tick / tickHz
  assert.strictEqual(sync.offsetSec(), 10 - 5, 'offset con el sello de entrega');
  } finally {
    net.close();
  }
});

test('los eventos se despachan en orden de llegada, con welcome detrás de snapshots viejos', () => {
  const clock = { t: 0 };
  const transport = fakeTransport();
  const net = createNetClient({ transport, pingIntervalSec: 1, pingExpireSec: 5, now: () => clock.t });
  try {
  /** @type {Array<{ kind: string, tick: number, at: number }>} */
  const seen = [];
  net.onWelcome((m, at) => seen.push({ kind: 'welcome', tick: m.tickHz, at }));
  net.onSnapshot((m, at) => seen.push({ kind: 'snapshot', tick: m.snapshot.tick, at }));

  clock.t = 10;
  transport.deliver({ t: 'snapshot', snapshot: { tick: 100, timeOfDay: 0.5, foodNodes: [], players: [] }, lastSeqs: {}, queueDepths: {} });
  clock.t = 12;
  transport.deliver({ t: 'welcome', protocolVersion: 1, playerId: 'A', configHash: 'h', tickHz: 20, snapshotHz: 10, maxPlayers: 4, serverVersion: 'x' });
  clock.t = 13;
  transport.deliver({ t: 'snapshot', snapshot: { tick: 3, timeOfDay: 0.2, foodNodes: [], players: [] }, lastSeqs: {}, queueDepths: {} });

  clock.t = 20;
  net.drainMessages();
  assert.deepStrictEqual(
    seen.map((s) => `${s.kind}@${s.at}`),
    ['snapshot@10', 'welcome@12', 'snapshot@13'],
    'orden FIFO de llegada, cada uno con su sello'
  );
  assert.strictEqual(seen[2].tick, 3, 'el tick BAJO pos-welcome llega intacto a la vista (el orden lo decide la cola)');
  } finally {
    net.close();
  }
});

test('M3: un error protocolVersion avisa el motivo en el overlay y NO reintenta', () => {
  /** @type {string[]} */
  const sent = [];
  /** @type {((data: string) => void) | null} */ let onMessage = null;
  const transport = {
    onMessage(/** @type {(data: string) => void} */ cb) { onMessage = cb; },
    onClose() {},
    send(/** @type {string} */ data) { sent.push(data); },
    close() {},
    /** @param {Record<string, any>} obj */ deliver(obj) { onMessage?.(JSON.stringify(obj)); },
  };
  const net = createNetClient({ transport: /** @type {any} */ (transport), pingIntervalSec: 1, pingExpireSec: 5, now: () => 0 });
  try {
    /** @type {string[]} */
    const notices = [];
    net.onNotice((text) => notices.push(text));
    const joins = () => sent.filter((d) => JSON.parse(d).t === 'join');
    assert.strictEqual(joins().length, 1, 'el join inicial');
    assert.strictEqual(JSON.parse(joins()[0]).protocolVersion, 1, 'el join lleva protocolVersion');
    transport.deliver({ t: 'error', reason: 'protocolVersion' });
    assert.ok(notices.some((n) => n.includes('protocolVersion')), 'el motivo llega al overlay');
    const sentAfter = sent.length;
    transport.deliver({ t: 'error', reason: 'protocolVersion' });
    assert.strictEqual(joins().length, 1, 'NO se reintenta el join');
    assert.strictEqual(sent.length, sentAfter, 'no se envía nada más (ni pings)');
  } finally {
    net.close();
  }
});
