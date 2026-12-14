// @ts-check
/**
 * Estado de los nodos de comida del mundo: por id, comida restante y
 * temporizador de reaparición. El estado vive por id, así una recarga de
 * world.json o foods.json conserva los nodos que siguen existiendo (con la
 * comida restante recortada al nuevo amount de su tipo), crea los nuevos
 * llenos y quita los ausentes. Determinista: sin azar y sin medir tiempos.
 */

/** @typedef {import('./curves.js').WorldConfig} WorldConfig */
/** @typedef {import('./curves.js').FoodTypeConfig} FoodTypeConfig */

/**
 * @typedef {Object} FoodNodeState
 * @property {number} remaining Comida restante del nodo.
 * @property {number} respawnIn Segundos que faltan para reaparecer (0 = activo).
 */

/** @typedef {Map<string, FoodNodeState>} FoodNodes */

/** @returns {FoodNodes} */
export function createFoodNodes() {
  return new Map();
}

/**
 * Sincroniza el estado con la config vigente: crea los nodos nuevos (llenos),
 * quita los que ya no existen y recorta la comida restante al nuevo amount del
 * tipo. Sin config cargada no hace nada.
 * @param {FoodNodes} nodes
 * @param {WorldConfig | undefined} world
 * @param {Record<string, FoodTypeConfig> | undefined} foods
 */
export function syncFoodNodes(nodes, world, foods) {
  if (!world || !foods) return;
  /** @type {Set<string>} */
  const wanted = new Set();
  for (const node of world.foodNodes) {
    const food = foods[node.food];
    if (!food) continue;
    wanted.add(node.id);
    const state = nodes.get(node.id);
    if (!state) {
      nodes.set(node.id, { remaining: food.amount, respawnIn: 0 });
    } else {
      state.remaining = Math.min(state.remaining, food.amount);
    }
  }
  for (const id of [...nodes.keys()]) {
    if (!wanted.has(id)) nodes.delete(id);
  }
}

/**
 * Avanza los temporizadores de reaparición: un nodo agotado vuelve a estar
 * lleno (con el amount de su tipo vigente) al llegar a cero.
 * @param {FoodNodes} nodes
 * @param {WorldConfig | undefined} world
 * @param {Record<string, FoodTypeConfig> | undefined} foods
 * @param {number} dt
 */
export function tickFoodNodes(nodes, world, foods, dt) {
  if (!world || !foods) return;
  for (const node of world.foodNodes) {
    const state = nodes.get(node.id);
    const food = foods[node.food];
    if (!state || !food || state.respawnIn <= 0) continue;
    state.respawnIn -= dt;
    if (state.respawnIn <= 0) {
      state.respawnIn = 0;
      state.remaining = food.amount;
    }
  }
}
