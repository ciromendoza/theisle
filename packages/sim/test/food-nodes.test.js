// @ts-check
/**
 * Estado de nodos de comida: sync por id (conserva, crea, quita y recorta al
 * nuevo amount) y reaparición llena tras respawnSec exactos.
 */
import test from 'node:test';
import assert from 'node:assert';
import {
  createFoodNodes,
  syncFoodNodes,
  tickFoodNodes,
} from '../src/food-nodes.js';

/** @typedef {import('../src/curves.js').WorldConfig} WorldConfig */
/** @typedef {import('../src/curves.js').FoodTypeConfig} FoodTypeConfig */

const FERN = /** @type {FoodTypeConfig} */ ({
  diets: ['herbivore'],
  amount: 8,
  hungerPerAmount: 10,
  eatPerSec: 2,
  respawnSec: 3,
  interactRadiusM: 1.5,
  color: '#4ade80',
});

/**
 * @param {Partial<FoodTypeConfig>} [patch]
 * @returns {FoodTypeConfig}
 */
function fern(patch = {}) {
  return { ...FERN, ...patch };
}

/**
 * @param {Array<[string, string]>} nodes id -> tipo
 * @returns {WorldConfig}
 */
function worldOf(nodes) {
  return {
    interaction: { requireStill: true, drinkPerSec: 25 },
    waterPoints: [],
    foodNodes: nodes.map(([id, food]) => ({ id, food, posM: [0, 0] })),
  };
}

test('sync crea nodos llenos, conserva los ids que siguen y quita los ausentes', () => {
  const nodes = createFoodNodes();
  const foods = { fern: fern() };
  syncFoodNodes(nodes, worldOf([['a', 'fern'], ['b', 'fern']]), foods);
  assert.strictEqual(nodes.get('a').remaining, 8);
  nodes.get('a').remaining = 4;
  nodes.get('a').respawnIn = 2;
  syncFoodNodes(nodes, worldOf([['a', 'fern'], ['c', 'fern']]), foods);
  assert.strictEqual(nodes.has('b'), false, 'el id ausente se quita');
  assert.strictEqual(nodes.get('a').remaining, 4, 'el id que sigue conserva su estado');
  assert.strictEqual(nodes.get('a').respawnIn, 2);
  assert.strictEqual(nodes.get('c').remaining, 8, 'el id nuevo nace lleno');
});

test('al recargar, la comida restante se recorta al nuevo amount del tipo', () => {
  const nodes = createFoodNodes();
  const world = worldOf([['a', 'fern']]);
  syncFoodNodes(nodes, world, { fern: fern() });
  nodes.get('a').remaining = 4;
  syncFoodNodes(nodes, world, { fern: fern({ amount: 3 }) });
  assert.strictEqual(nodes.get('a').remaining, 3, 'amount 3 < restante 4: se recorta');
  syncFoodNodes(nodes, world, { fern: fern({ amount: 6 }) });
  assert.strictEqual(nodes.get('a').remaining, 3, 'amount 6 > restante 3: se conserva');
});

test('un nodo agotado reaparece lleno tras respawnSec exactos, en pasos', () => {
  const nodes = createFoodNodes();
  const world = worldOf([['a', 'fern']]);
  const foods = { fern: fern() };
  syncFoodNodes(nodes, world, foods);
  const state = nodes.get('a');
  state.remaining = 0;
  state.respawnIn = 3;
  tickFoodNodes(nodes, world, foods, 1);
  tickFoodNodes(nodes, world, foods, 1);
  assert.strictEqual(state.remaining, 0, 'aún no');
  tickFoodNodes(nodes, world, foods, 1);
  assert.strictEqual(state.remaining, 8, 'lleno justo en el paso exacto');
  assert.strictEqual(state.respawnIn, 0);
});

test('sin config cargada el estado no se toca', () => {
  const nodes = createFoodNodes();
  syncFoodNodes(nodes, worldOf([['a', 'fern']]), { fern: fern() });
  syncFoodNodes(nodes, undefined, undefined);
  tickFoodNodes(nodes, undefined, undefined, 1);
  assert.strictEqual(nodes.get('a').remaining, 8);
});
