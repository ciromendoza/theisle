// @ts-check
/**
 * Sistema de movimiento: intención × velocidad × multiplicador de terreno ×
 * dt sobre la posición. La velocidad (caminar o correr) sale de la especie y
 * el growth; corre si la intención trae run y el dino puede correr. El
 * multiplicador sale de la celda bajo el centro del dino. El dino es un
 * círculo de radio sizeM / 2 y la colisión se resuelve por ejes separados
 * (x primero, después y): si el círculo propuesto toca una celda no
 * caminable, ese eje no avanza (así se desliza por las paredes). Si el
 * círculo actual ya se superpone con lo bloqueado (creció pegado a una pared
 * o el mapa cambió en caliente), solo se permite un eje cuya posición
 * propuesta no se meta más adentro. El dino muerto no se mueve. Determinista:
 * sin azar y sin medir tiempos. Firma de sistema: (world, dt).
 */

import { statAt } from './curves.js';
import { componentsOf } from './components.js';
import { minClearance, speedMultiplierAt } from './terrain-grid.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./terrain-grid.js').TerrainGrid} TerrainGrid */
/** @typedef {import('../../core/src/types.js').World} World */

/**
 * Si el eje puede moverse: sin superposición, la posición propuesta no debe
 * tocar lo bloqueado (despeje >= radio); con superposición actual, la
 * propuesta no debe tener menor despeje que la actual (sin meterse más
 * adentro).
 * @param {TerrainGrid} grid
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} radius
 * @returns {boolean}
 */
function canMoveAxis(grid, x0, y0, x1, y1, radius) {
  const s0 = minClearance(grid, x0, y0);
  const s1 = minClearance(grid, x1, y1);
  if (s0 >= radius) return s1 >= radius;
  return s1 >= s0;
}

/**
 * @param {() => GameConfigs} getGameConfig Config vigente (data/), se lee en cada tick.
 * @param {() => TerrainGrid | null} [getGrid] Grilla de terreno vigente (hot reload reconstruye).
 * @returns {(world: World, dt: number) => void}
 */
export function createMovementSystem(getGameConfig, getGrid) {
  return function movementSystem(world, dt) {
    const cfg = getGameConfig();
    const grid = getGrid ? getGrid() : null;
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
      const radius = statAt(sp.stats.sizeM, c.growth[id], curves) / 2;
      const i = id * 2;
      const x = pos[i];
      const y = pos[i + 1];
      posPrev[i] = x;
      posPrev[i + 1] = y;
      if (c.isSitting[id] === 1) continue; // sentado: movimiento cero
      const mult = grid ? speedMultiplierAt(grid, x, y) : 1;
      const step = speed * mult * dt;
      const nx = x + intent[i] * step;
      const ny = y + intent[i + 1] * step;
      if (!grid || canMoveAxis(grid, x, y, nx, y, radius)) pos[i] = nx;
      if (!grid || canMoveAxis(grid, pos[i], y, pos[i], ny, radius)) pos[i + 1] = ny;
    }
  };
}
