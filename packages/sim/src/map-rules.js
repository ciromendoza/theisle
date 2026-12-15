// @ts-check
/**
 * Reglas semánticas de terrain.json, map.json y el desplazamiento por tick:
 * claves de exactamente un carácter, speedMultiplier y cellSizeM positivos,
 * filas rectangulares (mismo largo, al menos una fila), cada carácter del mapa
 * existe en terrain.json, spawn/agua/comida dentro del mapa y sobre celdas
 * caminables, alcanzables desde el spawn por celdas caminables (adyacencia de
 * 4 vecinos; ignora el tamaño del dino) y desplazamiento máximo por tick
 * menor que la mitad de la celda. Cada error indica archivo, ruta y motivo.
 */

import {
  createTerrainGrid,
  isWalkableAt,
  reachableCells,
  cellColAt,
  cellRowAt,
} from './terrain-grid.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./curves.js').MapConfig} MapConfig */
/** @typedef {import('./curves.js').TerrainType} TerrainType */
/** @typedef {import('./config-rules.js').RuleError} RuleError */

const TERRAIN_FILE = 'terrain.json';
const MAP_FILE = 'map.json';
const SPECIES_FILE = 'species.json';

/**
 * @param {GameConfigs} configs
 * @param {RuleError[]} errors
 */
export function checkMapRules(configs, errors) {
  if (configs.terrain) checkTerrain(configs.terrain, errors);
  if (configs.map) checkMap(configs.map, errors);
  if (configs.map && configs.terrain) checkMapChars(configs.map, configs.terrain, errors);
  if (configs.map && configs.terrain && configs.world) {
    checkMapWorld(configs.map, configs.terrain, configs.world, errors);
  }
  if (configs.species && configs.terrain && configs.map && configs.sim) {
    checkTickDisplacement(configs.species, configs.terrain, configs.map, configs.sim, errors);
  }
}

/**
 * Claves de exactamente un carácter y speedMultiplier positivo.
 * @param {Record<string, TerrainType>} terrains
 * @param {RuleError[]} errors
 */
function checkTerrain(terrains, errors) {
  for (const [char, type] of Object.entries(terrains)) {
    if (char.length !== 1) {
      errors.push({
        file: TERRAIN_FILE,
        path: `terrains.${char}`,
        message: `la clave debe ser exactamente un carácter (tiene "${char}")`,
      });
    }
    const mult = type ? type.speedMultiplier : undefined;
    if (typeof mult === 'number' && !(mult > 0)) {
      errors.push({
        file: TERRAIN_FILE,
        path: `terrains.${char}.speedMultiplier`,
        message: `debe ser positivo (tiene ${mult})`,
      });
    }
  }
}

/**
 * cellSizeM positivo y filas rectangulares (mismo largo, al menos una fila).
 * @param {MapConfig} map
 * @param {RuleError[]} errors
 */
function checkMap(map, errors) {
  if (typeof map.cellSizeM === 'number' && !(map.cellSizeM > 0)) {
    errors.push({
      file: MAP_FILE,
      path: 'cellSizeM',
      message: `debe ser positivo (tiene ${map.cellSizeM})`,
    });
  }
  const rows = map.rows ?? [];
  if (rows.length === 0) {
    errors.push({ file: MAP_FILE, path: 'rows', message: 'debe haber al menos una fila' });
    return;
  }
  const width = rows[0].length;
  rows.forEach((row, i) => {
    if (row.length !== width) {
      errors.push({
        file: MAP_FILE,
        path: `rows[${i}]`,
        message: `todas las filas deben tener el mismo largo (${width}); esta tiene ${row.length}`,
      });
    }
  });
}

/**
 * Cada carácter del mapa existe en terrain.json.
 * @param {MapConfig} map
 * @param {Record<string, TerrainType>} terrains
 * @param {RuleError[]} errors
 */
function checkMapChars(map, terrains, errors) {
  (map.rows ?? []).forEach((row, r) => {
    for (let c = 0; c < row.length; c += 1) {
      if (!(row[c] in terrains)) {
        errors.push({
          file: MAP_FILE,
          path: `rows[${r}][${c}]`,
          message: `el carácter "${row[c]}" no existe en ${TERRAIN_FILE}`,
        });
      }
    }
  });
}

/**
 * Si la grilla se puede construir (filas rectangulares y cellSizeM positivo).
 * @param {MapConfig} map
 * @returns {boolean}
 */
