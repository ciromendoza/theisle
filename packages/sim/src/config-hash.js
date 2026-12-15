// @ts-check
/**
 * Hash de configuración: FNV-1a de 32 bits sobre el JSON canónico (claves
 * ordenadas recursivamente) de las configs de juego desempaquetadas. El
 * servidor lo manda en welcome y el cliente compara contra el propio: si
 * difieren, los datos de data/ no coinciden y se avisa sin bloquear. Puro: sin
 * relojes, sin azar y sin dependencias; el mismo valor produce siempre el
 * mismo hash sin importar el orden de las claves.
 */

import { fnv1a32OfBytes } from './fnv1a.js';

/**
 * JSON canónico: las claves de cada objeto van ordenadas (los arrays
 * conservan su orden); los valores undefined se serializan como null.
 * @param {any} value
 * @returns {string}
 */
export function canonicalJson(value) {
  if (value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/**
 * FNV-1a 32 bits del texto UTF-8, en hex de 8 caracteres.
 * @param {string} text
 * @returns {string}
 */
export function fnv1a32(text) {
  return fnv1a32OfBytes(new TextEncoder().encode(text))
    .toString(16)
    .padStart(8, '0');
}

/**
 * Hash de las configs de juego (objeto GameConfigs desempaquetado), en hex de
 * 8 caracteres.
 * @param {any} configs
 * @returns {string}
 */
export function configHash(configs) {
  return fnv1a32(canonicalJson(configs));
}
