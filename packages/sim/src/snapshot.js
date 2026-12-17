// @ts-check
/**
 * Snapshots: la lista ÚNICA de componentes replicados vive acá (puro, sin
 * DOM ni relojes). `snapshotOf` serializa el estado del juego —número de
 * tick, timeOfDay, nodos de comida y por jugador su id externo, especie y
 * componentes replicados— a un objeto JSON-serializable. `applySnapshot`
 * escribe ese estado sobre un mundo espejo MAPEANDO POR ID EXTERNO (los ids
 * de entidad del espejo pueden diferir): crea las entidades que falten,
 * escribe las que estén y elimina las de jugadores que ya no están en el
 * snapshot. Solo se escriben los componentes replicados (más el id externo y
 * la especie); los máximos NO se replican: el HUD los deriva de la config y
 * la etapa, y un cliente necesita las mismas configs que el host. Sin
 * binario ni delta (posterior).
 *
 * CAMBIO DE FORMATO (M5b1): cada jugador del snapshot agrega `facingX`,
 * `facingY` (orientación unitaria), `biteCooldownRemaining` (segundos) y
 * `lastDamagedTick` (tick del último daño; -1 si nunca). Van como escalón:
 * el cliente remoto los escribe tal cual desde el snapshot.
 */

/** @typedef {import('./components.js').DinoComponents} DinoComponents */
/** @typedef {import('./food-nodes.js').FoodNodes} FoodNodes */
/** @typedef {import('../../core/src/types.js').World} World */

import { componentsOf } from './components.js';

/** Componentes replicados: la lista vive SOLO en este módulo. */
const F32_REPLICATED = ['growth', 'health', 'stamina', 'hunger', 'thirst', 'facingX', 'facingY', 'biteCooldownRemaining'];
const U8_REPLICATED = ['isDead', 'isSitting', 'canRun'];
const I32_REPLICATED = ['lastDamagedTick'];

/** Nombres de los componentes replicados (incluye el par pos x,y). */
export const REPLICATED_COMPONENTS = ['pos', ...F32_REPLICATED, ...U8_REPLICATED, ...I32_REPLICATED];

/**
 * @typedef {Object} PlayerSnapshot
 * @property {string} id Id externo del jugador.
 * @property {string} species
 * @property {number[]} pos [x, y] en metros.
 * @property {number} growth
 * @property {number} health
 * @property {number} stamina
 * @property {number} hunger
 * @property {number} thirst
 * @property {number} isDead
 * @property {number} isSitting
 * @property {number} canRun
 * @property {number} facingX Orientación unitaria (M5b1; escalón).
 * @property {number} facingY
 * @property {number} biteCooldownRemaining Segundos de recarga de la mordida (M5b1).
 * @property {number} lastDamagedTick Tick del último daño; -1 si nunca (M5b1).
 */

/**
 * @typedef {Object} GameSnapshot
 * @property {number} tick
 * @property {number} timeOfDay
 * @property {Array<{ id: string, remaining: number, respawnIn: number }>} foodNodes
 * @property {PlayerSnapshot[]} players
 */

/**
 * @param {DinoComponents} c
 * @param {number} id
 * @returns {PlayerSnapshot}
 */
function replicaOf(c, id) {
  /** @type {any} */
  const out = { pos: [c.pos[id * 2], c.pos[id * 2 + 1]] };
  for (const key of F32_REPLICATED) out[key] = c[key][id];
  for (const key of U8_REPLICATED) out[key] = c[key][id];
  for (const key of I32_REPLICATED) out[key] = c[key][id];
  return out;
}

/**
 * Escribe solo los componentes replicados (lo demás no se toca).
 * @param {DinoComponents} c
 * @param {number} id
 * @param {PlayerSnapshot} rep
 */
function writeReplica(c, id, rep) {
  c.pos[id * 2] = rep.pos[0];
  c.pos[id * 2 + 1] = rep.pos[1];
  for (const key of F32_REPLICATED) c[key][id] = rep[key];
  for (const key of U8_REPLICATED) c[key][id] = rep[key];
  for (const key of I32_REPLICATED) c[key][id] = rep[key];
}

/**
 * Snapshot JSON-serializable del mundo: los jugadores salen en orden de id
 * de entidad.
 * @param {World} world
 * @param {{ tick: number, timeOfDay: number, foodNodes: FoodNodes }} aux
 * @returns {GameSnapshot}
 */
export function snapshotOf(world, aux) {
  const c = componentsOf(world);
  /** @type {PlayerSnapshot[]} */
  const players = [];
  for (let id = 0; id < world.capacity; id += 1) {
    const key = c.playerKey ? c.playerKey[id] : '';
    if (world.alive[id] === 0 || !key) continue;
    players.push({ id: key, species: c.speciesName[id], ...replicaOf(c, id) });
  }
  return {
    tick: aux.tick,
    timeOfDay: aux.timeOfDay,
    foodNodes: [...aux.foodNodes.entries()].map(([id, s]) => ({
      id, remaining: s.remaining, respawnIn: s.respawnIn,
    })),
    players,
  };
}

/**
 * Entidad del jugador por id externo, o -1.
 * @param {World} world
 * @param {string} key
 */
function findPlayer(world, key) {
  const c = componentsOf(world);
  if (!c.playerKey) return -1;
  for (let id = 0; id < world.capacity; id += 1) {
    if (world.alive[id] === 1 && c.playerKey[id] === key) return id;
  }
  return -1;
}

/**
 * Escribe el snapshot sobre un mundo espejo por id externo: crea entidades
 * faltantes (limpiando intenciones y latches de la entidad reutilizada),
 * escribe los replicados y elimina las entidades de jugadores ausentes.
 * @param {World} world
 * @param {GameSnapshot} snap
 */
export function applySnapshot(world, snap) {
  const c = componentsOf(world);
  const wanted = new Set(snap.players.map((p) => p.id));
  for (let id = 0; id < world.capacity; id += 1) {
    const key = c.playerKey[id];
    if (!key || world.alive[id] === 0 || wanted.has(key)) continue;
    world.destroyEntity(id);
    c.playerKey[id] = '';
  }
  for (const p of snap.players) {
    let entity = findPlayer(world, p.id);
    if (entity === -1) {
      entity = world.createEntity();
      c.playerKey[entity] = p.id;
      c.intent[entity * 2] = 0;
      c.intent[entity * 2 + 1] = 0;
      c.intentRun[entity] = 0;
      c.intentInteract[entity] = 0;
      c.isInteracting[entity] = 0;
      c.intentSitToggle[entity] = 0;
      c.intentBite[entity] = 0;
    }
    c.speciesName[entity] = p.species;
    writeReplica(c, entity, p);
  }
}
