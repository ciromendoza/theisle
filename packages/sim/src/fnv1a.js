// @ts-check
/**
 * FNV-1a de 32 bits sobre bytes: la primitiva del hash de configuración.
 * Pura, sin dependencias y compartida (el test usa los vectores conocidos del
 * algoritmo: vacío = 0x811c9dc5, "a" = 0xe40c292c).
 */

/**
 * @param {Uint8Array} bytes
 * @returns {number} Hash de 32 bits sin signo.
 */
export function fnv1a32OfBytes(bytes) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
