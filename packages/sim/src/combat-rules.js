// @ts-check
/**
 * Reglas semánticas del combate básico (M5b1) — lo que el validador de
 * esquemas no puede expresar: combat.json con rangeM y cooldownSec positivos,
 * staminaCost >= 0, arcDeg en (0, 360], massFactorMin > 0 y <= massFactorMax;
 * species.json con biteDamage min <= max (lo valida la lista de stats) y
 * ambos >= 0; render.json con hitFlashSec > 0 y las fracciones del facingMarker
 * positivas. Cada error indica archivo, ruta y motivo.
 */

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./config-rules.js').RuleError} RuleError */

const COMBAT_FILE = 'combat.json';
const SPECIES_FILE = 'species.json';
const RENDER_FILE = 'render.json';

/**
 * @param {GameConfigs} configs
 * @param {RuleError[]} errors
 */
export function checkCombatRules(configs, errors) {
  const combat = /** @type {any} */ (configs).combat;
  if (combat) {
    const bite = combat.bite;
    if (bite) {
      if (!(bite.rangeM > 0)) {
        errors.push({ file: COMBAT_FILE, path: 'bite.rangeM', message: 'debe ser mayor que 0' });
      }
      if (!(bite.arcDeg > 0 && bite.arcDeg <= 360)) {
        errors.push({ file: COMBAT_FILE, path: 'bite.arcDeg', message: 'debe estar en el rango (0, 360]' });
      }
      if (!(bite.cooldownSec > 0)) {
        errors.push({ file: COMBAT_FILE, path: 'bite.cooldownSec', message: 'debe ser mayor que 0' });
      }
      if (!(bite.staminaCost >= 0)) {
        errors.push({ file: COMBAT_FILE, path: 'bite.staminaCost', message: 'debe ser mayor o igual que 0' });
      }
    }
    if (typeof combat.massFactorMin === 'number' && !(combat.massFactorMin > 0)) {
      errors.push({ file: COMBAT_FILE, path: 'massFactorMin', message: 'debe ser mayor que 0' });
    }
    if (typeof combat.massFactorMin === 'number' && typeof combat.massFactorMax === 'number'
      && !(combat.massFactorMin <= combat.massFactorMax)) {
      errors.push({
        file: COMBAT_FILE, path: 'massFactorMax',
        message: `massFactorMax (${combat.massFactorMax}) debe ser >= massFactorMin (${combat.massFactorMin})`,
      });
    }
  }
  for (const [name, sp] of Object.entries(configs.species ?? {})) {
    const field = sp && /** @type {any} */ (sp).stats && /** @type {any} */ (sp).stats.biteDamage;
    if (!field) continue;
    if (!(field.min >= 0 && field.max >= 0)) {
      errors.push({
        file: SPECIES_FILE, path: `${name}.stats.biteDamage`,
        message: 'min y max deben ser mayores o iguales que 0',
      });
    }
  }
  const render = configs.render;
  if (render) {
    if (typeof render.hitFlashSec === 'number' && !(render.hitFlashSec > 0)) {
      errors.push({ file: RENDER_FILE, path: 'hitFlashSec', message: 'debe ser mayor que 0' });
    }
    const marker = /** @type {any} */ (render).facingMarker;
    if (marker) {
      if (typeof marker.radiusFraction === 'number' && !(marker.radiusFraction > 0)) {
        errors.push({ file: RENDER_FILE, path: 'facingMarker.radiusFraction', message: 'debe ser mayor que 0' });
      }
      if (typeof marker.offsetFraction === 'number' && !(marker.offsetFraction > 0)) {
        errors.push({ file: RENDER_FILE, path: 'facingMarker.offsetFraction', message: 'debe ser mayor que 0' });
      }
    }
  }
}
