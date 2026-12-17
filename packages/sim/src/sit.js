// @ts-check
/**
 * Estado sentado. El evento de alternar es un latch puro (`markSitToggle` /
 * `consumeSitToggle`): el cliente marca la pulsación y la simulación la
 * consume exactamente una vez por paso — si un frame no ejecuta pasos la
 * marca se conserva; si ejecuta varios, solo el primero la ve. Se consume en
 * cada paso incluso con el dino muerto (no queda pendiente). El sistema
 * (world, dt), ejecutado después de la interacción y antes del movimiento:
 * alterna `isSitting` con el evento, se levanta en el mismo tick si hay
 * intención de movimiento (x, y o run distinto de cero) y el movimiento de
 * ese tick se aplica normal; un dino muerto no se sienta y se levanta. La
 * regla completa: el sentado se cancela al moverse O AL RECIBIR DAÑO (el
 * daño de la mordida lo levanta en la fase de aplicación, bite.js — M5b1). Con el
 * dino sentado aplica la cura (`healFractionPerSec` × salud máxima × dt hasta
 * el máximo, solo con hambre y sed > 0 si `healRequiresFed`) y la stamina
 * (`staminaRegenPerSec`, que REEMPLAZA la de reposo: el metabolismo no suma
 * nada mientras se está sentado). Los valores viven en data/metabolism.json
 * (sitting). Determinista: sin azar y sin medir tiempos.
 */

import { statAt } from './curves.js';
import { componentsOf } from './components.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./components.js').DinoComponents} DinoComponents */
/** @typedef {import('../../core/src/types.js').World} World */

/**
 * Marca el evento de alternar sentado (latch: queda pendiente hasta que un
 * paso lo consuma).
 * @param {DinoComponents} c
 * @param {number} id
 */
export function markSitToggle(c, id) {
  c.intentSitToggle[id] = 1;
}

/**
 * Consume la marca pendiente: la lee y la limpia. Devuelve true solo la
 * primera vez (una pulsación, un consumo).
 * @param {DinoComponents} c
 * @param {number} id
 * @returns {boolean}
 */
export function consumeSitToggle(c, id) {
  if (c.intentSitToggle[id] !== 1) return false;
  c.intentSitToggle[id] = 0;
  return true;
}

/**
 * @param {() => GameConfigs} getGameConfig Config vigente (data/), se lee en cada tick.
 * @returns {(world: World, dt: number) => void}
 */
export function createSitSystem(getGameConfig) {
  return function sitSystem(world, dt) {
    const cfg = getGameConfig();
    const c = componentsOf(world);
    for (let id = 0; id < world.capacity; id += 1) {
      if (world.alive[id] === 0) continue;
      const toggled = consumeSitToggle(c, id);
      if (c.isDead[id] === 1) {
        c.isSitting[id] = 0;
        continue;
      }
      if (toggled) c.isSitting[id] = c.isSitting[id] === 1 ? 0 : 1;
      const i = id * 2;
      const intent = world.components.intent;
      const wantsMove = intent[i] !== 0 || intent[i + 1] !== 0 || c.intentRun[id] === 1;
      if (c.isSitting[id] === 1 && wantsMove) c.isSitting[id] = 0;
      if (c.isSitting[id] === 1) healAndStamina(world, id, cfg, dt);
    }
  };
}

/**
 * Cura y stamina del dino sentado (los valores de data/metabolism.json).
 * @param {World} world
 * @param {number} id
 * @param {GameConfigs} cfg
 * @param {number} dt
 */
function healAndStamina(world, id, cfg, dt) {
  const c = componentsOf(world);
  const sp = cfg.species ? cfg.species[c.speciesName[id]] : undefined;
  const metabolism = cfg.metabolism;
  const sitting = metabolism ? metabolism.sitting : undefined;
  if (!sp || !metabolism || !sitting) return;
  const curves = cfg.curves ? cfg.curves.curves : {};
  const maxStamina = statAt(sp.stats.stamina, c.growth[id], curves);
  c.stamina[id] = Math.min(maxStamina, c.stamina[id] + sitting.staminaRegenPerSec * dt);
  const resume = metabolism.stamina.runResumeRatio;
  if (c.canRun[id] === 0 && c.stamina[id] >= maxStamina * resume) c.canRun[id] = 1;
  const fed = !sitting.healRequiresFed || (c.hunger[id] > 0 && c.thirst[id] > 0);
  if (!fed) return;
  const maxHealth = statAt(sp.stats.health, c.growth[id], curves);
  c.health[id] = Math.min(maxHealth, c.health[id] + sitting.healFractionPerSec * maxHealth * dt);
}
