// @ts-check
/**
 * Cliente de red del navegador sobre un `Transport` (net/transport.js: el
 * WebSocket nativo, opcionalmente decorado por el simulador de red). Al
 * crearlo envía el `join`; valida cada mensaje con el protocolo de
 * packages/net, manda un ping cada `pingIntervalSec` (net.json; el RTT sale
 * del pong y se muestra en el overlay), acumula los bytes recibidos por esa
 * misma ventana (KB/s en el overlay) y anota los bytes del último snapshot.
 * Los pings sin respuesta más viejos que `pingExpireSec` se olvidan. La
 * pérdida de conexión AVISA (onNotice) y nunca lanza errores. Los ping
 * cuentan para el límite de mensajes del servidor. Los welcome y snapshot se
 * ENCOLAN al entregarlos el Transport, sellados con el reloj inyectado `now`
 * (la hora de llegada NO cambia aunque se consuman después), y se despachan
 * por orden con `drainMessages()` (la vista lo llama cada frame).
 */

import { parseMessage, utf8Bytes, PROTOCOL_VERSION } from '../../net/src/protocol.js';

/**
 * @typedef {import('../../net/src/transport.js').Transport} Transport
 */

/**
 * @typedef {Object} NetClient
 * @property {(intent: Record<string, any>, seq: number) => void} sendInput
 * @property {() => { connection: string | null, rttMs: number | null, kbps: number | null, snapshotBytes: number | null }} getStats
 * @property {(cb: (m: Record<string, any>, arrivalTimeSec?: number) => void) => void} onWelcome
 * @property {(cb: (m: Record<string, any>, arrivalTimeSec?: number) => void) => void} onSnapshot
 * @property {(cb: (text: string) => void) => void} onNotice
 * @property {() => number} drainMessages Despacha los eventos encolados (por orden de llegada) y devuelve cuántos.
 * @property {() => void} close
 */

/**
 * @param {{ transport: Transport, pingIntervalSec: number, pingExpireSec: number, now?: () => number }} options
 *   Intervalo y expiración de ping salen de net.json (sin constantes acá);
 *   `now` (segundos) es el reloj inyectado que sella cada llegada.
 * @returns {NetClient}
 */
export function createNetClient({ transport, pingIntervalSec, pingExpireSec, now = () => performance.now() / 1000 }) {
  /** @type {Array<(m: Record<string, any>, arrivalTimeSec?: number) => void>} */
  const welcomeHandlers = [];
  /** @type {Array<(m: Record<string, any>, arrivalTimeSec?: number) => void>} */
  const snapshotHandlers = [];
  /** @type {Array<(text: string) => void>} */
  const noticeHandlers = [];
  /** Cola de eventos sellados en la ENTREGA del Transport (welcome y snapshot). */
  const events = /** @type {Array<{ welcome: boolean, msg: Record<string, any>, arrivalTimeSec: number }>} */ ([]);
  /** @type {Map<number, number>} n del ping → instante enviado (ms). */
  const pendingPings = new Map();
  const state = {
    connection: 'conectando',
    rttMs: /** @type {number | null} */ (null),
    kbps: /** @type {number | null} */ (null),
    snapshotBytes: /** @type {number | null} */ (null),
    bytesWindow: 0,
    pingSeq: 0,
    closed: false,
  };

  /** @param {string} text */
  const notify = (text) => {
    for (const cb of noticeHandlers) cb(text);
  };

  transport.onMessage((text) => {
    state.bytesWindow += text ? utf8Bytes(text) : 0;
    const parsed = parseMessage(text);
    if (!parsed.ok) return;
    const msg = parsed.msg;
    if (msg.t === 'welcome') {
      state.connection = 'abierto';
      events.push({ welcome: true, msg, arrivalTimeSec: now() });
    } else if (msg.t === 'snapshot') {
      state.snapshotBytes = text ? utf8Bytes(text) : 0;
      events.push({ welcome: false, msg, arrivalTimeSec: now() });
    } else if (msg.t === 'pong') {
      const at = pendingPings.get(msg.n);
      if (at !== undefined) {
        state.rttMs = performance.now() - at;
        pendingPings.delete(msg.n);
      }
    } else if (msg.t === 'error') {
      notify(`error del servidor: ${msg.reason}`);
      if (msg.reason === 'protocolVersion') {
        // Rechazo de versión: terminal. Se avisa el motivo y NO se reintenta
        // (no hay reconexión en esta versión; se corta el ping y se cierra).
        state.closed = true;
        state.connection = 'cerrado';
        clearInterval(timer);
      }
    }
  });
  if (transport.onClose) {
    transport.onClose(() => {
      if (state.closed) return;
      state.closed = true;
      state.connection = 'cerrado';
      clearInterval(timer);
      notify('conexion con el servidor perdida');
    });
  }

  const timer = setInterval(() => {
    if (state.closed) return;
    state.kbps = state.bytesWindow / 1024;
    state.bytesWindow = 0;
    state.pingSeq += 1;
    pendingPings.set(state.pingSeq, performance.now());
    const expireMs = pingExpireSec * 1000;
    for (const [n, at] of pendingPings) {
      if (performance.now() - at > expireMs) pendingPings.delete(n);
    }
    transport.send(JSON.stringify({ t: 'ping', n: state.pingSeq }));
  }, pingIntervalSec * 1000);

  transport.send(JSON.stringify({ t: 'join', protocolVersion: PROTOCOL_VERSION }));

  return {
    sendInput(intent, seq) {
      transport.send(JSON.stringify({ t: 'input', seq, ...intent }));
    },
    getStats: () => ({
      connection: state.connection,
      rttMs: state.rttMs,
      kbps: state.kbps,
      snapshotBytes: state.snapshotBytes,
    }),
    onWelcome(cb) {
      welcomeHandlers.push(cb);
    },
    onSnapshot(cb) {
      snapshotHandlers.push(cb);
    },
    onNotice(cb) {
      noticeHandlers.push(cb);
    },
    drainMessages() {
      const pending = events.splice(0);
      for (const e of pending) {
        const handlers = e.welcome ? welcomeHandlers : snapshotHandlers;
        for (const cb of handlers) cb(e.msg, e.arrivalTimeSec);
      }
      return pending.length;
    },
    close() {
      state.closed = true;
      clearInterval(timer);
      transport.close();
    },
  };
}
