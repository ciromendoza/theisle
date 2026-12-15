// @ts-check
/**
 * Snapshots: determinismo entre hosts, ida y vuelta sobre un mundo espejo
 * (mapeando por id externo), serialización JSON sin pérdidas y baja de
 * jugadores (del snapshot y del espejo). La lista de componentes replicados
 * vive en sim/src/snapshot.js y se usa también para comparar.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import {
  createGameHost,
  componentsOf,
  snapshotOf,
  applySnapshot,
} from '../src/index.js';
import { validGameConfigs } from './config-fixtures.js';

const DT = 1 / 20;

/** Corrida guionada y determinista: A camina y bebe, B corre y se sienta. */
function scriptedRun() {
  const host = createGameHost({ getGameConfigs: () => validGameConfigs() });
  host.addPlayer('A');
  host.addPlayer('B');
  host.setInput('A', { x: 1, y: 0, interact: true });
  host.setInput('B', { sitToggle: true, interact: true });
  for (let i = 0; i < 40; i += 1) host.advance(DT);
  host.setInput('A', { x: 0, y: 0, interact: true });
  host.setInput('B', { run: true, x: -1 });
  for (let i = 0; i < 20; i += 1) host.advance(DT);
  return host;
}

/**
 * @param {import('../src/snapshot.js').GameSnapshot} snap
 */
function playersById(snap) {
  return [...snap.players].sort((p, q) => (p.id < q.id ? -1 : 1));
}

test('determinismo: dos hosts con las mismas intenciones y tiempos => snapshots idénticos', () => {
  const one = scriptedRun().snapshot();
  const two = scriptedRun().snapshot();
  assert.strictEqual(JSON.stringify(one), JSON.stringify(two));
});

test('ida y vuelta: los componentes replicados del espejo son idénticos', () => {
  const snap = scriptedRun().snapshot();
  const mirror = createWorld({ capacity: 8 });
  applySnapshot(mirror, snap);
  const back = snapshotOf(mirror, { tick: 0, timeOfDay: 0, foodNodes: new Map() });
  assert.deepStrictEqual(playersById(back), playersById(snap));
});

test('el snapshot es JSON-serializable: el round-trip por JSON no lo cambia', () => {
  const snap = scriptedRun().snapshot();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(snap)), snap);
});

test('un jugador eliminado desaparece del siguiente snapshot y applySnapshot lo borra del espejo', () => {
  const host = scriptedRun();
  const before = host.snapshot();
  assert.strictEqual(before.players.length, 2);
  const mirror = createWorld({ capacity: 8 });
  applySnapshot(mirror, before);
  host.removePlayer('B');
  const after = host.snapshot();
  assert.deepStrictEqual(after.players.map((p) => p.id), ['A']);
  applySnapshot(mirror, after);
  const back = snapshotOf(mirror, { tick: 0, timeOfDay: 0, foodNodes: new Map() });
  assert.deepStrictEqual(back.players.map((p) => p.id), ['A'], 'B desaparece del espejo');
  assert.deepStrictEqual(playersById(back), playersById(after));
});

test('un espejo con las entidades en otro orden queda igual (mapeo por id externo)', () => {
  const snap = scriptedRun().snapshot();
  const mirror = createWorld({ capacity: 8 });
  const mc = componentsOf(mirror);
  const eB = mirror.createEntity();
  mc.playerKey[eB] = 'B';
  const eA = mirror.createEntity();
  mc.playerKey[eA] = 'A';
  assert.ok(eA > eB, 'el espejo tiene los ids de entidad al revés');
  applySnapshot(mirror, snap);
  const back = snapshotOf(mirror, { tick: 0, timeOfDay: 0, foodNodes: new Map() });
  assert.deepStrictEqual(playersById(back), playersById(snap), 'cada id externo recibe sus componentes');
  const byKey = new Map(snap.players.map((p) => [p.id, p]));
  assert.strictEqual(mc.speciesName[eA], byKey.get('A').species);
  assert.strictEqual(mc.speciesName[eB], byKey.get('B').species);
});
