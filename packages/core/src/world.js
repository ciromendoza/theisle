// @ts-check
/**
 * ECS mínimo: entidades como enteros, componentes como typed arrays,
 * sistemas como funciones (world, dt) => void. Solo lo que este paso necesita:
 * posición, posición previa (para interpolar) e intención de movimiento.
 */

/**
 * @typedef {import('./types.js').World} World
 */

/**
 * Crea un mundo con capacidad fija.
 * @param {{ capacity?: number }} [options]
 * @returns {World}
 */
export function createWorld({ capacity = 64 } = {}) {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new Error('capacity debe ser un entero >= 1');
  }
  const pos = new Float32Array(capacity * 2);
  const posPrev = new Float32Array(capacity * 2);
  const intent = new Float32Array(capacity * 2);
  const alive = new Uint8Array(capacity);
  /** @type {number[]} */
  const free = [];
  for (let id = capacity - 1; id >= 0; id -= 1) free.push(id);

  return {
    capacity,
    components: { pos, posPrev, intent },
    alive,
    createEntity() {
      const id = free.pop();
      if (id === undefined) throw new Error('mundo lleno: sin entidades libres');
      alive[id] = 1;
      const i = id * 2;
      pos[i] = 0;
      pos[i + 1] = 0;
      posPrev[i] = 0;
      posPrev[i + 1] = 0;
      intent[i] = 0;
      intent[i + 1] = 0;
      return id;
    },
    destroyEntity(id) {
      if (alive[id] === 0) return false;
      alive[id] = 0;
      free.push(id);
      return true;
    },
  };
}
