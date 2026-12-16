// @ts-check
/**
 * Reglas semánticas de net.json (lo que el validador de esquemas no cubre):
 * los positivos, maxPlayers entero entre 1 y 64 (el tope del mundo de core) y
 * snapshotHz > 0 y <= tickHz de sim.json. Los campos ausentes se saltean (la
 * config puede llegar por partes; el cargador materializa los defaults del
 * esquema). Cada error lleva archivo y ruta.
 */

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./config-rules.js').RuleError} RuleError */

const NET_FILE = 'net.json';

/**
 * @param {GameConfigs} configs
 * @param {RuleError[]} errors
 */
export function checkNetRules(configs, errors) {
  const net = configs.net;
  if (!net) return;
  const positiveKeys = [
    'maxInputsPerSec', 'maxMessageBytes', 'maxBufferedBytes', 'joinTimeoutSec',
    'rateViolationLimit', 'maxInputQueue', 'maxPendingInputs', 'reconcileSmoothSec',
    'reconcileSnapDistanceM', 'pingIntervalSec', 'pingExpireSec',
  ];
  for (const key of positiveKeys) {
    if (typeof net[key] === 'number' && !(net[key] > 0)) {
      errors.push({ file: NET_FILE, path: key, message: 'debe ser positivo' });
    }
  }
  checkSnapshotHz(net, configs.sim, errors);
  checkMaxPlayers(net, errors);
  checkPendingInputs(net, errors);
}

/**
 * @param {any} net
 * @param {RuleError[]} errors
 */
function checkPendingInputs(net, errors) {
  if (typeof net.maxPendingInputs !== 'number' || typeof net.maxInputQueue !== 'number') return;
  if (net.maxPendingInputs < net.maxInputQueue) {
    errors.push({
      file: NET_FILE,
      path: 'maxPendingInputs',
      message: `debe ser >= maxInputQueue (${net.maxInputQueue})`,
    });
  }
}

/**
 * @param {any} net
 * @param {any} sim
 * @param {RuleError[]} errors
 */
function checkSnapshotHz(net, sim, errors) {
  if (typeof net.snapshotHz !== 'number') return;
  if (!(net.snapshotHz > 0)) {
    errors.push({ file: NET_FILE, path: 'snapshotHz', message: 'debe ser positivo' });
    return;
  }
  if (sim && typeof sim.tickHz === 'number' && net.snapshotHz > sim.tickHz) {
    errors.push({
      file: NET_FILE,
      path: 'snapshotHz',
      message: `debe ser <= tickHz de sim.json (${sim.tickHz})`,
    });
  }
}

/**
 * @param {any} net
 * @param {RuleError[]} errors
 */
function checkMaxPlayers(net, errors) {
  if (typeof net.maxPlayers !== 'number') return;
  if (!Number.isInteger(net.maxPlayers) || net.maxPlayers < 1 || net.maxPlayers > 64) {
    errors.push({
      file: NET_FILE,
      path: 'maxPlayers',
      message: 'debe ser un entero entre 1 y 64 (el tope del mundo de core)',
    });
  }
}
