// @ts-check
/**
 * Interacción: objetivo más cercano (radio, empate, agotados, dieta), beber y
 * comer con clamps y sin sobrealimentación, requireStill, dino muerto,
 * actividad de reposo mientras interactúa y determinismo.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import {
  createInteractSystem,
  nearestInteractable,
} from '../src/interact.js';
import {
  createFoodNodes,
  syncFoodNodes,
} from '../src/food-nodes.js';
import { createSpeciesRegistry, spawnDino, componentsOf } from '../src/components.js';
import { createMetabolismSystem } from '../src/metabolism.js';

/** @typedef {import('../src/curves.js').GameConfigs} GameConfigs */
/** @typedef {import('../src/curves.js').SpeciesConfig} SpeciesConfig */
/** @typedef {import('../src/food-nodes.js').FoodNodes} FoodNodes */

const CARNIVORE = /** @type {SpeciesConfig} */ ({
  diet: 'carnivore',
  stages: [{ name: 'cria', fromGrowth: 0 }, { name: 'adulto', fromGrowth: 1 }],
  growth: { timeToAdultSec: 60 },
  stats: {
    health: { min: 10, max: 20 }, stamina: { min: 10, max: 20 },
    speedWalk: { min: 1, max: 2 }, speedRun: { min: 2, max: 4 },
    mass: { min: 1, max: 2 }, sizeM: { min: 1, max: 2 }, biteDamage: { min: 2, max: 8 },
  },
  metabolism: {
    hungerCapacity: { min: 100, max: 200 }, thirstCapacity: { min: 100, max: 200 },
    hungerDrainPerSec: { min: 2, max: 4 }, thirstDrainPerSec: { min: 2, max: 4 },
  },
  color: '#d9644a',
});

/** @type {GameConfigs} */
const cfg = {
  entity: { species: 'carnivoro_a', startGrowth: 0 },
  species: { carnivoro_a: CARNIVORE },
  curves: { curves: { linear: [[0, 0], [1, 1]] } },
  metabolism: {
    multipliers: {
      hunger: { rest: 0.5, walk: 1, run: 2 },
      thirst: { rest: 0.5, walk: 1, run: 2 },
    },
    hungerDamagePerSec: 3,
    thirstDamagePerSec: 3,
    stamina: {
      runDrainPerSec: 10, regenPerSecRest: 4,
      regenPerSecWalk: 2, runResumeRatio: 0.25,
    },
  },
  foods: {
    fern: {
      diets: ['herbivore'], amount: 6, hungerPerAmount: 10,
      eatPerSec: 2, respawnSec: 20, interactRadiusM: 1.5, color: '#4ade80',
    },
    carcass: {
      diets: ['carnivore'], amount: 4, hungerPerAmount: 10,
      eatPerSec: 2, respawnSec: 30, interactRadiusM: 1.5, color: '#b0563f',
    },
  },
  world: {
    spawn: { posM: [0, 0] },
    interaction: { requireStill: true, drinkPerSec: 25 },
    waterPoints: [{ id: 'w1', posM: [0, 0], interactRadiusM: 2, color: '#38bdf8' }],
    foodNodes: [
      { id: 'f1', food: 'fern', posM: [5, 0] },
      { id: 'c1', food: 'carcass', posM: [-5, 0] },
    ],
  },
};

/**
 * @returns {{ world: import('../../core/src/types.js').World, id: number, c: import('../src/components.js').DinoComponents, nodes: FoodNodes, tick: (dt: number) => void }}
 */
function spawnOne() {
  const world = createWorld({ capacity: 2 });
  const id = world.createEntity();
  spawnDino(world, id, {
    registry: createSpeciesRegistry(),
    name: 'carnivoro_a',
    startGrowth: 0,
    species: cfg.species.carnivoro_a,
    curves: cfg.curves.curves,
  });
  const nodes = createFoodNodes();
  syncFoodNodes(nodes, cfg.world, cfg.foods);
  const interact = createInteractSystem(() => cfg, nodes);
  return { world, id, c: componentsOf(world), nodes, tick: (dt) => interact(world, dt) };
}

