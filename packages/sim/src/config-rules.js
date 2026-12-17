// @ts-check
/**
 * Validaciones semánticas de la config de juego (lo que el validador de
 * esquemas no puede expresar): min <= max en cada par, etapas desde 0 y
 * estrictamente ascendentes, curvas nombradas existentes, tablas de curvas
 * bien formadas (x en [0, 1], estrictamente ascendente, primer x = 0 y último
 * x = 1), que la especie del jugador exista y las reglas de terreno/mapa
 * (map-rules.js). Cada error indica archivo, ruta y motivo. Los chequeos se
 * aplican sobre los archivos presentes: la config puede llegar por partes
 * (la carga inicial hace un chequeo final completo).
 */

import { checkMapRules } from './map-rules.js';
import { checkDayNightRules } from './daynight-rules.js';
import { checkSitRules } from './sit-rules.js';
import { checkNetRules } from './net-rules.js';
import { checkCombatRules } from './combat-rules.js';

/** @typedef {import('./curves.js').SpeciesConfig} SpeciesConfig */
/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./curves.js').StatField} StatField */

/**
 * @typedef {Object} RuleError
 * @property {string} file
 * @property {string} path
 * @property {string} message
 */

const SPECIES_FILE = 'species.json';
const CURVES_FILE = 'curves.json';
const ENTITY_FILE = 'entity.json';
const FOODS_FILE = 'foods.json';
const WORLD_FILE = 'world.json';

const STAT_KEYS = ['health', 'stamina', 'speedWalk', 'speedRun', 'mass', 'sizeM', 'biteDamage'];
const METABOLISM_KEYS = ['hungerCapacity', 'thirstCapacity', 'hungerDrainPerSec', 'thirstDrainPerSec'];
const DIET_ENUM = ['carnivore', 'herbivore'];
const POSITIVE_FOOD_KEYS = ['amount', 'hungerPerAmount', 'eatPerSec', 'respawnSec'];

/**
 * @param {GameConfigs} configs
 * @returns {{ ok: boolean, errors: RuleError[] }}
 */
export function checkGameConfig(configs) {
  /** @type {RuleError[]} */
  const errors = [];
  if (configs.curves && configs.curves.curves) checkCurves(configs.curves.curves, errors);
  for (const [name, sp] of Object.entries(configs.species ?? {})) {
    if (!sp || typeof sp !== 'object') continue;
    checkRanges(name, sp, errors);
    checkStages(name, sp, errors);
    checkCurveNames(name, sp, configs.curves, errors);
  }
  if (configs.entity && configs.species && !(configs.entity.species in configs.species)) {
    errors.push({
      file: ENTITY_FILE,
      path: 'species',
      message: `la especie "${configs.entity.species}" no existe en ${SPECIES_FILE}`,
    });
  }
  if (configs.entity && configs.species && configs.entity.species in configs.species) {
    const diet = configs.species[configs.entity.species].diet;
    if (!DIET_ENUM.includes(diet)) {
      errors.push({
        file: SPECIES_FILE,
        path: `${configs.entity.species}.diet`,
        message: `la dieta de la especie del jugador debe ser una de: ${DIET_ENUM.join(', ')} (tiene "${diet}")`,
      });
    }
  }
  if (configs.foods) checkFoods(configs.foods, errors);
  if (configs.world) checkWorld(configs.world, configs.foods, errors);
  checkMapRules(configs, errors);
  checkDayNightRules(configs, errors);
  checkSitRules(configs, errors);
  checkNetRules(configs, errors);
  checkCombatRules(configs, errors);
  return { ok: errors.length === 0, errors };
}

/**
 * Tipos de comida: cada diet del enum y amount, hungerPerAmount, eatPerSec y
 * respawnSec positivos.
 * @param {Record<string, import('./curves.js').FoodTypeConfig>} foods
 * @param {RuleError[]} errors
 */
function checkFoods(foods, errors) {
  for (const [name, food] of Object.entries(foods)) {
    if (!food || typeof food !== 'object') continue;
    (food.diets ?? []).forEach((diet, i) => {
      if (!DIET_ENUM.includes(diet)) {
        errors.push({
          file: FOODS_FILE,
          path: `foods.${name}.diets[${i}]`,
          message: `dieta inválida "${diet}" (opciones: ${DIET_ENUM.join(', ')})`,
        });
      }
    });
    for (const key of POSITIVE_FOOD_KEYS) {
      const value = food[key];
      if (typeof value === 'number' && !(value > 0)) {
        errors.push({
          file: FOODS_FILE,
          path: `foods.${name}.${key}`,
          message: `debe ser positivo (tiene ${value})`,
        });
      }
    }
  }
}

/**
 * Mundo: ids únicos dentro de waterPoints y de foodNodes, y cada
 * foodNodes[].food existe en foods.json (si foods está cargado).
 * @param {import('./curves.js').WorldConfig} world
 * @param {Record<string, import('./curves.js').FoodTypeConfig> | undefined} foods
 * @param {RuleError[]} errors
 */
