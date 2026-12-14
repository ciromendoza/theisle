// @ts-check
/**
 * Sistema de movimiento: intención × velocidad × dt sobre la posición. La
 * velocidad (caminar o correr) sale de la especie y el growth; corre si la
 * intención trae run y el dino puede correr. El dino muerto no se mueve.
 * Determinista: sin azar y sin medir tiempos. Firma de sistema: (world, dt).
 */

import { statAt } from './curves.js';
import { componentsOf } from './components.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('../../core/src/types.js').World} World */

/**
 * @param {() => GameConfigs} getGameConfig Config vigente (data/), se lee en cada tick.
 * @returns {(world: World, dt: number) => void}
 */
export function createMovementSystem(getGameConfig) {
  return function movementSystem(world, dt) {
    const cfg = getGameConfig();
    const c = componentsOf(world);
    const { pos, posPrev, intent } = world.components;
    for (let id = 0; id < world.capacity; id += 1) {
      if (world.alive[id] === 0 || c.isDead[id] === 1) continue;
      const sp = cfg.species ? cfg.species[c.speciesName[id]] : undefined;
      if (!sp) continue;
      const curves = cfg.curves ? cfg.curves.curves : {};
      const running = c.intentRun[id] === 1 && c.canRun[id] === 1;
      const field = running ? sp.stats.speedRun : sp.stats.speedWalk;
      const speed = statAt(field, c.growth[id], curves);
      const i = id * 2;
      posPrev[i] = pos[i];
      posPrev[i + 1] = pos[i + 1];
      pos[i] += intent[i] * speed * dt;
      pos[i + 1] += intent[i + 1] * speed * dt;
    }
  };
}
