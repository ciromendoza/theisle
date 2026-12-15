// @ts-check
/**
 * Host de juego: alta/baja de jugadores, especies por defecto y por opción,
 * intenciones independientes, saneo de la entrada (setInput: pensada para
 * llegar de la red) y reinicio COMPLETO de la entidad reutilizada al volver
 * a dar de alta.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createGameHost, componentsOf } from '../src/index.js';
import { validGameConfigs } from './config-fixtures.js';

/** Host con configs de prueba. */
function hostWith() {
  const cfgs = validGameConfigs();
  const host = createGameHost({ getGameConfigs: () => cfgs });
  return { host, cfgs };
}

test('addPlayer crea la entidad con la especie por defecto de entity.json; las opciones la cambian', () => {
  const { host } = hostWith();
  const a = host.addPlayer('A');
  const c = componentsOf(host.getWorld());
  assert.strictEqual(c.speciesName[a], 'carn');
  assert.strictEqual(c.pos[a * 2], 0);
  assert.strictEqual(c.pos[a * 2 + 1], 0);
  const b = host.addPlayer('B', { species: 'herb' });
  assert.strictEqual(c.speciesName[b], 'herb');
  assert.strictEqual(host.snapshot().players.length, 2);
});

test('removePlayer elimina al jugador del mundo y del snapshot, y se lo vuelve a dar de alta', () => {
  const { host } = hostWith();
  host.addPlayer('A');
  host.removePlayer('A');
  assert.deepStrictEqual(host.snapshot().players, []);
  const again = host.addPlayer('A');
  assert.strictEqual(componentsOf(host.getWorld()).speciesName[again], 'carn');
  assert.strictEqual(host.snapshot().players.length, 1);
});

test('setInput con id de jugador desconocido lanza un error claro', () => {
  const { host } = hostWith();
  assert.throws(() => host.setInput('X', { x: 1 }), /setInput: jugador desconocido "X"/);
  assert.throws(() => host.removePlayer('X'), /removePlayer: jugador desconocido "X"/);
});

test('setInput sanea los ejes: numéricos finitos en [-1, 1]; cualquier otra cosa es 0', () => {
  const { host } = hostWith();
  const e = host.addPlayer('A');
  const c = componentsOf(host.getWorld());
  const i = e * 2;
  host.setInput('A', { x: 5 });
  assert.strictEqual(c.intent[i], 1);
  assert.strictEqual(c.intent[i + 1], 0);
  host.setInput('A', { y: -3 });
  assert.strictEqual(c.intent[i], 0);
  assert.strictEqual(c.intent[i + 1], -1);
  host.setInput('A', { x: 0.5, y: 0.25 });
  assert.strictEqual(c.intent[i], 0.5);
  assert.strictEqual(c.intent[i + 1], 0.25);
  const bad = [NaN, Infinity, -Infinity, '1', null, undefined, {}];
  for (const value of bad) {
    host.setInput('A', /** @type {any} */ ({ x: value, y: value }));
    assert.strictEqual(c.intent[i], 0, `x=${String(value)}`);
    assert.strictEqual(c.intent[i + 1], 0, `y=${String(value)}`);
  }
});

test('setInput limita la longitud del vector de intención a 1', () => {
  const { host } = hostWith();
  const e = host.addPlayer('A');
  const c = componentsOf(host.getWorld());
  host.setInput('A', { x: 1, y: 1 });
  const len = Math.hypot(c.intent[e * 2], c.intent[e * 2 + 1]);
  assert.ok(len <= 1 + 1e-6, `longitud ${len}`);
  assert.ok(len >= 0.99, `longitud ${len}`);
});

test('setInput: run, interact y sitToggle solo cuentan si son exactamente true', () => {
  const { host } = hostWith();
  const e = host.addPlayer('A');
  const c = componentsOf(host.getWorld());
  host.setInput('A', { run: 1, interact: 'true', sitToggle: 'true' });
  assert.strictEqual(c.intentRun[e], 0);
  assert.strictEqual(c.intentInteract[e], 0);
  assert.strictEqual(c.intentSitToggle[e], 0);
  host.setInput('A', { run: true, interact: true, sitToggle: true });
  assert.strictEqual(c.intentRun[e], 1);
  assert.strictEqual(c.intentInteract[e], 1);
  assert.strictEqual(c.intentSitToggle[e], 1);
});

test('addPlayer tras removePlayer resetea TODOS los componentes de la entidad reutilizada', () => {
  const { host } = hostWith();
  const e = host.addPlayer('A');
  const w = host.getWorld();
  const c = componentsOf(w);
  const i = e * 2;
  c.health[e] = 3;
  c.stamina[e] = 4;
  c.hunger[e] = 5;
  c.thirst[e] = 6;
  c.growth[e] = 0.7;
  c.isSitting[e] = 1;
  c.intentSitToggle[e] = 1;
  c.isInteracting[e] = 1;
  c.intentRun[e] = 1;
  c.intentInteract[e] = 1;
  c.canRun[e] = 0;
  c.intent[i] = 0.5;
  c.intent[i + 1] = -0.5;
  w.components.pos[i] = 9;
  w.components.pos[i + 1] = 9;
  // el estado de nodos es del host (compartido): no se hereda ni se resetea
  host.foodNodes.get('fern_1').remaining = 4;
  host.removePlayer('A');
  const again = host.addPlayer('A');
  assert.strictEqual(again, e, 'la entidad se reutiliza (LIFO del mundo)');
  assert.strictEqual(c.isSitting[e], 0, 'sin sentado heredado');
  assert.strictEqual(c.intentSitToggle[e], 0, 'sin latch heredado');
  assert.strictEqual(c.isInteracting[e], 0, 'sin interacción con nodos heredada');
  assert.strictEqual(c.intentRun[e], 0);
  assert.strictEqual(c.intentInteract[e], 0);
  assert.strictEqual(c.canRun[e], 1);
  assert.strictEqual(c.growth[e], 0);
  assert.strictEqual(c.health[e], 10);
  assert.strictEqual(c.stamina[e], 30);
  assert.strictEqual(c.hunger[e], 100);
  assert.strictEqual(c.thirst[e], 100);
  assert.strictEqual(c.intent[i], 0);
  assert.strictEqual(c.intent[i + 1], 0);
  assert.strictEqual(w.components.pos[i], 0);
  assert.strictEqual(w.components.pos[i + 1], 0);
  assert.strictEqual(host.foodNodes.get('fern_1').remaining, 4, 'los nodos son del host, no del jugador');
});

test('addPlayer con id ya registrado lanza un error claro', () => {
  const { host } = hostWith();
  host.addPlayer('A');
  assert.throws(() => host.addPlayer('A'), /addPlayer: jugador ya registrado "A"/);
});
