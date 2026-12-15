// @ts-check
/**
 * Nodo de comida compartido: dos jugadores comiendo en el mismo tick bajan
 * la comida una sola vez por unidad consumida, y la disputa se resuelve por
 * id de ENTIDAD (no por orden de alta) sin importar el orden de setInput.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createGameHost, componentsOf } from '../src/index.js';
import { validGameConfigs } from './config-fixtures.js';

const DT = 1 / 20;

/** Host con drenajes en cero (el hambre solo cambia al comer). */
function herbHost() {
  const cfgs = validGameConfigs();
  cfgs.species.herb.metabolism.hungerDrainPerSec = { min: 0, max: 0 };
  cfgs.species.herb.metabolism.thirstDrainPerSec = { min: 0, max: 0 };
  return createGameHost({ getGameConfigs: () => cfgs });
}

/**
 * Jugador herbívoro sobre el nodo fern_1, con hambre 50 (máx 100).
 * @param {ReturnType<typeof createGameHost>} host
 * @param {number} entity
 */
function atFern(host, entity) {
  const c = componentsOf(host.getWorld());
  c.pos[entity * 2] = 4;
  c.pos[entity * 2 + 1] = 0;
  c.hunger[entity] = 50;
}

test('dos jugadores comiendo del mismo nodo bajan la comida una sola vez por unidad consumida', () => {
  const host = herbHost();
  const a = host.addPlayer('A', { species: 'herb' });
  const b = host.addPlayer('B', { species: 'herb' });
  atFern(host, a);
  atFern(host, b);
  host.setInput('A', { interact: true });
  host.setInput('B', { interact: true });
  host.advance(DT);
  const c = componentsOf(host.getWorld());
  const eatenA = c.hunger[a] - 50;
  const eatenB = c.hunger[b] - 50;
  assert.strictEqual(eatenA, 1, 'una unidad por tick (eatPerSec 20 × 0.05 s)');
  assert.strictEqual(eatenB, 1);
  assert.strictEqual(
    host.foodNodes.get('fern_1').remaining,
    10 - (eatenA + eatenB) / 1,
    'el nodo baja exactamente una vez por unidad consumida',
  );
});

/**
 * Disputa por el último unidad del nodo entre X2 (entidad reutilizada, más
 * nueva) e Y (más vieja); `first`/`second` ordenan las llamadas a setInput.
 * @param {string} first
 * @param {string} second
 */
function dispute(first, second) {
  const host = herbHost();
  host.addPlayer('X', { species: 'herb' });
  const y = host.addPlayer('Y', { species: 'herb' });
  host.removePlayer('X');
  const x2 = host.addPlayer('X2', { species: 'herb' });
  atFern(host, x2);
  atFern(host, y);
  host.foodNodes.get('fern_1').remaining = 1;
  host.setInput(first, { interact: true });
  host.setInput(second, { interact: true });
  host.advance(DT);
  const c = componentsOf(host.getWorld());
  return { x2, y, hungerX2: c.hunger[x2], hungerY: c.hunger[y], remaining: host.foodNodes.get('fern_1').remaining };
}

test('la disputa del nodo se resuelve por id de entidad, no por orden de alta ni por setInput', () => {
  const a = dispute('Y', 'X2');
  assert.ok(a.x2 < a.y, 'X2 es más nueva pero tiene menor id de entidad');
  assert.strictEqual(a.hungerX2, 51, 'el de menor id de entidad come la última unidad');
  assert.strictEqual(a.hungerY, 50, 'el otro no come');
  assert.strictEqual(a.remaining, 0);
  const b = dispute('X2', 'Y');
  assert.deepStrictEqual(
    [b.hungerX2, b.hungerY, b.remaining],
    [a.hungerX2, a.hungerY, a.remaining],
    'el resultado no depende del orden de setInput',
  );
});