function checkWorld(world, foods, errors) {
  checkUniqueIds(world.waterPoints, 'waterPoints', errors);
  checkUniqueIds(world.foodNodes, 'foodNodes', errors);
  if (!foods) return;
  (world.foodNodes ?? []).forEach((node, i) => {
    if (node && !(node.food in foods)) {
      errors.push({
        file: WORLD_FILE,
        path: `foodNodes[${i}].food`,
        message: `el tipo "${node.food}" no existe en ${FOODS_FILE}`,
      });
    }
  });
}

/**
 * @param {Array<{ id?: string }> | undefined} list
 * @param {string} base
 * @param {RuleError[]} errors
 */
function checkUniqueIds(list, base, errors) {
  /** @type {Set<string>} */
  const seen = new Set();
  (list ?? []).forEach((item, i) => {
    if (!item || item.id === undefined) return;
    if (seen.has(item.id)) {
      errors.push({
        file: WORLD_FILE,
        path: `${base}[${i}].id`,
        message: `id repetido "${item.id}"`,
      });
    }
    seen.add(item.id);
  });
}

/**
 * @param {Record<string, number[][]>} curves
 * @param {RuleError[]} errors
 */
function checkCurves(curves, errors) {
  for (const [name, points] of Object.entries(curves)) {
    const base = `curves.${name}`;
    if (!Array.isArray(points) || points.length < 2) continue;
    if (points[0][0] !== 0) {
      errors.push({
        file: CURVES_FILE, path: `${base}[0][0]`,
        message: `el primer punto debe tener x 0 (tiene ${points[0][0]})`,
      });
    }
    const last = points.length - 1;
    if (points[last][0] !== 1) {
      errors.push({
        file: CURVES_FILE, path: `${base}[${last}][0]`,
        message: `el ultimo punto debe tener x 1 (tiene ${points[last][0]})`,
      });
    }
    for (let i = 0; i < points.length; i += 1) {
      const x = points[i][0];
      if (x < 0 || x > 1) {
        errors.push({
          file: CURVES_FILE, path: `${base}[${i}][0]`,
          message: `x debe estar entre 0 y 1 (tiene ${x})`,
        });
      }
      if (i > 0 && x <= points[i - 1][0]) {
        errors.push({
          file: CURVES_FILE, path: `${base}[${i}][0]`,
          message: 'x debe ser estrictamente ascendente',
        });
      }
    }
  }
}

/**
 * @param {string} name
 * @param {SpeciesConfig} sp
 * @param {RuleError[]} errors
 */
function checkRanges(name, sp, errors) {
  for (const key of STAT_KEYS) {
    const field = sp.stats && sp.stats[key];
    if (field) checkPair(name, `stats.${key}`, field, errors);
  }
  for (const key of METABOLISM_KEYS) {
    const field = sp.metabolism && sp.metabolism[key];
    if (field) checkPair(name, `metabolism.${key}`, field, errors);
  }
}

/**
 * @param {string} name
 * @param {string} path
 * @param {StatField} field
 * @param {RuleError[]} errors
 */
function checkPair(name, path, field, errors) {
  if (field.min > field.max) {
    errors.push({
      file: SPECIES_FILE, path: `${name}.${path}`,
      message: `min (${field.min}) debe ser <= max (${field.max})`,
    });
  }
}

/**
 * @param {string} name
 * @param {SpeciesConfig} sp
 * @param {RuleError[]} errors
 */
function checkStages(name, sp, errors) {
  const stages = sp.stages;
  if (!Array.isArray(stages) || stages.length === 0) return;
  if (stages[0].fromGrowth !== 0) {
    errors.push({
      file: SPECIES_FILE, path: `${name}.stages[0].fromGrowth`,
      message: 'la primera etapa debe tener fromGrowth 0',
    });
  }
  for (let i = 1; i < stages.length; i += 1) {
    if (stages[i].fromGrowth <= stages[i - 1].fromGrowth) {
      errors.push({
        file: SPECIES_FILE, path: `${name}.stages[${i}].fromGrowth`,
        message: 'fromGrowth debe ser estrictamente ascendente',
      });
    }
  }
}

/**
 * @param {string} name
 * @param {SpeciesConfig} sp
 * @param {{ curves: Record<string, number[][]> } | undefined} curvesConfig
 * @param {RuleError[]} errors
 */
function checkCurveNames(name, sp, curvesConfig, errors) {
  const available = curvesConfig ? curvesConfig.curves : null;
  if (!available) return;
  /** @type {Array<[string, string | undefined]>} */
  const named = [];
  for (const key of STAT_KEYS) {
    if (sp.stats && sp.stats[key]) named.push([`${name}.stats.${key}.curve`, sp.stats[key].curve]);
  }
  for (const [path, curve] of named) {
    if (!curve) continue;
    if (!(curve in available)) {
      errors.push({
        file: SPECIES_FILE, path,
        message: `la curva "${curve}" no existe en ${CURVES_FILE}`,
      });
    }
  }
}
