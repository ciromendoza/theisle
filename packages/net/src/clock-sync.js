// @ts-check
/**
 * Estimador de offset entre el reloj del cliente y el del servidor (puro, sin
 * relojes: todos los tiempos entran como números por parámetro). El tiempo del
 * servidor es tick / tickHz (tickHz viene en welcome). El offset es el MÍNIMO
 * de (llegada del cliente - tiempo del servidor) dentro de una ventana de
 * clockSyncWindowSec: el mínimo corresponde a los paquetes menos demorados y
 * es robusto ante jitter. Los snapshots con tick menor o igual que el último
 * ya procesado (duplicados o reordenados) se ignoran sin efecto. El reinicio
 * es EXPLÍCITO con reset() (nuevo welcome): el estimador NO interpreta saltos
 * ni bloqueos del servidor como reinicio. El tiempo de render del servidor es
 * relojDelCliente - offset - interpolationDelaySec (lo calcula quien usa este
 * estimador).
 */

/**
 * @typedef {Object} ClockSync
 * @property {(tick: number, clientTimeSec: number, serverTimeSec: number) => void} observe
 *   Registra una llegada. Ignora (sin efecto) ticks <= al último procesado.
 * @property {() => number} offsetSec Offset estimado (mínimo de la ventana;
 *   conserva el último valor si la ventana se vacía por un bloqueo largo).
 * @property {() => number} count Observaciones vivas en la ventana.
 * @property {() => void} reset Reinicio explícito (nuevo welcome).
 */

/**
 * @param {{ windowSec: number }} options
 * @returns {ClockSync}
 */
export function createClockSync({ windowSec }) {
  if (!(windowSec > 0)) {
    throw new TypeError('createClockSync: windowSec debe ser positivo');
  }
  /** @type {Array<{ tick: number, client: number, server: number }>} */
  let obs = [];
  let lastTick = -Infinity;
  let lastOffset = 0;

  /** @param {Array<{ tick: number, client: number, server: number }>} list */
  const minOf = (list) => {
    let min = Infinity;
    for (const o of list) {
      const d = o.client - o.server;
      if (d < min) min = d;
    }
    return min;
  };

  return {
    observe(tick, clientTimeSec, serverTimeSec) {
      if (!(tick > lastTick)) return; // duplicado o reordenado: sin efecto
      lastTick = tick;
      obs.push({ tick, client: clientTimeSec, server: serverTimeSec });
      const newest = obs[obs.length - 1].client;
      obs = obs.filter((o) => o.client >= newest - windowSec);
      lastOffset = minOf(obs);
    },
    offsetSec() {
      return obs.length > 0 ? minOf(obs) : lastOffset;
    },
    count() {
      return obs.length;
    },
    reset() {
      obs = [];
      lastTick = -Infinity;
      lastOffset = 0;
    },
  };
}
