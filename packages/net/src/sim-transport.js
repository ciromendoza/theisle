// @ts-check
/**
 * Decorador de simulación de red sobre un `Transport`, en AMBOS sentidos.
 * Determinista: las decisiones salen de RNG sembrados (el de core; uno por
 * dirección) y el tiempo entra por `now` y `schedule` inyectados.
 *
 * Modo `ordered` (DEFAULT): entrega en orden de envío, sin pérdidas ni
 * reordenamientos — como ws sobre TCP, que no pierde ni reordena. La
 * "pérdida" (`lossProb`) se modela como una pausa de `stallSec` que retrasa
 * ese mensaje y todos los siguientes (head-of-line blocking de TCP).
 *
 * Modo `unreliable`: descarta (`lossProb`) y puede reordenar (el jitter
 * natural; más `reorderRatio`, que adelanta el delay). Es un estrés
 * conservador para probar la reconciliación.
 */

/** @typedef {import('./transport.js').Transport} Transport */

import { createRng } from '../../core/src/rng.js';

/**
 * @typedef {Object} SimTransportOptions
 * @property {Transport} transport Transporte real envuelto.
 * @property {'ordered' | 'unreliable'} [mode] DEFAULT 'ordered'.
 * @property {number} [lagSec] Latencia fija en segundos.
 * @property {number} [jitterSec] Jitter uniforme en [0, jitterSec].
 * @property {number} [lossProb] Probabilidad de pausa (ordered) o descarte (unreliable).
 * @property {number} [stallSec] Pausa de head-of-line (ordered); default 0.2 s.
 * @property {number} [reorderRatio] Prob. de adelantar el delay (unreliable).
 * @property {number} [seed] Semilla del RNG (la dirección inversa usa seed + 1).
 * @property {() => number} now Segundos de un reloj monotónico inyectado.
 * @property {(fn: () => void, delaySec: number) => void} schedule Entrega retardada.
 */

/**
 * Un canal de un sentido: cola de envíos con retraso programado.
 * @param {SimTransportOptions} options
 * @param {(text: string) => void} deliver
 * @param {number} seed
 * @param {{ value: boolean }} closed Banderas compartidas de cierre.
 * @returns {(text: string) => void}
 */
function createPipe(options, deliver, seed, closed) {
  const mode = options.mode ?? 'ordered';
  const lag = options.lagSec ?? 0;
  const jitter = options.jitterSec ?? 0;
  const loss = options.lossProb ?? 0;
  const stall = options.stallSec ?? 0.2;
  const reorder = options.reorderRatio ?? 0;
  const now = options.now;
  const schedule = options.schedule;
  // RNG de core (xorshift sembrado), con semilla propia por dirección.
  const rng = createRng(seed);
  let lastRelease = 0;
  return (text) => {
    const at = now();
    if (mode === 'ordered') {
      let release = Math.max(at + lag + jitter * rng.next(), lastRelease);
      if (loss > 0 && rng.next() < loss) release += stall;
      lastRelease = release;
      schedule(() => {
        if (!closed.value) deliver(text);
      }, Math.max(0, release - at));
      return;
    }
    if (loss > 0 && rng.next() < loss) return;
    let delay = lag + jitter * rng.next();
    if (reorder > 0 && rng.next() < reorder) delay = lag * rng.next() * 0.5;
    schedule(() => {
      if (!closed.value) deliver(text);
    }, delay);
  };
}

/**
 * Decora un `Transport` con la simulación de red. `close` cierra el
 * transporte real y descarta las entregas pendientes.
 * @param {SimTransportOptions} options
 * @returns {Transport}
 */
export function wrapSimTransport(options) {
  const seed = options.seed ?? 1;
  /** @type {(text: string) => void} */
  let receive = () => {};
  const closed = { value: false };
  const sendOut = createPipe(options, (text) => options.transport.send(text), seed, closed);
  const receiveIn = createPipe(options, (text) => receive(text), seed + 1, closed);
  options.transport.onMessage(receiveIn);
  /** @type {() => void} */
  let notifyClose = () => {};
  if (options.transport.onClose) {
    options.transport.onClose(() => {
      closed.value = true;
      notifyClose();
    });
  }
  return {
    send(text) {
      sendOut(text);
    },
    onMessage(handler) {
      receive = handler;
    },
    onClose(handler) {
      notifyClose = handler;
    },
    close() {
      closed.value = true;
      options.transport.close();
    },
  };
}
