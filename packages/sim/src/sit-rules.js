// @ts-check
/**
 * Reglas semánticas del estado sentado y su escala de dibujo:
 * sitting.healFractionPerSec y sitting.staminaRegenPerSec mayores o iguales
 * que 0, los multiplicadores de la actividad sit mayores que 0 y
 * render.json -> sittingScale en el rango (0, 1]. Cada error indica archivo,
 * ruta y motivo.
 */

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./config-rules.js').RuleError} RuleError */

const METABOLISM_FILE = 'metabolism.json';
const RENDER_FILE = 'render.json';

/**
 * @param {GameConfigs} configs
 * @param {RuleError[]} errors
 */
export function checkSitRules(configs, errors) {
  const meta = configs.metabolism;
  if (meta) {
    const sitting = meta.sitting;
    if (sitting) {
      if (!(sitting.healFractionPerSec >= 0)) {
        errors.push({ file: METABOLISM_FILE, path: 'sitting.healFractionPerSec', message: 'debe ser mayor o igual que 0' });
      }
      if (!(sitting.staminaRegenPerSec >= 0)) {
        errors.push({ file: METABOLISM_FILE, path: 'sitting.staminaRegenPerSec', message: 'debe ser mayor o igual que 0' });
      }
    }
    checkSitMultiplier(meta, 'hunger', errors);
    checkSitMultiplier(meta, 'thirst', errors);
  }
  const scale = configs.render ? configs.render.sittingScale : undefined;
  if (typeof scale === 'number' && !(scale > 0 && scale <= 1)) {
    errors.push({ file: RENDER_FILE, path: 'sittingScale', message: 'debe estar en el rango (0, 1]' });
  }
}

/**
 * @param {import('./curves.js').MetabolismConfig} meta
 * @param {'hunger' | 'thirst'} which
 * @param {RuleError[]} errors
 */
function checkSitMultiplier(meta, which, errors) {
  const group = meta.multipliers ? meta.multipliers[which] : undefined;
  const sit = group ? group.sit : undefined;
  if (typeof sit === 'number' && !(sit > 0)) {
    errors.push({ file: METABOLISM_FILE, path: `multipliers.${which}.sit`, message: 'debe ser mayor que 0' });
  }
}
