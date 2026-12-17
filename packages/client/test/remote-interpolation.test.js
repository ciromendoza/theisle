// @ts-check
/**
 * Interpolación remota a través de la vista (glue): la posición de los remotos
 * se interpola en cada frame, y el REINICIO es SOLO EXPLÍCITO (Cambio 2 de
 * M7d): un nuevo welcome resetea estimador y buffer y elimina del mundo espejo
 * todas las entidades remotas de la sesión anterior, que ya no se quedan
 * congeladas; los ticks bajos de la sesión nueva vuelven a aceptarse. Un
 * snapshot reordenado (tick menor) no altera el offset ni el buffer. Relojes
 * inyectados: sin tiempo real.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createRemoteGameView } from '../src/game-view.js';
import { configHash, componentsOf } from '../../sim/src/index.js';
import { validGameConfigs } from '../../sim/test/config-fixtures.js';

const cfgs = validGameConfigs();

/** Transporte falso con emisión manual y sello de llegada explícito. */
function fakeNet() {
  /** @type {Array<(m: any, at?: number) => void>} */
  const welcomeHandlers = [];
  /** @type {Array<(m: any, at?: number) => void>} */
  const snapshotHandlers = [];
  return {
    sendInput() {},
    getStats: () => ({ connection: 'abierto', rttMs: 10, kbps: 1, snapshotBytes: 100 }),
    /** @param {(m: any, at?: number) => void} cb */
    onWelcome(cb) { welcomeHandlers.push(cb); },
    /** @param {(m: any, at?: number) => void} cb */
    onSnapshot(cb) { snapshotHandlers.push(cb); },
    close() {},
    /** @param {Record<string, any>} m @param {number} [at] */
    emitWelcome(m, at) { for (const cb of welcomeHandlers) cb(m, at); },
    /** @param {Record<string, any>} m @param {number} [at] */
    emitSnapshot(m, at) { for (const cb of snapshotHandlers) cb(m, at); },
  };
}

/**
 * Snapshot-crudo con jugadores por id (x en el eje X).
 * @param {number} tick @param {Array<{ id: string, x: number }>} players
 */
function rawSnapshot(tick, players) {
  return {
    tick,
    timeOfDay: 0.5,
    foodNodes: [],
    players: players.map((p) => ({
      id: p.id,
      species: 'carn',
      pos: [p.x, 0],
      growth: 0.5,
      health: 100, stamina: 1, hunger: 1, thirst: 1,
      isDead: 0, isSitting: 0, canRun: 1,
      facingX: 1, facingY: 0, biteCooldownRemaining: 0.5, lastDamagedTick: tick - 1,
    })),
  };
}

/** Mensaje de red tal como lo entrega net-client (crudo + control). */
function msg(tick, players) {
  return { snapshot: rawSnapshot(tick, players), lastSeqs: {}, queueDepths: {} };
}

/** Posición [x, y] de la entidad viva con la playerKey dada, o null. */
function posOfKey(world, key) {
  const c = componentsOf(world);
  for (let e = 0; e < c.playerKey.length; e += 1) {
    if (c.playerKey[e] === key && world.alive[e] === 1) return [c.pos[e * 2], c.pos[e * 2 + 1]];
  }
  return null;
}

/** playerKeys vivas del mundo espejo. */
function keysIn(world) {
  const c = componentsOf(world);
  /** @type {string[]} */
  const out = [];
  for (let e = 0; e < c.playerKey.length; e += 1) {
    if (c.playerKey[e] && world.alive[e] === 1) out.push(c.playerKey[e]);
  }
  return out.sort();
}

test('la vista interpola los remotos en cada frame con el retraso deliberado', () => {
  const clock = { t: 0 };
  const net = fakeNet();
  const view = createRemoteGameView({ getGameConfigs: () => cfgs, net, now: () => clock.t });
  net.emitWelcome({ playerId: 'A', configHash: configHash(cfgs), tickHz: 20, snapshotHz: 10, maxPlayers: 4, serverVersion: 't' });
  // Sesión 1: ticks 100/101 (serverTime 5.00/5.05), llegada 5.10/5.15 (offset 0.10).
  net.emitSnapshot(msg(100, [{ id: 'A', x: 0.5 }, { id: 'B', x: 0.5 }]), 5.10);
  net.emitSnapshot(msg(101, [{ id: 'A', x: 0.5 }, { id: 'B', x: 2.5 }]), 5.15);

  clock.t = 5.275; // renderTime = 5.275 − 0.10 − 0.15 = 5.025 (mitad de camino)
  view.advanceFrame(1 / 60);
  const b = posOfKey(view.getWorld(), 'B');
  assert.ok(b, 'B existe en el mundo espejo');
  assert.strictEqual(b[0], 1.5, 'x de B interpolado EXACTO en el punto medio (0.5→2.5)');
  const stats = view.getNetStats();
  assert.ok(Math.abs(stats.clockOffsetMs - 100) < 1e-6, `offset estimado = llegada − servidor (100 ms), obtuvo ${stats.clockOffsetMs}`);
  assert.strictEqual(stats.interpDelaySec, cfgs.net.interpolationDelaySec);
});

test('cambio 2a: un snapshot reordenado (tick menor) no altera el offset ni el buffer', () => {
  const clock = { t: 0 };
  const net = fakeNet();
  const view = createRemoteGameView({ getGameConfigs: () => cfgs, net, now: () => clock.t });
  net.emitWelcome({ playerId: 'A', configHash: configHash(cfgs), tickHz: 20, snapshotHz: 10, maxPlayers: 4, serverVersion: 't' });
  net.emitSnapshot(msg(101, [{ id: 'A', x: 0.5 }, { id: 'B', x: 2.5 }]), 5.15); // offset 0.10
  net.emitSnapshot(msg(100, [{ id: 'A', x: 0.5 }, { id: 'B', x: 0.5 }]), 5.20); // REORDENADO, llega después

  clock.t = 5.30; // renderTime = 5.05 (la única muestra válida)
  view.advanceFrame(1 / 60);
  assert.strictEqual(posOfKey(view.getWorld(), 'B')?.[0], 2.5, 'el tick viejo no reescribió la posición');
  assert.ok(Math.abs(view.getNetStats().clockOffsetMs - 100) < 1e-6, 'el offset no cambió');
});

