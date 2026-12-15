// @ts-check
/**
 * Interacción con el mundo: objetivo más cercano (agua o comida permitida por
 * la dieta) y sistema de beber/comer. Determinista: sin DOM, sin relojes, sin
 * azar. Firma de sistema: (world, dt); se ejecuta antes del metabolismo.
 */

import { componentsOf } from './components.js';
import { syncFoodNodes, tickFoodNodes } from './food-nodes.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./curves.js').WorldConfig} WorldConfig */
/** @typedef {import('./food-nodes.js').FoodNodes} FoodNodes */
/** @typedef {import('../../core/src/types.js').World} World */

/**
 * @typedef {Object} Interactable
 * @property {'water' | 'food'} kind
 * @property {string} id
 * @property {number[]} posM
 * @property {number} interactRadiusM
 * @property {string} [food] Tipo de comida (solo kind food).
 */

/**
 * Objetivo interactuable más cercano dentro de su radio: agua, o comida cuya
 * dieta permita a `diet` y que tenga comida restante (los agotados no
 * cuentan). Sin objetivo → null. Empate de distancia → gana el primero en el
 * orden de declaración (agua antes que comida). Pura.
 * @param {{ x: number, y: number }} pos
 * @param {string} diet
 * @param {GameConfigs} cfgs
 * @param {FoodNodes} nodes
 * @returns {Interactable | null}
 */
export function nearestInteractable(pos, diet, cfgs, nodes) {
  const world = cfgs.world;
  const foods = cfgs.foods;
  if (!world) return null;
  /** @type {Interactable | null} */
  let best = null;
  let bestD = Infinity;
  /** @param {Interactable} target */
  const consider = (target) => {
    const d = Math.hypot(target.posM[0] - pos.x, target.posM[1] - pos.y);
    if (d <= target.interactRadiusM && d < bestD) {
      best = target;
      bestD = d;
    }
  };
  for (const point of world.waterPoints) {
    consider({
      kind: 'water', id: point.id,
      posM: point.posM, interactRadiusM: point.interactRadiusM,
    });
  }
  if (foods) {
    for (const node of world.foodNodes) {
      const food = foods[node.food];
      const state = nodes.get(node.id);
      if (!food || !state || state.remaining <= 0) continue;
      if (!food.diets.includes(diet)) continue;
      consider({
        kind: 'food', id: node.id, food: node.food,
        posM: node.posM, interactRadiusM: food.interactRadiusM,
      });
    }
  }
  return best;
}

/**
 * Sistema de interacción: beber y comer con el objetivo más cercano, y
 * reaparición de los nodos agotados. El dino muerto no interactúa; con
 * requireStill tampoco se interactúa con intención de movimiento. Mientras se
 * bebe o come, isInteracting marca la actividad como reposo para el
 * metabolismo. Sin sobrealimentación: al llegar al máximo no se consume.
 * @param {() => GameConfigs} getGameConfig Config vigente (data/), se lee en cada tick.
 * @param {FoodNodes} nodes Estado de nodos (se sincroniza con cada config nueva).
 * @returns {(world: World, dt: number) => void}
 */
export function createInteractSystem(getGameConfig, nodes) {
  /** @type {WorldConfig | undefined} */
  let syncedWorld;
  /** @type {Record<string, import('./curves.js').FoodTypeConfig> | undefined} */
  let syncedFoods;
  return function interactSystem(world, dt) {
    const cfgs = getGameConfig();
    if (cfgs.world !== syncedWorld || cfgs.foods !== syncedFoods) {
      syncedWorld = cfgs.world;
      syncedFoods = cfgs.foods;
      syncFoodNodes(nodes, cfgs.world, cfgs.foods);
    }
    tickFoodNodes(nodes, cfgs.world, cfgs.foods, dt);
    const c = componentsOf(world);
    for (let id = 0; id < world.capacity; id += 1) {
      c.isInteracting[id] = 0;
      if (world.alive[id] === 0 || c.isDead[id] === 1 || !cfgs.world) continue;
      processDino(world, id, cfgs, nodes, dt);
    }
  };
}

/**
 * @param {World} world
 * @param {number} id
 * @param {GameConfigs} cfgs
 * @param {FoodNodes} nodes
 * @param {number} dt
 */
function processDino(world, id, cfgs, nodes, dt) {
  const c = componentsOf(world);
  const i = id * 2;
  const moving = c.intent[i] !== 0 || c.intent[i + 1] !== 0;
  if (c.intentInteract[id] !== 1) return;
  if (cfgs.world.interaction.requireStill && moving && c.isSitting[id] !== 1) return;
  const sp = cfgs.species ? cfgs.species[c.speciesName[id]] : undefined;
  const target = nearestInteractable(
    { x: world.components.pos[i], y: world.components.pos[i + 1] },
    sp ? sp.diet : '',
    cfgs,
    nodes,
  );
  if (!target) return;
  c.isInteracting[id] = 1;
  if (target.kind === 'water') {
    c.thirst[id] = Math.min(c.maxThirst[id], c.thirst[id] + cfgs.world.interaction.drinkPerSec * dt);
    return;
  }
  eatFood(c, id, target, cfgs.foods, nodes, dt);
}

/**
 * @param {import('./components.js').DinoComponents} c
 * @param {number} id
 * @param {Interactable} target
 * @param {Record<string, import('./curves.js').FoodTypeConfig> | undefined} foods
 * @param {FoodNodes} nodes
 * @param {number} dt
 */
function eatFood(c, id, target, foods, nodes, dt) {
  const food = foods && target.food ? foods[target.food] : undefined;
  const state = nodes.get(target.id);
  if (!food || !state) return;
  const want = Math.min(food.eatPerSec * dt, state.remaining);
  const need = food.hungerPerAmount > 0
    ? Math.max(0, (c.maxHunger[id] - c.hunger[id]) / food.hungerPerAmount)
    : 0;
  const units = Math.min(want, need);
  if (units <= 0) return;
  state.remaining = Math.max(0, state.remaining - units);
  c.hunger[id] = Math.min(c.maxHunger[id], c.hunger[id] + units * food.hungerPerAmount);
  if (state.remaining <= 0) state.respawnIn = food.respawnSec;
}