function gridBuildable(map) {
  const rows = map.rows ?? [];
  return map.cellSizeM > 0 && rows.length > 0
    && rows.every((row) => row.length === rows[0].length);
}

/**
 * Objetos dentro del mapa y sobre celda caminable, y alcanzables desde el
 * spawn por celdas caminables (adyacencia de 4 vecinos).
 * @param {MapConfig} map
 * @param {Record<string, TerrainType>} terrains
 * @param {import('./curves.js').WorldConfig} world
 * @param {RuleError[]} errors
 */
function checkMapWorld(map, terrains, world, errors) {
  if (!gridBuildable(map)) return;
  const grid = createTerrainGrid(map, terrains);
  /** @type {Array<[number[] | undefined, string]>} */
  const items = [[world.spawn ? world.spawn.posM : undefined, 'spawn.posM']];
  (world.waterPoints ?? []).forEach((p, i) => { items.push([p ? p.posM : undefined, `waterPoints[${i}].posM`]); });
  (world.foodNodes ?? []).forEach((n, i) => { items.push([n ? n.posM : undefined, `foodNodes[${i}].posM`]); });
  for (const [posM, path] of items) checkOnWalkable(grid, posM, path, errors);
  checkReachable(grid, items, errors);
}

/**
 * @param {ReturnType<typeof createTerrainGrid>} grid
 * @param {number[] | undefined} posM
 * @param {string} path
 * @param {RuleError[]} errors
 */
function checkOnWalkable(grid, posM, path, errors) {
  if (!posM || posM.length !== 2) return;
  const [x, y] = posM;
  const inside = x >= grid.originM[0] && x < grid.originM[0] + grid.cols * grid.cellSizeM
    && y >= grid.originM[1] && y < grid.originM[1] + grid.rows * grid.cellSizeM;
  if (!inside) {
    errors.push({ file: 'world.json', path, message: 'está fuera del mapa' });
  } else if (!isWalkableAt(grid, x, y)) {
    errors.push({ file: 'world.json', path, message: 'está sobre una celda no caminable' });
  }
}

/**
 * @param {ReturnType<typeof createTerrainGrid>} grid
 * @param {Array<[number[] | undefined, string]>} items
 * @param {RuleError[]} errors
 */
function checkReachable(grid, items, errors) {
  const spawn = items[0][0];
  if (!spawn || spawn.length !== 2 || !isWalkableAt(grid, spawn[0], spawn[1])) return;
  const seen = reachableCells(grid, cellColAt(grid, spawn[0]), cellRowAt(grid, spawn[1]));
  for (const [posM, path] of items.slice(1)) {
    if (!posM || posM.length !== 2 || !isWalkableAt(grid, posM[0], posM[1])) continue;
    const c = cellColAt(grid, posM[0]);
    const r = cellRowAt(grid, posM[1]);
    if (seen[r * grid.cols + c] !== 1) {
      errors.push({
        file: 'world.json',
        path,
        message: 'no es alcanzable desde spawn.posM por celdas caminables',
      });
    }
  }
}

/**
 * El desplazamiento máximo por tick (speedRun.max × el mayor multiplicador ÷
 * tickHz) debe ser menor que cellSizeM / 2.
 * @param {Record<string, import('./curves.js').SpeciesConfig>} species
 * @param {Record<string, TerrainType>} terrains
 * @param {MapConfig} map
 * @param {import('../../core/src/types.js').SimConfig} sim
 * @param {RuleError[]} errors
 */
function checkTickDisplacement(species, terrains, map, sim, errors) {
  if (!(sim.tickHz > 0) || !(map.cellSizeM > 0)) return;
  let maxMult = 1;
  for (const type of Object.values(terrains)) {
    if (type && type.speedMultiplier > maxMult) maxMult = type.speedMultiplier;
  }
  const limit = map.cellSizeM / 2;
  for (const [name, sp] of Object.entries(species)) {
    const max = sp && sp.stats && sp.stats.speedRun ? sp.stats.speedRun.max : undefined;
    if (typeof max !== 'number') continue;
    const step = max * maxMult / sim.tickHz;
    if (!(step < limit)) {
      errors.push({
        file: SPECIES_FILE,
        path: `${name}.stats.speedRun.max`,
        message: `el desplazamiento máximo por tick (${step}) debe ser menor que cellSizeM/2 (${limit})`,
      });
    }
  }
}
