// @ts-check
/**
 * Teclado → intención: movimiento (WASD y flechas) normalizado a longitud ≤ 1
 * para que las diagonales no sean más rápidas, y run (Shift) para correr.
 * +x = derecha, +y = abajo. C y Espacio son EVENTOS (sentado, mordida): se
 * marcan al presionar y `readIntent` los devuelve una sola vez por pulsación;
 * la simulación los consume (latches en sim/src/sit.js y sim/src/bite.js).
 * Espacio además llama preventDefault (no scrollea la página).
 */

/**
 * @typedef {Object} InputState
 * @property {number} x Intención horizontal en [-1, 1].
 * @property {number} y Intención vertical en [-1, 1] (positivo = abajo).
 * @property {boolean} run Shift sostenido: intención de correr.
 * @property {boolean} interact E sostenido: intención de beber/comer.
 * @property {boolean} sitToggle C pulsado desde la última lectura (evento).
 * @property {boolean} bite Espacio pulsado desde la última lectura (evento).
 */

/** @type {Record<string, string>} */
const KEY_MAP = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};

/**
 * @param {Set<string>} held Direcciones sostenidas.
 * @param {{ run: boolean, interact: boolean, sit: boolean, bite: boolean }} flags
 * @returns {InputState}
 */
function readIntentOf(held, flags) {
  let x = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
  let y = (held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0);
  const len = Math.hypot(x, y);
  if (len > 1) {
    x /= len;
    y /= len;
  }
  const sitToggle = flags.sit;
  flags.sit = false;
  const bite = flags.bite;
  flags.bite = false;
  return { x, y, run: flags.run, interact: flags.interact, sitToggle, bite };
}

/**
 * Ata las teclas al estado de entrada y devuelve cómo soltarlas.
 * @param {EventTarget} target
 * @param {Set<string>} held
 * @param {{ run: boolean, interact: boolean, sit: boolean, bite: boolean }} flags
 * @returns {{ dispose: () => void }}
 */
function bindKeys(target, held, flags) {
  /**
   * @param {Event} e
   */
  function onKeyDown(e) {
    const key = /** @type {KeyboardEvent} */ (e);
    const dir = KEY_MAP[key.code];
    if (dir) {
      held.add(dir);
      e.preventDefault();
    }
    if (key.key === 'Shift') flags.run = true;
    if (key.code === 'KeyE') flags.interact = true;
    if (key.code === 'KeyC' && !key.repeat) flags.sit = true;
    if (key.code === 'Space') {
      e.preventDefault();
      if (!key.repeat) flags.bite = true;
    }
  }

  /**
   * @param {Event} e
   */
  function onKeyUp(e) {
    const key = /** @type {KeyboardEvent} */ (e);
    const dir = KEY_MAP[key.code];
    if (dir) held.delete(dir);
    if (key.key === 'Shift') flags.run = false;
    if (key.code === 'KeyE') flags.interact = false;
  }

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  return {
    dispose: () => {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
    },
  };
}

/**
 * @param {EventTarget} [target] Fuente de eventos de teclado (por defecto, la ventana global).
 * @returns {{ readIntent: () => InputState, dispose: () => void }}
 */
export function createInput(target = globalThis) {
  /** @type {Set<string>} */
  const held = new Set();
  const flags = { run: false, interact: false, sit: false, bite: false };
  const bound = bindKeys(target, held, flags);
  return {
    readIntent: () => readIntentOf(held, flags),
    dispose: bound.dispose,
  };
}
