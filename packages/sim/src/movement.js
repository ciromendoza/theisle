// @ts-check
/**
 * Sistema de movimiento: delega la física por entidad en la función pura
 * `stepEntityMovement` (step-movement.js), la misma que usa la predicción
 * del cliente. El sistema arma el estado por entidad (velocidades y tamaño
 * del growth con statAt, como siempre), guarda posPrev y llama a la función.
 * El multiplicador sale de la celda bajo el centro del dino; el dino es un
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
import { stepEntityMovement } from './step-movement.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./terrain-grid.js').TerrainGrid} TerrainGrid */
/** @typedef {import('../../core/src/types.js').World} World */

/** El saneo de la intención (ejes [-1, 1], longitud <= 1) es el del host. */
const MAX_INTENT_LENGTH = 1;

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
      const i = id * 2;
      const x = pos[i];
      const y = pos[i + 1];
      posPrev[i] = x;
      posPrev[i + 1] = y;
      if (c.isSitting[id] === 1) continue; // sentado: movimiento cero
      const state = {
        x,
        y,
        sizeM: statAt(sp.stats.sizeM, c.growth[id], curves),
        speedWalk: statAt(sp.stats.speedWalk, c.growth[id], curves),
        speedRun: statAt(sp.stats.speedRun, c.growth[id], curves),
        canRun: c.canRun[id],
        isSitting: 0,
        isDead: 0,
      };
      stepEntityMovement(
        state,
        { x: intent[i], y: intent[i + 1], run: c.intentRun[id] === 1 },
        { maxIntentLength: MAX_INTENT_LENGTH },
        grid,
        dt,
      );
      pos[i] = state.x;
      pos[i + 1] = state.y;
    }
  };
}
