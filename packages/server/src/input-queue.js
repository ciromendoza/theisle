// @ts-check
/**
 * Cola de entradas por jugador, pura (sin sockets ni relojes). Política:
 * - `push` IGNORA las seq repetidas y las menores o iguales que la última
 *   consumida; las acepta ordenadas por seq (orden de consumo garantizado).
 * - Cola acotada (`capacity`, net.maxInputQueue): al llenarse se descartan
 *   las MÁS VIEJAS.
 * - `consume` entrega UNA entrada por paso de simulación; si la cola está
 *   vacía repite la última intención consumida SIN eventos (sitToggle y bite
 *   no se repiten); sin nada consumido aún, devuelve null.
 */

/**
 * @typedef {Object} QueuedInput
 * @property {number} seq
 * @property {{ x?: number, y?: number, run?: boolean, interact?: boolean, sitToggle?: boolean, bite?: boolean }} intent
 */

/**
 * @typedef {Object} InputQueue
 * @property {(seq: number, intent: QueuedInput['intent']) => boolean} push
 *   Acepta una entrada; false si se ignora (repetida o vieja).
 * @property {() => ({ seq: number, intent: QueuedInput['intent'], repeat: boolean } | null)} consume
 *   Una entrada por paso; cola vacía = repetición sin eventos.
 * @property {() => number} depth Entradas sin consumir.
 * @property {() => number} lastConsumedSeq Última seq consumida (0 = ninguna).
 */

/**
 * @param {{ capacity: number }} options
 * @returns {InputQueue}
 */
export function createInputQueue({ capacity }) {
  /** @type {QueuedInput[]} ordenadas por seq ascendente. */
  let queue = [];
  let lastConsumedSeq = 0;
  /** @type {QueuedInput['intent'] | null} */
  let lastIntent = null;

  /**
   * @param {number} seq
   * @param {QueuedInput['intent']} intent
   * @returns {boolean}
   */
  function push(seq, intent) {
    if (!Number.isInteger(seq) || seq <= lastConsumedSeq) return false;
    if (queue.some((entry) => entry.seq === seq)) return false;
    const at = queue.findIndex((entry) => entry.seq > seq);
    if (at === -1) queue.push({ seq, intent });
    else queue.splice(at, 0, { seq, intent });
    while (queue.length > capacity) queue.shift(); // se descartan las más viejas
    return true;
  }

  /**
   * @returns {{ seq: number, intent: QueuedInput['intent'], repeat: boolean } | null}
   */
  function consume() {
    const next = queue.shift();
    if (next) {
      lastConsumedSeq = next.seq;
      lastIntent = next.intent;
      return { seq: next.seq, intent: next.intent, repeat: false };
    }
    if (lastIntent === null) return null;
    return {
      seq: lastConsumedSeq,
      intent: {
        x: lastIntent.x, y: lastIntent.y,
        run: lastIntent.run, interact: lastIntent.interact,
        sitToggle: false,
        bite: false,
      },
      repeat: true,
    };
  }

  return {
    push,
    consume,
    depth: () => queue.length,
    lastConsumedSeq: () => lastConsumedSeq,
  };
}
