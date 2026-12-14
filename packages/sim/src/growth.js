// @ts-check
/**
 * Sistema de crecimiento: growth sube dt / timeToAdultSec hasta 1, con el
 * timeToAdultSec de la especie vigente. Saltea entidades muertas.
 * Determinista: sin azar y sin medir tiempos. Firma de sistema: (world, dt).
 */

import { nextGrowth } from './curves.js';
import { componentsOf } from './components.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('../../core/src/types.js').World} World */

/**
 * @param {() => GameConfigs} getGameConfig Config vigente (data/), se lee en cada tick.
 * @returns {(world: World, dt: number) => void}
 */
export function createGrowthSystem(getGameConfig) {
  return function growthSystem(world, dt) {
    const cfg = getGameConfig();
    const c = componentsOf(world);
    for (let id = 0; id < world.capacity; id += 1) {
      if (world.alive[id] === 0 || c.isDead[id] === 1) continue;
      const sp = cfg.species ? cfg.species[c.speciesName[id]] : undefined;
      if (!sp) continue;
      c.growth[id] = nextGrowth(c.growth[id], dt, sp.growth.timeToAdultSec);
    }
  };
}
