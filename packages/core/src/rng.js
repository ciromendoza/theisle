// @ts-check
/**
 * Generador pseudoaleatorio sembrable (xorshift32). Determinista: la misma
 * semilla produce siempre la misma secuencia. No usa el azar del entorno.
 */

/**
 * @typedef {Object} Rng
 * @property {() => number} next Float en [0, 1).
 * @property {(maxExclusive: number) => number} nextInt Entero en [0, maxExclusive).
 */

/**
 * Crea un generador con una semilla entera.
 * @param {number} seed
 * @returns {Rng}
 */
export function createRng(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;

  /**
   * @returns {number}
   */
  function next() {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  }

  /**
   * @param {number} maxExclusive
   * @returns {number}
   */
  function nextInt(maxExclusive) {
    if (!Number.isInteger(maxExclusive) || maxExclusive < 1) {
      throw new Error('maxExclusive debe ser un entero >= 1');
    }
    return Math.floor(next() * maxExclusive);
  }

  return { next, nextInt };
}