test('objetivo más cercano dentro del radio; fuera del radio no hay objetivo', () => {
  const nodes = createFoodNodes();
  syncFoodNodes(nodes, cfg.world, cfg.foods);
  const near = nearestInteractable({ x: -4.5, y: 0 }, 'carnivore', cfg, nodes);
  assert.strictEqual(near && near.id, 'c1');
  assert.strictEqual(nearestInteractable({ x: 20, y: 20 }, 'carnivore', cfg, nodes), null);
});

test('empate de distancia: gana el primero en el orden de declaración', () => {
  const nodes = createFoodNodes();
  /** @type {GameConfigs} */
  const tied = {
    ...cfg,
    world: {
      interaction: cfg.world.interaction,
      waterPoints: [
        { id: 'w_a', posM: [1, 0], interactRadiusM: 3, color: '#38bdf8' },
        { id: 'w_b', posM: [-1, 0], interactRadiusM: 3, color: '#38bdf8' },
      ],
      foodNodes: [],
    },
  };
  assert.strictEqual(nearestInteractable({ x: 0, y: 0 }, 'carnivore', tied, nodes).id, 'w_a');
});

test('los nodos agotados no cuentan y el carnívoro no come fern', () => {
  const nodes = createFoodNodes();
  syncFoodNodes(nodes, cfg.world, cfg.foods);
  nodes.get('c1').remaining = 0;
  assert.strictEqual(
    nearestInteractable({ x: -5, y: 0 }, 'carnivore', cfg, nodes),
    null,
    'agotado: no es objetivo',
  );
  assert.strictEqual(
    nearestInteractable({ x: 5, y: 0 }, 'carnivore', cfg, nodes),
    null,
    'dieta no permitida: no es objetivo',
  );
  const herb = nearestInteractable({ x: 5, y: 0 }, 'herbivore', cfg, nodes);
  assert.strictEqual(herb && herb.id, 'f1');
});

test('beber suma drinkPerSec * dt y se detiene en el máximo', () => {
  const a = spawnOne();
  a.c.thirst[a.id] = 50;
  a.c.intentInteract[a.id] = 1;
  a.tick(1);
  assert.strictEqual(a.c.thirst[a.id], 75);
  a.tick(2);
  assert.strictEqual(a.c.thirst[a.id], 100, 'se detiene en el máximo');
});

test('con requireStill no se bebe en movimiento; con false sí', () => {
  const a = spawnOne();
  a.c.thirst[a.id] = 50;
  a.c.intentInteract[a.id] = 1;
  a.c.intent[a.id * 2] = 1;
  a.tick(1);
  assert.strictEqual(a.c.thirst[a.id], 50, 'en movimiento no bebe');
  /** @type {GameConfigs} */
  const loose = {
    ...cfg,
    world: { ...cfg.world, interaction: { requireStill: false, drinkPerSec: 25 } },
  };
  const b = spawnOne();
  b.c.thirst[b.id] = 50;
  b.c.intentInteract[b.id] = 1;
  b.c.intent[b.id * 2] = 1;
  createInteractSystem(() => loose, b.nodes)(b.world, 1);
  assert.strictEqual(b.c.thirst[b.id], 75, 'con requireStill false bebe en movimiento');
});

test('comer suma unidades * hungerPerAmount y consume solo lo restante', () => {
  const a = spawnOne();
  a.c.pos[a.id * 2] = -5;
  a.c.hunger[a.id] = 90;
  a.c.intentInteract[a.id] = 1;
  a.nodes.get('c1').remaining = 0.5;
  a.tick(1);
  assert.strictEqual(a.c.hunger[a.id], 95, '0.5 unidades × 10 de hambre');
  assert.strictEqual(a.nodes.get('c1').remaining, 0, 'solo se come lo que quedaba');
  assert.strictEqual(a.nodes.get('c1').respawnIn, 30, 'agotado: arranca el timer con respawnSec');
});

