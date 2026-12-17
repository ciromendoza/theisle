// @ts-check
/**
 * Mordida (M5b1) por el flujo del host: compuertas (cooldown, stamina,
 * sentado, muerto; el aire gasta y arma), la marca se consume siempre,
 * orientación (intención normalizada, se conserva sin intención,
 * spawn.facingDeg), simultáneas A↔B con estados previos, M1 (el centinela -1
 * al aparecer y al reutilizar id), determinismo entre hosts y la ida y vuelta
 * del snapshot con los +4 campos replicados.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createGameHost } from '../src/game-host.js';
import { componentsOf, applySnapshot } from '../src/index.js';
import { validGameConfigs } from './config-fixtures.js';
import { createWorld } from '../../core/src/index.js';

const DT = 1 / 20;

/** Entidad con el id externo dado. */
function entityOf(world, key) {
  const c = componentsOf(world);
  for (let e = 0; e < world.capacity; e += 1) {
    if (world.alive[e] === 1 && c.playerKey[e] === key) return e;
  }
  return null;
}

/** Host con A y B enfrentados a distancia de mordida (A en (0,0), B en (2.5,0)). */
function duel() {
  const cfgs = validGameConfigs();
  // Salud plana: el rescale por growth no ensucia las comparaciones exactas.
  cfgs.species.carn.stats.health = { min: 10, max: 10 };
  const gameHost = createGameHost({ getGameConfigs: () => cfgs });
  gameHost.addPlayer('A', { species: 'carn' });
  gameHost.addPlayer('B', { species: 'carn' });
  const world = gameHost.getWorld();
  const a = /** @type {number} */ (entityOf(world, 'A'));
  const b = /** @type {number} */ (entityOf(world, 'B'));
  world.components.pos[b * 2] = 2.5;
  world.components.posPrev[b * 2] = 2.5;
  return { cfgs, gameHost, world, a, b };
}

test('compuerta de cooldown: el segundo intento no hace nada y la marca se consume', () => {
  const h = duel();
  const w = h.world.components;
  h.gameHost.setInput('A', { bite: true });
  h.gameHost.advance(DT);
  assert.strictEqual(w.health[h.b], 6, 'primer mordisco');
  const stamina = w.stamina[h.a];
  h.gameHost.setInput('A', { bite: true });
  h.gameHost.advance(DT);
  assert.strictEqual(w.health[h.b], 6, 'con cooldown: sin daño');
  assert.ok(Math.abs(w.stamina[h.a] - (stamina + 8 * DT)) < 1e-5, 'sin gasto extra (solo regen)');
  assert.strictEqual(w.intentBite[h.a], 0, 'la marca se consume siempre');
});

test('compuerta de stamina: con menos que el costo no muerde y la marca se consume', () => {
  const h = duel();
  const w = h.world.components;
  w.stamina[h.a] = 14.999;
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  assert.strictEqual(w.health[h.b], 10, 'sin stamina: sin daño');
  assert.strictEqual(w.biteCooldownRemaining[h.a], 0, 'sin cooldown armado');
  assert.strictEqual(w.intentBite[h.a], 0, 'la marca se consume igual');
});

test('compuerta sentado: el atacante sentado no muerde (marca descartada); el sentado que recibe se levanta', () => {
  const h = duel();
  const w = h.world.components;
  w.isSitting[h.a] = 1;
  h.gameHost.setInput('A', { bite: true }); // sin intención de movimiento: sigue sentado
  h.gameHost.advance(DT);
  assert.strictEqual(w.health[h.b], 10, 'sentado no ataca');
  assert.strictEqual(w.intentBite[h.a], 0, 'marca descartada');

  w.isSitting[h.a] = 0;
  w.isSitting[h.b] = 1;
  w.biteCooldownRemaining[h.a] = 0;
  w.growth[h.a] = 0; // el crecimiento del paso anterior no cambia el daño esperado
  h.gameHost.setInput('A', { bite: true });
  h.gameHost.advance(DT);
  assert.strictEqual(w.health[h.b], 6, 'el sentado SÍ es objetivo');
  assert.strictEqual(w.isSitting[h.b], 0, 'y se levanta al recibir daño');
});

test('compuerta de muerto: el dino muerto no muerde', () => {
  const h = duel();
  const w = h.world.components;
  w.isDead[h.a] = 1;
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  assert.strictEqual(w.health[h.b], 10, 'sin daño');
  assert.strictEqual(w.stamina[h.a], 30, 'sin gasto');
  assert.strictEqual(w.intentBite[h.a], 0, 'marca consumida igual');
});

test('morder al aire gasta stamina y arma el cooldown', () => {
  const h = duel();
  const w = h.world.components;
  w.pos[h.b * 2] = 30;
  w.posPrev[h.b * 2] = 30;
  h.gameHost.setInput('A', { bite: true });
  h.gameHost.advance(DT);
  assert.strictEqual(w.biteCooldownRemaining[h.a], 1.0, 'cooldown armado');
  assert.ok(Math.abs(w.stamina[h.a] - (30 - 15 + 8 * DT)) < 1e-5, 'gastó 15 (más el regen en reposo del paso)');
});

