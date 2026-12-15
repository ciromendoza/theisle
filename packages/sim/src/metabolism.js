// @ts-check
/**
 * Sistema de metabolismo: stamina (gasto al correr, regeneración según la
 * actividad y bloqueo de carrera con runResumeRatio), hambre y sed (gasto por
 * actividad, con tasas de la especie según el growth), daño al llegar a cero y
 * muerte con la salud en cero. Al cambiar un máximo (growth o config en
 * caliente) conserva la proporción del valor. Saltea entidades muertas.
 * Determinista: sin azar y sin medir tiempos. Firma de sistema: (world, dt).
 */

import { statAt } from './curves.js';
import { componentsOf } from './components.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./curves.js').MetabolismConfig} MetabolismConfig */
/** @typedef {import('./components.js').DinoComponents} DinoComponents */
/** @typedef {import('../../core/src/types.js').World} World */

/**
 * @param {() => GameConfigs} getGameConfig Config vigente (data/), se lee en cada tick.
 * @returns {(world: World, dt: number) => void}
 */
export function createMetabolismSystem(getGameConfig) {
  return function metabolismSystem(world, dt) {
    const cfg = getGameConfig();
    const c = componentsOf(world);
    for (let id = 0; id < world.capacity; id += 1) {
      if (world.alive[id] === 0 || c.isDead[id] === 1) continue;
      processDino(world, id, cfg, dt);
    }
  };
}

/**
 * @param {World} world
 * @param {number} id
 * @param {GameConfigs} cfg
 * @param {number} dt
 */
function processDino(world, id, cfg, dt) {
  const c = componentsOf(world);
  const sp = cfg.species ? cfg.species[c.speciesName[id]] : undefined;
  const metabolism = cfg.metabolism;
  if (!sp || !metabolism) return;
  const curves = cfg.curves ? cfg.curves.curves : {};
  const g = c.growth[id];
  const maxes = {
    health: statAt(sp.stats.health, g, curves),
    stamina: statAt(sp.stats.stamina, g, curves),
    hunger: statAt(sp.metabolism.hungerCapacity, g, curves),
    thirst: statAt(sp.metabolism.thirstCapacity, g, curves),
  };
  const drains = {
    hunger: statAt(sp.metabolism.hungerDrainPerSec, g, curves),
    thirst: statAt(sp.metabolism.thirstDrainPerSec, g, curves),
  };
  rescale(c, id, maxes);
  const activity = activityOf(c, id);
  applyStamina(c, id, metabolism, maxes.stamina, activity, dt);
  applyHungerThirst(c, id, metabolism, drains, activity, dt);
  applyDamage(c, id, metabolism, dt);
}

/**
 * Conserva la proporción de cada valor cuando cambia su máximo.
 * @param {DinoComponents} c
 * @param {number} id
 * @param {{ health: number, stamina: number, hunger: number, thirst: number }} maxes
 */
function rescale(c, id, maxes) {
  rescaleOne(c.health, c.maxHealth, id, maxes.health);
  rescaleOne(c.stamina, c.maxStamina, id, maxes.stamina);
  rescaleOne(c.hunger, c.maxHunger, id, maxes.hunger);
  rescaleOne(c.thirst, c.maxThirst, id, maxes.thirst);
}

/**
 * @param {Float32Array} values
 * @param {Float32Array} maxes
 * @param {number} id
 * @param {number} target
 */
function rescaleOne(values, maxes, id, target) {
  const prev = maxes[id];
  if (prev > 0 && prev !== target) values[id] = (values[id] / prev) * target;
  maxes[id] = target;
  // Invariante de máximos: tras reescalar, ningún valor queda por encima del
  // máximo del growth actual (el reescalado proporcional amplifica cualquier
  // exceso anterior, p. ej. la cura sentada al tope de un máximo viejo).
  if (values[id] > target) values[id] = target;
}

/**
 * Actividad del dino: sit mientras está sentado (para hambre y sed); rest sin
 * intención de movimiento, o mientras bebe o come (isInteracting); run si la
 * intención trae run y puede correr; walk en el resto.
 * @param {DinoComponents} c
 * @param {number} id
 * @returns {'sit' | 'rest' | 'walk' | 'run'}
 */
function activityOf(c, id) {
  if (c.isSitting[id] === 1) return 'sit';
  if (c.isInteracting[id] === 1) return 'rest';
  const i = id * 2;
  const moving = c.intent[i] !== 0 || c.intent[i + 1] !== 0;
  if (!moving) return 'rest';
  return c.intentRun[id] === 1 && c.canRun[id] === 1 ? 'run' : 'walk';
}

/**
 * @param {DinoComponents} c
 * @param {number} id
 * @param {MetabolismConfig} metabolism
 * @param {number} maxStamina
 * @param {'sit' | 'rest' | 'walk' | 'run'} activity
 * @param {number} dt
 */
function applyStamina(c, id, metabolism, maxStamina, activity, dt) {
  const s = metabolism.stamina;
  if (activity === 'sit') return; // sentado: la regen es sitting.staminaRegenPerSec (en sit.js) y reemplaza a la de reposo
  if (activity === 'run') {
    c.stamina[id] = Math.max(0, c.stamina[id] - s.runDrainPerSec * dt);
    if (c.stamina[id] <= 0) c.canRun[id] = 0;
    return;
  }
  const rate = activity === 'rest' ? s.regenPerSecRest : s.regenPerSecWalk;
  c.stamina[id] = Math.min(maxStamina, c.stamina[id] + rate * dt);
  if (c.canRun[id] === 0 && c.stamina[id] >= maxStamina * s.runResumeRatio) c.canRun[id] = 1;
}

/**
 * @param {DinoComponents} c
 * @param {number} id
 * @param {MetabolismConfig} metabolism
 * @param {{ hunger: number, thirst: number }} drains
 * @param {'sit' | 'rest' | 'walk' | 'run'} activity
 * @param {number} dt
 */
function applyHungerThirst(c, id, metabolism, drains, activity, dt) {
  const hm = metabolism.multipliers.hunger[activity];
  const tm = metabolism.multipliers.thirst[activity];
  c.hunger[id] = Math.max(0, c.hunger[id] - drains.hunger * hm * dt);
  c.thirst[id] = Math.max(0, c.thirst[id] - drains.thirst * tm * dt);
}

/**
 * @param {DinoComponents} c
 * @param {number} id
 * @param {MetabolismConfig} metabolism
 * @param {number} dt
 */
function applyDamage(c, id, metabolism, dt) {
  let health = c.health[id];
  if (c.hunger[id] <= 0) health -= metabolism.hungerDamagePerSec * dt;
  if (c.thirst[id] <= 0) health -= metabolism.thirstDamagePerSec * dt;
  if (health <= 0) {
    c.health[id] = 0;
    c.isDead[id] = 1;
    c.isSitting[id] = 0;
    return;
  }
  c.health[id] = health;
}