test('con el hambre al máximo no se gasta comida del nodo', () => {
  const a = spawnOne();
  a.c.pos[a.id * 2] = -5;
  a.c.hunger[a.id] = 100;
  a.c.intentInteract[a.id] = 1;
  a.tick(1);
  assert.strictEqual(a.nodes.get('c1').remaining, 4, 'sin sobrealimentación');
});

test('el dino muerto no interactúa', () => {
  const a = spawnOne();
  a.c.thirst[a.id] = 50;
  a.c.isDead[a.id] = 1;
  a.c.intentInteract[a.id] = 1;
  a.tick(1);
  assert.strictEqual(a.c.thirst[a.id], 50);
  assert.strictEqual(a.c.isInteracting[a.id], 0);
});

test('mientras bebe o come, la actividad de metabolismo cuenta como rest', () => {
  const a = spawnOne();
  a.c.intentInteract[a.id] = 1;
  a.c.intent[a.id * 2] = 1;
  createInteractSystem(() => ({ ...cfg, world: { ...cfg.world, interaction: { requireStill: false, drinkPerSec: 25 } } }), a.nodes)(a.world, 1);
  const metabolism = createMetabolismSystem(() => cfg);
  metabolism(a.world, 1);
  assert.strictEqual(a.c.hunger[a.id], 99, 'drena como rest (2 × 0.5)');
  const b = spawnOne();
  b.c.intent[b.id * 2] = 1;
  metabolism(b.world, 1);
  assert.strictEqual(b.c.hunger[b.id], 98, 'sin interactuar drena como walk (2 × 1)');
});

test('el conjunto de interacción es determinista', () => {
  const run = () => {
    const a = spawnOne();
    for (let k = 0; k < 20; k += 1) {
      a.c.intentInteract[a.id] = k % 2;
      a.c.intent[a.id * 2] = k % 3 === 0 ? 1 : 0;
      a.tick(0.5);
    }
    return [
      Array.from(a.nodes.values()).map((s) => [s.remaining, s.respawnIn]),
      a.c.thirst[a.id], a.c.hunger[a.id],
    ];
  };
  assert.deepStrictEqual(run(), run());
});

test('con requireStill true, cualquier intención de movimiento impide comer', () => {
  const a = spawnOne();
  a.c.pos[a.id * 2] = -5;
  a.c.hunger[a.id] = 90;
  a.c.intentInteract[a.id] = 1;
  for (const [x, y] of [[1, 0], [0, -1], [-0.6, 0.8]]) {
    a.c.intent[a.id * 2] = x;
    a.c.intent[a.id * 2 + 1] = y;
    a.tick(1);
    assert.strictEqual(a.c.hunger[a.id], 90, `no come con intención (${x}, ${y})`);
    assert.strictEqual(a.c.isInteracting[a.id], 0);
  }
  assert.strictEqual(a.nodes.get('c1').remaining, 4, 'el nodo no se gasta');
});

test('con requireStill false, comer con intención de movimiento sí funciona', () => {
  const b = spawnOne();
  b.c.pos[b.id * 2] = -5;
  b.c.hunger[b.id] = 90;
  b.c.intentInteract[b.id] = 1;
  b.c.intent[b.id * 2 + 1] = -1;
  const loose = createInteractSystem(
    () => ({ ...cfg, world: { ...cfg.world, interaction: { requireStill: false, drinkPerSec: 25 } } }),
    b.nodes,
  );
  loose(b.world, 1);
  assert.strictEqual(b.c.hunger[b.id], 100, '1 unidad × 10 de hambre con requireStill false');
  assert.strictEqual(b.nodes.get('c1').remaining, 3, 'se gasta el nodo');
});
