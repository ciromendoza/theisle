// @ts-check
/**
 * Sistema de movimiento: intención × velocidad × dt sobre la posición.
 * Determinista: sin azar y sin medir tiempos por su cuenta. Firma de sistema:
 * (world, dt) => void.
 */

/**
 * @typedef {import('../../core/src/types.js').World} World
 * @typedef {import('../../core/src/types.js').EntityConfig} EntityConfig
 */

/**
 * @param {() => Pick<EntityConfig, 'speedMps'>} getConfig
 *   Config vigente (data/entity.json); se lee en cada tick, así un cambio en
 *   caliente de speedMps surte efecto sin recrear el sistema.
 * @returns {(world: World, dt: number) => void}
 */
export function createMovementSystem(getConfig) {
  return function movementSystem(world, dt) {
    const { speedMps } = getConfig();
    const { pos, posPrev, intent } = world.components;
    for (let id = 0; id < world.capacity; id += 1) {
      if (world.alive[id] === 0) continue;
      const i = id * 2;
      posPrev[i] = pos[i];
      posPrev[i + 1] = pos[i + 1];
      pos[i] += intent[i] * speedMps * dt;
      pos[i + 1] += intent[i + 1] * speedMps * dt;
    }
  };
}
