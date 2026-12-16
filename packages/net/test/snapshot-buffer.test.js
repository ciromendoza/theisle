// @ts-check
/**
 * Buffer de snapshots: orden por tick (duplicados y reordenados sin efecto),
 * poda por tiempo, interpolación EXACTA en puntos intermedios (binarios
 * exactos), growth interpolado, resto de campos en escalón, y los seis casos
 * de borde del diseño, cada uno con su test: (a) underrun, (b) render anterior
 * al primero, (c) hueco por pérdida, (d) alta/baja de jugador, (e) teleporte,
 * (f) ráfaga tras un bloqueo.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createSnapshotBuffer } from '../src/snapshot-buffer.js';

/**
 * Snapshot mínimo con un jugador por id (pos x, growth y campos escalón).
 * @param {number} tick
 * @param {number} serverTimeSec
 * @param {Array<{ id: string, x: number, growth?: number, health?: number, isSitting?: number, species?: string }>} players
 */
function snap(tick, serverTimeSec, players) {
  return {
    tick,
    timeOfDay: 0.5,
    foodNodes: [],
    players: players.map((p) => ({
      id: p.id,
      species: p.species ?? 'carn',
      pos: [p.x, 0],
      growth: p.growth ?? 0.5,
      health: p.health ?? 100,
      stamina: 1, hunger: 1, thirst: 1,
      isDead: 0,
      isSitting: p.isSitting ?? 0,
      canRun: 1,
    })),
    serverTimeSec,
  };
}

/** @param {number} [bufferSec] @param {number} [teleportDistanceM] */
function newBuffer(bufferSec = 10, teleportDistanceM = 8) {
  return createSnapshotBuffer({ bufferSec, teleportDistanceM });
}

test('push descarta duplicados y ticks reordenados sin efecto', () => {
  const buf = newBuffer();
  assert.strictEqual(buf.push(5, 0, snap(5, 0, [{ id: 'a', x: 0 }])), true);
  assert.strictEqual(buf.push(5, 0.1, snap(5, 0.1, [{ id: 'a', x: 9 }])), false, 'duplicado');
  assert.strictEqual(buf.push(4, -1, snap(4, -1, [{ id: 'a', x: 9 }])), false, 'reordenado');
  assert.strictEqual(buf.size(), 1);
  assert.strictEqual(buf.sample(0).players[0].pos[0], 0, 'el duplicado no escribió nada');
});

test('poda por tiempo (conserva al menos dos muestras)', () => {
  const buf = newBuffer(1);
  buf.push(1, 0, snap(1, 0, [{ id: 'a', x: 0 }]));
  buf.push(2, 0.5, snap(2, 0.5, [{ id: 'a', x: 1 }]));
  buf.push(3, 1.2, snap(3, 1.2, [{ id: 'a', x: 2 }])); // 0 queda viejo (0 < 1.2 - 1)
  assert.strictEqual(buf.size(), 2, 'la muestra de t=0 se podó');
  buf.push(4, 2.0, snap(4, 2.0, [{ id: 'a', x: 3 }])); // 0.5 se poda
  assert.strictEqual(buf.size(), 2);
  assert.strictEqual(buf.sample(2.5).players[0].pos[0], 3, 'underrun: se mantiene la última');
});

test('interpolación exacta en puntos intermedios (binarios exactos)', () => {
  const buf = newBuffer();
  buf.push(1, 0, snap(1, 0, [{ id: 'a', x: 0, growth: 0 }]));
  buf.push(2, 1, snap(2, 1, [{ id: 'a', x: 4, growth: 1 }]));
  const mid = buf.sample(0.5);
  assert.strictEqual(mid.players[0].pos[0], 2, 'x = 2 EXACTO en el punto medio');
  assert.strictEqual(mid.players[0].growth, 0.5, 'growth = 0.5 EXACTO');
  const quarter = buf.sample(0.25);
  assert.strictEqual(quarter.players[0].pos[0], 1, 'x = 1 EXACTO en un cuarto');
  assert.strictEqual(quarter.players[0].growth, 0.25);
});

test('el growth se interpola y el resto de los campos salen en escalón', () => {
  const buf = newBuffer();
  buf.push(1, 0, snap(1, 0, [{ id: 'a', x: 0, growth: 0, health: 100, isSitting: 0 }]));
  buf.push(2, 1, snap(2, 1, [{ id: 'a', x: 4, growth: 1, health: 50, isSitting: 1, species: 'herb' }]));
  const s = buf.sample(0.25);
  assert.strictEqual(s.players[0].growth, 0.25, 'growth interpolado');
  assert.strictEqual(s.players[0].health, 100, 'salud en escalón (snapshot <= render)');
  assert.strictEqual(s.players[0].isSitting, 0, 'sentado en escalón');
  assert.strictEqual(s.players[0].species, 'carn', 'especie en escalón');
  const later = buf.sample(1);
  assert.strictEqual(later.players[0].health, 50, 'al llegar al segundo snapshot, escalón nuevo');
  assert.strictEqual(later.players[0].species, 'herb');
});

