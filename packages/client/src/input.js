// @ts-check
/**
 * Teclado → intención de movimiento (WASD y flechas), normalizada a longitud ≤ 1
 * para que las diagonales no sean más rápidas. +x = derecha, +y = abajo.
 */

/**
 * @typedef {Object} InputState
 * @property {number} x Intención horizontal en [-1, 1].
 * @property {number} y Intención vertical en [-1, 1] (positivo = abajo).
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
 * @returns {InputState}
 */
function readIntentOf(held) {
  let x = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
  let y = (held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0);
  const len = Math.hypot(x, y);
  if (len > 1) {
    x /= len;
    y /= len;
  }
  return { x, y };
}

/**
 * @param {EventTarget} [target] Fuente de eventos de teclado (por defecto, la ventana global).
 * @returns {{ readIntent: () => InputState, dispose: () => void }}
 */
export function createInput(target = globalThis) {
  /** @type {Set<string>} */
  const held = new Set();

  /**
   * @param {Event} e
   */
  function onKeyDown(e) {
    const dir = KEY_MAP[/** @type {KeyboardEvent} */ (e).code];
    if (dir) {
      held.add(dir);
      e.preventDefault();
    }
  }

  /**
   * @param {Event} e
   */
  function onKeyUp(e) {
    const dir = KEY_MAP[/** @type {KeyboardEvent} */ (e).code];
    if (dir) held.delete(dir);
  }

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);

  return {
    readIntent: () => readIntentOf(held),
    dispose: () => {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
    },
  };
}
