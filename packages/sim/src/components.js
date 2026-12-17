// @ts-check
/**
 * Componentes del dino en el ECS: typed arrays adjuntados a world.components
 * (growth, health, stamina, hunger, thirst, speciesId, isDead, canRun más
 * intentRun, intentInteract, isInteracting y la caché de máximos). El nombre de
 * especie vive por entidad y los sistemas resuelven por nombre: el registry
 * de especies asigna ids estables por nombre y SOLO agrega (nunca reordena ni
 * reutiliza ids), así reordenar las claves de species.json no cambia nada.
 */

/** @typedef {import('./curves.js').SpeciesConfig} SpeciesConfig */
/** @typedef {import('./curves.js').CurvesMap} CurvesMap */
/** @typedef {import('../../core/src/types.js').World} World */

import { statsAt } from './curves.js';

/**
 * @typedef {Object} SpeciesRegistry
 * @property {(name: string) => number} idOf Id estable por nombre (solo agrega).
 * @property {(id: number) => string} nameOf Nombre de un id ('' si no existe).
 */

/**
 * @typedef {Object} DinoComponents
 * @property {Float32Array} pos
 * @property {Float32Array} posPrev
 * @property {Float32Array} intent
 * @property {Float32Array} growth
 * @property {Float32Array} health
 * @property {Float32Array} stamina
 * @property {Float32Array} hunger
 * @property {Float32Array} thirst
 * @property {Int32Array} speciesId
 * @property {Uint8Array} isDead
 * @property {Uint8Array} canRun
 * @property {Uint8Array} intentRun
 * @property {Uint8Array} intentInteract
 * @property {Uint8Array} isInteracting
 * @property {Uint8Array} intentSitToggle Marca del evento de alternar sentado (latch: se consume una vez por paso).
 * @property {Uint8Array} isSitting
 * @property {Float32Array} facingX Orientación (vector unitario) hacia donde mira el dino.
 * @property {Float32Array} facingY
 * @property {Uint8Array} intentBite Marca del evento de mordida (latch: se consume una vez por paso).
 * @property {Float32Array} biteCooldownRemaining Segundos restantes de recarga de la mordida.
 * @property {Int32Array} lastDamagedTick Tick del último daño recibido; -1 (centinela) si nunca.
 * @property {string[]} speciesName
 * @property {string[]} playerKey Id externo del jugador (para snapshots); '' si no es jugador.
 * @property {Float32Array} maxHealth
 * @property {Float32Array} maxStamina
 * @property {Float32Array} maxHunger
 * @property {Float32Array} maxThirst
 */

/**
 * @typedef {Object} SpawnOptions
 * @property {SpeciesRegistry} registry
 * @property {string} name
 * @property {number} startGrowth
 * @property {SpeciesConfig} species
 * @property {CurvesMap} curves
 */

/** @returns {SpeciesRegistry} */
export function createSpeciesRegistry() {
  /** @type {Map<string, number>} */
  const ids = new Map();
  /** @type {string[]} */
  const names = [];
  return {
    idOf(name) {
      const found = ids.get(name);
      if (found !== undefined) return found;
      const id = names.length;
      ids.set(name, id);
      names.push(name);
      return id;
    },
    nameOf(id) {
      return names[id] ?? '';
    },
  };
}

/**
 * Adjunta los componentes del dino al mundo (idempotente).
 * @param {World} world
 */
export function ensureDinoComponents(world) {
  const c = /** @type {Record<string, any>} */ (world.components);
  if (c.growth) return;
  const n = world.capacity;
  c.growth = new Float32Array(n);
  c.health = new Float32Array(n);
  c.stamina = new Float32Array(n);
  c.hunger = new Float32Array(n);
  c.thirst = new Float32Array(n);
  c.speciesId = new Int32Array(n);
  c.isDead = new Uint8Array(n);
  c.canRun = new Uint8Array(n);
  c.intentRun = new Uint8Array(n);
  c.intentInteract = new Uint8Array(n);
  c.isInteracting = new Uint8Array(n);
  c.intentSitToggle = new Uint8Array(n);
  c.isSitting = new Uint8Array(n);
  c.facingX = new Float32Array(n);
  c.facingY = new Float32Array(n);
  c.intentBite = new Uint8Array(n);
  c.biteCooldownRemaining = new Float32Array(n);
  c.lastDamagedTick = new Int32Array(n).fill(-1);
  c.speciesName = [];
  c.playerKey = [];
  c.maxHealth = new Float32Array(n);
  c.maxStamina = new Float32Array(n);
  c.maxHunger = new Float32Array(n);
  c.maxThirst = new Float32Array(n);
}

/**
 * @param {World} world
 * @returns {DinoComponents}
 */
export function componentsOf(world) {
  ensureDinoComponents(world);
  return /** @type {DinoComponents} */ (world.components);
}

/**
 * Deja una entidad lista para jugar: growth inicial y barras llenas para ese
 * growth, viva y capaz de correr.
 * @param {World} world
 * @param {number} id
 * @param {SpawnOptions} options
 */
export function spawnDino(world, id, options) {
  const c = componentsOf(world);
  const { registry, name, startGrowth, species, curves } = options;
  const s = statsAt(species, startGrowth, curves);
  c.speciesName[id] = name;
  c.speciesId[id] = registry.idOf(name);
  c.growth[id] = startGrowth;
  c.isDead[id] = 0;
  c.canRun[id] = 1;
  c.intentRun[id] = 0;
  c.intentInteract[id] = 0;
  c.isInteracting[id] = 0;
  c.intentSitToggle[id] = 0;
  c.isSitting[id] = 0;
  c.intentBite[id] = 0;
  c.biteCooldownRemaining[id] = 0;
  // Centinela: nunca destella (la comparación del destello es explícita).
  c.lastDamagedTick[id] = -1;
  c.facingX[id] = 1;
  c.facingY[id] = 0;
  c.maxHealth[id] = s.health;
  c.health[id] = s.health;
  c.maxStamina[id] = s.stamina;
  c.stamina[id] = s.stamina;
  c.maxHunger[id] = s.hungerCapacity;
  c.hunger[id] = s.hungerCapacity;
  c.maxThirst[id] = s.thirstCapacity;
  c.thirst[id] = s.thirstCapacity;
}