test('caso (a): render supera al último snapshot → se mantiene y cuenta underrun', () => {
  const buf = newBuffer();
  buf.push(1, 0, snap(1, 0, [{ id: 'a', x: 0 }]));
  buf.push(2, 1, snap(2, 1, [{ id: 'a', x: 4 }]));
  const s = buf.sample(2.5);
  assert.strictEqual(s.underrun, true);
  assert.strictEqual(s.players[0].pos[0], 4, 'sin extrapolar: la última posición');
});

test('caso (b): render anterior al primer snapshot → se usa el primero', () => {
  const buf = newBuffer();
  buf.push(1, 5, snap(1, 5, [{ id: 'a', x: 3 }]));
  buf.push(2, 5.1, snap(2, 5.1, [{ id: 'a', x: 4 }]));
  const s = buf.sample(0);
  assert.strictEqual(s.underrun, false);
  assert.strictEqual(s.players[0].pos[0], 3, 'la posición del PRIMER snapshot');
});

test('caso (c): un hueco (pérdida) se interpola entre los dos que lo rodean, sin saltos', () => {
  const buf = newBuffer();
  // Llegan t=0 y t=1; falta el de t=0.5 (pérdida).
  buf.push(1, 0, snap(1, 0, [{ id: 'a', x: 0 }]));
  buf.push(2, 1, snap(2, 1, [{ id: 'a', x: 4 }]));
  let prev = -Infinity;
  for (const t of [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) {
    const x = buf.sample(t).players[0].pos[0];
    assert.ok(x > prev, `avanza sin retrocesos en t=${t}`);
    assert.ok(Math.abs(x - 4 * t) < 1e-12, `interpola el hueco recto en t=${t}`);
    prev = x;
  }
});

test('caso (d): aparece desde su primera muestra y desaparece cuando el paso ya no lo contiene', () => {
  const buf = newBuffer();
  buf.push(1, 0, snap(1, 0, [{ id: 'a', x: 0 }]));
  buf.push(2, 1, snap(2, 1, [{ id: 'a', x: 2 }, { id: 'b', x: 10 }]));
  buf.push(3, 2, snap(3, 2, [{ id: 'b', x: 12 }]));
  const mid = buf.sample(0.5);
  assert.deepStrictEqual(mid.players.map((p) => p.id), ['a'], 'b aún no aparece (paso < su primera muestra)');
  const both = buf.sample(1.5);
  assert.deepStrictEqual(both.players.map((p) => p.id).sort(), ['a', 'b'], 'ambos: a se mantiene hasta que el paso lo suelte');
  assert.strictEqual(both.players.find((p) => p.id === 'a')?.pos[0], 2, 'a sin muestra siguiente: se mantiene');
  const gone = buf.sample(2);
  assert.deepStrictEqual(gone.players.map((p) => p.id), ['b'], 'a desaparece cuando el paso (t=2) ya no lo contiene');
});

test('caso (e): salto mayor que teleportDistanceM no se interpola: se muestra la nueva', () => {
  const buf = newBuffer(10, 8);
  buf.push(1, 0, snap(1, 0, [{ id: 'a', x: 0, growth: 0 }]));
  buf.push(2, 1, snap(2, 1, [{ id: 'a', x: 20, growth: 1 }])); // 20 m > 8 m
  const s = buf.sample(0.5);
  assert.strictEqual(s.players[0].pos[0], 20, 'la posición NUEVA, sin interpolar');
  assert.strictEqual(s.players[0].growth, 0.5, 'growth sí interpola (es continuo)');
});

test('caso (f): una ráfaga tras un bloqueo se pone al día sin teletransportes ni retrocesos', () => {
  const buf = newBuffer();
  // Bloqueo: los snapshots t=1..4 llegan JUNTOS (pero con su tiempo de servidor).
  buf.push(1, 0, snap(1, 0, [{ id: 'a', x: 0 }]));
  for (let i = 1; i <= 4; i += 1) buf.push(i + 1, i, snap(i + 1, i, [{ id: 'a', x: 4 * i }]));
  let prev = -Infinity;
  const steps = [];
  for (let t = 0.05; t <= 3.95; t += 0.05) {
    const x = buf.sample(t).players[0].pos[0];
    steps.push(x - prev);
    prev = x;
  }
  for (let i = 1; i < steps.length; i += 1) {
    assert.ok(steps[i] > 0, `paso ${i} avanza (sin retrocesos)`);
    assert.ok(Math.abs(steps[i] - steps[1]) < 1e-9, `paso ${i} regular (sin teletransportes): ${steps[i]}`);
  }
});

test('sample expone latest (para nodos y hora, sin interpolar) y count', () => {
  const buf = newBuffer();
  assert.strictEqual(buf.sample(0).latest, null, 'vacío: sin latest ni underrun');
  assert.strictEqual(buf.sample(0).underrun, false);
  buf.push(1, 0, snap(1, 0, [{ id: 'a', x: 0 }]));
  buf.push(2, 1, snap(2, 1, [{ id: 'a', x: 4 }]));
  const s = buf.sample(0.5);
  assert.strictEqual(s.latest?.tick, 2, 'latest = el snapshot más reciente');
  assert.strictEqual(s.count, 2);
  buf.reset();
  assert.strictEqual(buf.size(), 0);
  assert.strictEqual(buf.sample(0).players.length, 0);
});