test('cambio 2b: un nuevo welcome reinicia todo y los remotos viejos desaparecen; los ticks bajos actualizan', () => {
  const clock = { t: 0 };
  const net = fakeNet();
  const view = createRemoteGameView({ getGameConfigs: () => cfgs, net, now: () => clock.t });
  net.emitWelcome({ playerId: 'A', configHash: configHash(cfgs), tickHz: 20, snapshotHz: 10, maxPlayers: 4, serverVersion: 't' });
  net.emitSnapshot(msg(100, [{ id: 'A', x: 0.5 }, { id: 'B', x: 0.5 }]), 5.10);
  net.emitSnapshot(msg(101, [{ id: 'A', x: 0.5 }, { id: 'B', x: 2.5 }]), 5.15);
  clock.t = 5.275;
  view.advanceFrame(1 / 60);
  assert.deepStrictEqual(keysIn(view.getWorld()), ['A', 'B']);

  // Reconexión: NUEVO welcome (nuevo playerId), y la sesión vuelve a contar ticks desde abajo.
  net.emitWelcome({ playerId: 'A2', configHash: configHash(cfgs), tickHz: 20, snapshotHz: 10, maxPlayers: 4, serverVersion: 't' });
  assert.deepStrictEqual(keysIn(view.getWorld()), [], 'las entidades remotas de la sesión anterior desaparecieron');

  // Sesión 2 con ticks BAJOS (5/6/7) y otra latencia (0.30): se aceptan y actualizan.
  net.emitSnapshot(msg(5, [{ id: 'A2', x: 0.5 }, { id: 'C', x: 0.5 }]), 0.55);
  net.emitSnapshot(msg(6, [{ id: 'A2', x: 0.5 }, { id: 'C', x: 2.5 }]), 0.60);
  clock.t = 0.725; // renderTime = 0.275 (mitad entre 0.25 y 0.30)
  view.advanceFrame(1 / 60);
  assert.strictEqual(posOfKey(view.getWorld(), 'C')?.[0], 1.5, 'el remoto de la sesión nueva se interpola con ticks bajos');
  assert.ok(Math.abs(view.getNetStats().clockOffsetMs - 300) < 1e-6, 'el estimador se reinició (offset nuevo = 0.30)');

  net.emitSnapshot(msg(7, [{ id: 'A2', x: 0.5 }, { id: 'C', x: 4.5 }]), 0.65);
  clock.t = 0.775; // renderTime = 0.325 (mitad entre 0.30 y 0.35)
  view.advanceFrame(1 / 60);
  assert.strictEqual(posOfKey(view.getWorld(), 'C')?.[0], 3.5, 'sigue ACTUALIZÁNDOSE frame a frame (no quedó congelado)');
});

test('M5b1: los +4 campos replicados salen en escalón y los ticks M4 responden al buffer', () => {
  const clock = { t: 0 };
  const net = fakeNet();
  const view = createRemoteGameView({ getGameConfigs: () => cfgs, net, now: () => clock.t });
  net.emitWelcome({ playerId: 'A', configHash: configHash(cfgs), tickHz: 20, snapshotHz: 10, maxPlayers: 4, serverVersion: 't' });
  net.emitSnapshot(msg(100, [{ id: 'A', x: 0.5 }, { id: 'B', x: 0.5 }]), 5.10);
  net.emitSnapshot(msg(101, [{ id: 'A', x: 0.5 }, { id: 'B', x: 2.5 }]), 5.15);
  clock.t = 5.275;
  view.advanceFrame(1 / 60);
  const world = view.getWorld();
  const c = componentsOf(world);
  let remote = -1;
  for (let e = 0; e < c.playerKey.length; e += 1) {
    if (c.playerKey[e] === 'B' && world.alive[e] === 1) remote = e;
  }
  assert.ok(remote >= 0, 'B en el mundo espejo');
  assert.strictEqual(c.biteCooldownRemaining[remote], 0.5, 'cooldown en escalón');
  assert.strictEqual(c.lastDamagedTick[remote], 99, 'lastDamagedTick en escalón (muestra de referencia: tick 100 − 1)');
  assert.strictEqual(c.facingX[remote], 1, 'orientación del snapshot en escalón (sin interpolar)');
  // M4: el tick del último snapshot y el tick de render del buffer.
  assert.strictEqual(view.getSnapshotTick(), 101, 'tick del último snapshot recibido');
  // renderTime = 5.275 − 0.10 − 0.15 = 5.025 s ⇒ tick 100.5.
  assert.ok(Math.abs(view.getRenderTick() - 100.5) < 1e-6, `renderServerTime × tickHz (${view.getRenderTick()})`);
  // La identidad del jugador local lleva sus propios valores del mundo (localEntryOf +4).
  const me = posOfKey(world, 'A');
  assert.ok(me, 'A en el mundo espejo');
  let local = -1;
  for (let e = 0; e < c.playerKey.length; e += 1) {
    if (c.playerKey[e] === 'A' && world.alive[e] === 1) local = e;
  }
  assert.strictEqual(c.lastDamagedTick[local], 100, 'el local toma su valor del último snapshot (identidad, sin interpolar: tick 101 − 1)');
});
