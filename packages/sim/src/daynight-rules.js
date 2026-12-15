// @ts-check
/**
 * Reglas semánticas de daynight.json: dayLengthSec mayor que 0, al menos 2
 * keyframes, t estrictamente ascendente con el primero en 0 y el último menor
 * que 1, alpha entre 0 y 1 y name no vacío. El color debe ser #rrggbb: el
 * validador propio no aplica pattern (los esquemas lo documentan para el
 * editor), así que la regla lo hace cumplir. Cada error indica archivo,
 * ruta y motivo; se ejecutan al cargar y recargar (un error impide arrancar
 * o conserva la última config válida).
 */

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./curves.js').DayNightConfig} DayNightConfig */
/** @typedef {import('./config-rules.js').RuleError} RuleError */

const DAYNIGHT_FILE = 'daynight.json';

/**
 * @param {GameConfigs} configs
 * @param {RuleError[]} errors
 */
export function checkDayNightRules(configs, errors) {
  if (configs.daynight) checkDayNight(configs.daynight, errors);
}

/**
 * @param {DayNightConfig} cfg
 * @param {RuleError[]} errors
 */
function checkDayNight(cfg, errors) {
  if (!(cfg.dayLengthSec > 0)) {
    errors.push({ file: DAYNIGHT_FILE, path: 'dayLengthSec', message: 'debe ser mayor que 0' });
  }
  const keys = cfg.keyframes;
  if (!Array.isArray(keys) || keys.length < 2) {
    errors.push({ file: DAYNIGHT_FILE, path: 'keyframes', message: 'debe haber al menos 2 keyframes' });
    return;
  }
  checkKeyframeShape(keys, errors);
  checkKeyframeOrder(keys, errors);
}

/**
 * @param {import('./curves.js').DayNightKeyframe[]} keys
 * @param {RuleError[]} errors
 */
function checkKeyframeShape(keys, errors) {
  keys.forEach((k, i) => {
    if (typeof k.name !== 'string' || k.name.trim() === '') {
      errors.push({ file: DAYNIGHT_FILE, path: `keyframes[${i}].name`, message: 'no puede estar vacío' });
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(k.color)) {
      errors.push({ file: DAYNIGHT_FILE, path: `keyframes[${i}].color`, message: 'debe ser #rrggbb' });
    }
    if (!(k.alpha >= 0 && k.alpha <= 1)) {
      errors.push({ file: DAYNIGHT_FILE, path: `keyframes[${i}].alpha`, message: 'debe estar entre 0 y 1' });
    }
  });
}

/**
 * @param {import('./curves.js').DayNightKeyframe[]} keys
 * @param {RuleError[]} errors
 */
function checkKeyframeOrder(keys, errors) {
  if (keys[0].t !== 0) {
    errors.push({ file: DAYNIGHT_FILE, path: 'keyframes[0].t', message: 'el primer t debe ser 0' });
  }
  const last = keys[keys.length - 1];
  if (!(last.t < 1)) {
    errors.push({ file: DAYNIGHT_FILE, path: `keyframes[${keys.length - 1}].t`, message: 'el ultimo t debe ser menor que 1' });
  }
  for (let i = 1; i < keys.length; i += 1) {
    if (!(keys[i].t > keys[i - 1].t)) {
      errors.push({ file: DAYNIGHT_FILE, path: `keyframes[${i}].t`, message: 'los t deben ser estrictamente ascendentes' });
    }
  }
}
