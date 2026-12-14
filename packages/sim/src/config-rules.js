// @ts-check
/**
 * Validaciones semánticas de la config de juego (lo que el validador de
 * esquemas no puede expresar): min <= max en cada par, etapas desde 0 y
 * estrictamente ascendentes, curvas nombradas existentes, tablas de curvas
 * bien formadas (x en [0, 1], estrictamente ascendente, primer x = 0 y último
 * x = 1) y que la especie del jugador exista. Cada error indica archivo, ruta
 * y motivo. Los chequeos se aplican sobre los archivos presentes: la config
 * puede llegar por partes (la carga inicial hace un chequeo final completo).
 */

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

const STAT_KEYS = ['health', 'stamina', 'speedWalk', 'speedRun', 'mass', 'sizeM'];
const METABOLISM_KEYS = ['hungerCapacity', 'thirstCapacity', 'hungerDrainPerSec', 'thirstDrainPerSec'];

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
  return { ok: errors.length === 0, errors };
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
  if (sp.growth) named.push([`${name}.growth.curve`, sp.growth.curve]);
  for (const key of STAT_KEYS) {
    if (sp.stats && sp.stats[key]) named.push([`${name}.stats.${key}.curve`, sp.stats[key].curve]);
  }
  for (const [path, curve] of named) {
    const wanted = curve ?? 'linear';
    if (!(wanted in available)) {
      errors.push({
        file: SPECIES_FILE, path,
        message: `la curva "${wanted}" no existe en ${CURVES_FILE}`,
      });
    }
  }
}
