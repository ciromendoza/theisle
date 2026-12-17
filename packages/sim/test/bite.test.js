// @ts-check
/**
 * Mordida (M5b1): selección de objetivo y daño, resueltos por el servidor vía
 * el host (setInput + advance). Bordes EXACTOS e inclusivos: alcance
 * (dist(centros) − rA − rB ≤ rangeM) y cono (|atan2(cross, dot)| ≤ arcDeg/2,
 * atan2(1,1) = π/4 exacto). Radios = sizeM/2 (= 1 con hostSpecies). Un solo
 * objetivo: el de borde más cercano; empate por id de entidad menor.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createGameHost } from '../src/game-host.js';
import { componentsOf } from '../src/index.js';
import { validGameConfigs } from './config-fixtures.js';

const DT = 1 / 20;

/** Entidad con el id externo dado (como findEntity del cliente). */
function entityOf(world, key) {
  const c = componentsOf(world);
  for (let e = 0; e < world.capacity; e += 1) {
    if (world.alive[e] === 1 && c.playerKey[e] === key) return e;
  }
  return null;
}

/** Host con dos jugadores (A = entidad menor) y sus ids. */
function hostWith(species = 'carn', mutate = (/** @type {any} */ _) => {}) {
  const cfgs = validGameConfigs();
  mutate(cfgs);
  const gameHost = createGameHost({ getGameConfigs: () => cfgs });
  gameHost.addPlayer('A', { species });
  gameHost.addPlayer('B', { species });
  const world = gameHost.getWorld();
  const a = /** @type {number} */ (entityOf(world, 'A'));
  const b = /** @type {number} */ (entityOf(world, 'B'));
  return { cfgs, gameHost, world, a, b };
}

/** Masa dispar (1↔8) y salud alta para ver el daño sin tocar el techo. */
const MASS_SPREAD = (/** @type {any} */ cfgs) => {
  cfgs.species.carn.stats.mass = { min: 1, max: 8 };
  cfgs.species.carn.stats.health = { min: 100, max: 100 };
};

/**
 * Coloca a A en (0,0) (mirará +x con el input) y a B en (xB, yB).
 * @param {ReturnType<typeof hostWith>} h
 * @param {number} xB
 * @param {number} yB
 */
function place(h, xB, yB) {
  for (const [e, x, y] of [[h.a, 0, 0], [h.b, xB, yB]]) {
    h.world.components.pos[e * 2] = x;
    h.world.components.pos[e * 2 + 1] = y;
    h.world.components.posPrev[e * 2] = x;
    h.world.components.posPrev[e * 2 + 1] = y;
  }
}

test('en alcance y en cono: daña al objetivo (borde ≤ rangeM inclusivo)', () => {
  const h = hostWith();
  place(h, 3, 0); // centro 3 − radios 2 = borde 1.0 exacto
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  const c = h.world.components;
  assert.strictEqual(c.health[h.b], 6, 'daño 4 (biteDamage growth 0) sobre salud 10');
  assert.strictEqual(c.health[h.a], 10, 'A no se daña a sí mismo');
});

test('justo fuera de alcance: nadie recibe y A pierde stamina y arma cooldown (aire)', () => {
  const h = hostWith();
  place(h, 3.0001, 0); // borde 1.0001 > rangeM
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  const c = h.world.components;
  assert.strictEqual(c.health[h.b], 10, 'B intacto');
  assert.strictEqual(c.biteCooldownRemaining[h.a], 1.0, 'cooldown armado igual');
  assert.ok(c.stamina[h.a] < 30, 'la stamina igual se gastó');
});

test('justo fuera del cono lo ignora; en el borde exacto de 45° lo daña', () => {
  const fuera = hostWith();
  place(fuera, 1, 1.0001); // atan2(1.0001, 1) > π/4
  fuera.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  fuera.gameHost.advance(DT);
  assert.strictEqual(fuera.world.components.health[fuera.b], 10, 'fuera del cono: intacto');

  const borde = hostWith();
  place(borde, 1, 1); // atan2(1, 1) = π/4 exacto: el borde SÍ entra
  borde.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  borde.gameHost.advance(DT);
  assert.strictEqual(borde.world.components.health[borde.b], 6, 'en el borde del cono: dañado');
});

