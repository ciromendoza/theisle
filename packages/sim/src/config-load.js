// @ts-check
/**
 * Carga de configuración sin navegador: la lista de archivos, el parseo
 * JSON, la validación por esquema (con los defaults del esquema), las
 * reglas semánticas del juego y el desempaquetado para los sistemas. La
 * lectura se inyecta (fetch en el navegador, fs en Node): este módulo no
 * toca el DOM ni consulta relojes. Todo fallo es un ConfigError (core) con
 * archivo y ruta en el mensaje.
 */

import { validateSchema, ConfigError } from '../../core/src/index.js';
import { checkGameConfig } from './config-rules.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('../../core/src/types.js').SchemaError} SchemaError */

/** Archivos de data/ que administra la carga, en orden (net va después de sim: sus reglas leen tickHz). */
export const CONFIG_FILES = [
  'sim', 'entity', 'species', 'curves', 'metabolism', 'foods', 'world',
  'terrain', 'map', 'daynight', 'audio', 'render', 'atlas', 'net', 'combat',
];

/** Archivos cuyo contenido alimenta las reglas semánticas del juego. */
export const GAME_CONFIG_FILES = [
  'entity', 'species', 'curves', 'metabolism', 'foods', 'world', 'terrain',
  'map', 'daynight', 'sim', 'render', 'net', 'combat',
];

/**
 * Config de juego con las formas de los sistemas: especies, comidas y
 * terrenos desempaquetados de sus archivos. Tolera archivos ausentes.
 * @param {(name: string) => any} rawOf Valor por nombre de archivo.
 * @returns {GameConfigs}
 */
export function gameConfigsFrom(rawOf) {
  const speciesRaw = rawOf('species');
  const foodsRaw = rawOf('foods');
  const terrainRaw = rawOf('terrain');
  return {
    entity: rawOf('entity'),
    species: speciesRaw ? speciesRaw.species : undefined,
    curves: rawOf('curves'),
    metabolism: rawOf('metabolism'),
    foods: foodsRaw ? foodsRaw.foods : undefined,
    world: rawOf('world'),
    terrain: terrainRaw ? terrainRaw.terrains : undefined,
    map: rawOf('map'),
    daynight: rawOf('daynight'),
    sim: rawOf('sim'),
    render: rawOf('render'),
    net: rawOf('net'),
    combat: rawOf('combat'),
  };
}

/**
 * Parsea texto JSON: el valor o los errores (ruta vacía) sin lanzar.
 * @param {string} text
 * @returns {{ ok: true, value: any } | { ok: false, errors: SchemaError[] }}
 */
export function parseConfigText(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (cause) {
    return {
      ok: false,
      errors: [{ path: '', message: `JSON con sintaxis invalida (${String(cause?.message ?? cause)})` }],
    };
  }
}

/**
 * Valida un archivo parseado: esquema (con defaults materializados) y, si es
 * de juego, reglas semánticas contra la config vigente (el archivo en curso
 * se sustituye por su valor materializado).
 * @param {string} name
 * @param {any} parsed
 * @param {any} schema
 * @param {(name: string) => any} rawOf Valores vigentes por nombre.
 * @returns {{ ok: boolean, value: any, errors: SchemaError[] }}
 */
export function checkConfigFile(name, parsed, schema, rawOf) {
  const result = validateSchema(parsed, schema);
  if (!result.ok) return { ok: false, value: result.value, errors: result.errors };
  const value = result.value;
  if (!GAME_CONFIG_FILES.includes(name)) return { ok: true, value, errors: [] };
  const candidate = gameConfigsFrom((n) => (n === name ? value : rawOf(n)));
  const sem = checkGameConfig(candidate);
  return { ok: sem.ok, value, errors: sem.ok ? [] : sem.errors };
}

/**
 * Carga completa desde una lectura síncrona inyectada: esquemas y configs en
 * orden, con esquema y semántica. Lanza ConfigError (archivo y ruta) ante
 * cualquier fallo.
 * @param {{ readFile: (relPath: string) => string }} options
 * @returns {{ configs: GameConfigs, raws: Record<string, any> }}
 */
export function loadGameConfigs({ readFile }) {
  /** @type {Record<string, any>} */
  const raws = {};
  for (const name of CONFIG_FILES) {
    const schemaParsed = parseConfigText(readFile(`data/schema/${name}.schema.json`));
    if (!schemaParsed.ok) throw new ConfigError(`${name}.schema.json`, schemaParsed.errors);
    const parsed = parseConfigText(readFile(`data/${name}.json`));
    if (!parsed.ok) throw new ConfigError(`${name}.json`, parsed.errors);
    const checked = checkConfigFile(name, parsed.value, schemaParsed.value, (n) => raws[n]);
    if (!checked.ok) throw new ConfigError(`${name}.json`, checked.errors);
    raws[name] = checked.value;
  }
  return { configs: gameConfigsFrom((n) => raws[n]), raws };
}