test('orientación: la intención no nula se normaliza y sin intención se conserva', () => {
  const h = duel();
  const w = h.world.components;
  // (0.3, 0.4) pasa el saneo por eje intacto y su normal es (0.6, 0.8).
  h.gameHost.setInput('A', { x: 0.3, y: 0.4 });
  h.gameHost.advance(DT);
  // facingX/Y y stamina son f32: tolerancia 1e-6 / 1e-5.
  assert.ok(Math.abs(w.facingX[h.a] - 0.6) < 1e-6 && Math.abs(w.facingY[h.a] - 0.8) < 1e-6, 'normalizado (0.3,0.4)→(0.6,0.8)');
  h.gameHost.setInput('A', { x: 0, y: 0 });
  h.gameHost.advance(DT);
  assert.ok(Math.abs(w.facingX[h.a] - 0.6) < 1e-6 && Math.abs(w.facingY[h.a] - 0.8) < 1e-6, 'se conserva sin intención');
});

test('orientación: spawn.facingDeg aplica al aparecer', () => {
  const cfgs = validGameConfigs();
  cfgs.world.spawn.facingDeg = 90;
  const gameHost = createGameHost({ getGameConfigs: () => cfgs });
  gameHost.addPlayer('A', { species: 'carn' });
  const w = componentsOf(gameHost.getWorld());
  const a = /** @type {number} */ (entityOf(gameHost.getWorld(), 'A'));
  assert.ok(Math.abs(w.facingX[a]) < 1e-12 && Math.abs(w.facingY[a] - 1) < 1e-12, '90° ⇒ (0, 1)');
});

test('simultáneas A↔B: ambos reciben daño con los estados previos, sin importar el orden de setInput', () => {
  for (const flip of [false, true]) {
    const h = duel();
    const w = h.world.components;
    w.facingX[h.b] = -1;
    w.facingY[h.b] = 0;
    const setA = () => h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
    const setB = () => h.gameHost.setInput('B', { x: -1, y: 0, bite: true });
    if (flip) { setB(); setA(); } else { setA(); setB(); }
    h.gameHost.advance(DT);
    assert.strictEqual(w.health[h.a], 6, `A recibió (orden ${flip ? 'B,A' : 'A,B'})`);
    assert.strictEqual(w.health[h.b], 6, `B recibió (orden ${flip ? 'B,A' : 'A,B'})`);
  }
});

test('M1: recién aparecido lastDamagedTick = -1; id reutilizado no hereda el daño', () => {
  const h = duel();
  const w = h.world.components;
  assert.strictEqual(w.lastDamagedTick[h.a], -1, 'recién aparecido: -1 (nunca destella)');
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  assert.ok(w.lastDamagedTick[h.b] >= 0, 'B quedó marcado');
  h.gameHost.removePlayer('B');
  h.gameHost.addPlayer('B', { species: 'carn' });
  const b2 = /** @type {number} */ (entityOf(h.world, 'B'));
  assert.strictEqual(w.lastDamagedTick[b2], -1, 'id reutilizado: resetea a -1');
});

test('determinismo: dos hosts con las mismas entradas producen snapshots idénticos', () => {
  const run = () => {
    const h = duel();
    for (let s = 0; s < 8; s += 1) {
      h.gameHost.setInput('A', { x: 1, y: 0, bite: s % 4 === 0 });
      h.gameHost.setInput('B', { x: -1, y: 0, bite: s % 4 === 2 });
      h.gameHost.advance(DT);
    }
    return JSON.stringify(h.gameHost.snapshot());
  };
  assert.strictEqual(run(), run(), 'mismo snapshot byte a byte');
});

test('snapshot: los +4 campos replicados viajan en ida y vuelta', () => {
  const h = duel();
  const w = h.world.components;
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  const snap = h.gameHost.snapshot();
  const playerB = snap.players.find((p) => p.id === 'B');
  for (const key of ['facingX', 'facingY', 'biteCooldownRemaining', 'lastDamagedTick']) {
    assert.ok(key in playerB, `el snapshot lleva ${key}`);
  }
  const mirror = createWorld({ capacity: 8 });
  applySnapshot(mirror, /** @type {any} */ (snap));
  const mb = /** @type {number} */ (entityOf(mirror, 'B'));
  const mc = componentsOf(mirror);
  assert.strictEqual(mc.lastDamagedTick[mb], w.lastDamagedTick[h.b], 'lastDamagedTick ida/vuelta');
  assert.strictEqual(mc.biteCooldownRemaining[mb], w.biteCooldownRemaining[h.b], 'cooldown ida/vuelta');
  assert.ok(Math.abs(mc.facingX[mb] - w.facingX[h.b]) < 1e-9, 'facingX ida/vuelta');
  // Y el snapshot del host cierra en el mismo tick que el daño (getTick inyectado).
  assert.strictEqual(snap.tick, w.lastDamagedTick[h.b], 'tick del snapshot == tick del daño');
});