test('dos objetivos: muerde al de borde más cercano', () => {
  const h = hostWith();
  const world = h.world;
  const c3 = addThird(h);
  // A en (0,0) mirando +x; B en (3, 0.1) borde ≈ 1.0017; C en (2.5, 0) borde 0.5
  place(h, 3, 0.1);
  world.components.pos[c3 * 2] = 2.5;
  world.components.pos[c3 * 2 + 1] = 0;
  world.components.posPrev[c3 * 2] = 2.5;
  world.components.posPrev[c3 * 2 + 1] = 0;
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  assert.strictEqual(world.components.health[c3], 6, 'C (borde más cercano) recibe');
  assert.strictEqual(world.components.health[h.b], 10, 'B (más lejos) intacto');
});

/** Tercer jugador con id externo 'C'. */
function addThird(h) {
  h.gameHost.addPlayer('C', { species: 'carn' });
  return /** @type {number} */ (entityOf(h.world, 'C'));
}

test('empate de distancia: gana el id de entidad menor', () => {
  const h = hostWith();
  const c3 = addThird(h);
  // A en (0,0) mirando +x; B y C simétricos en distancia: (2, 1) y (2, −1)
  place(h, 2, -1);
  const w = h.world.components;
  w.pos[c3 * 2] = 2;
  w.pos[c3 * 2 + 1] = 1;
  w.posPrev[c3 * 2] = 2;
  w.posPrev[c3 * 2 + 1] = 1;
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  // B (entidad menor que C) fue creado primero ⇒ id menor ⇒ recibe él.
  assert.strictEqual(w.health[h.b], 6, 'B (id menor) recibe el empate');
  assert.strictEqual(w.health[c3], 10, 'C intacto');
});

test('ignora a los muertos: solo el vivo en rango recibe', () => {
  const h = hostWith();
  const c3 = addThird(h);
  place(h, 2.5, 0); // B: borde 0.5
  const w = h.world.components;
  w.pos[c3 * 2] = 2.5;
  w.pos[c3 * 2 + 1] = 0.2;
  w.posPrev[c3 * 2] = 2.5;
  w.posPrev[c3 * 2 + 1] = 0.2;
  w.isDead[h.b] = 1;
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  assert.strictEqual(w.health[h.b], 10, 'el muerto no recibe');
  assert.strictEqual(w.health[c3], 6, 'el vivo sí');
});

test('daño exacto: biteDamage(growth) × clamp de masa; el extremo superior mata el mismo tick', () => {
  const h = hostWith('carn', MASS_SPREAD);
  const w = h.world.components;
  // A pesa 8 (growth 1) y B pesa 1 (growth 0) ⇒ razón 8 → clamp 2.
  w.growth[h.a] = 1;
  w.growth[h.b] = 0;
  place(h, 3, 0);
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  // biteDamage(1) = 12; 12 × 2 = 24 sobre salud 100.
  assert.strictEqual(w.health[h.b], 76, '12 × clamp(8/1 → 2) = 24');
  // Extremo que mata: B con salud 20 (< 24) ⇒ 0 y el metabolismo lo marca en el MISMO tick.
  w.health[h.b] = 20;
  w.biteCooldownRemaining[h.a] = 0;
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  assert.strictEqual(w.health[h.b], 0, 'salud sin bajar de 0');
  assert.strictEqual(w.isDead[h.b], 1, 'muerto el mismo tick (lo marca el metabolismo)');
});

test('daño exacto: la razón de masa mínima se limita a massFactorMin (0.5)', () => {
  const h = hostWith('carn', MASS_SPREAD);
  const w = h.world.components;
  w.growth[h.a] = 0; // masa 1, biteDamage 4
  w.growth[h.b] = 1; // masa 8
  w.health[h.b] = 20;
  place(h, 3, 0);
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  // 4 × clamp(1/8 → 0.5) = 2 sobre 20.
  assert.strictEqual(w.health[h.b], 18, '4 × clamp(1/8 → 0.5) = 2');
});

test('lastDamagedTick = tick del paso = tick del snapshot (getTick = state.tick + 1)', () => {
  const h = hostWith();
  place(h, 3, 0);
  h.gameHost.setInput('A', { x: 1, y: 0, bite: true });
  h.gameHost.advance(DT);
  const snap = h.gameHost.snapshot();
  assert.strictEqual(snap.tick, 1);
  assert.strictEqual(h.world.components.lastDamagedTick[h.b], 1, 'daño registrado en el tick del paso');
  assert.strictEqual(snap.players.find((p) => p.id === 'B').lastDamagedTick, 1, 'viaja en el snapshot');
});
