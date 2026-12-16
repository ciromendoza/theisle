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
 * cuentan para el límite de mensajes del servidor. Sin relojes propios: usa
 * los del entorno del cliente (módulo de navegador).
 */

import { parseMessage, utf8Bytes } from '../../net/src/protocol.js';

/**
 * @typedef {import('../../net/src/transport.js').Transport} Transport
 */

/**
 * @typedef {Object} NetClient
 * @property {(intent: Record<string, any>, seq: number) => void} sendInput
 * @property {() => { connection: string | null, rttMs: number | null, kbps: number | null, snapshotBytes: number | null }} getStats
 * @property {(cb: (m: Record<string, any>) => void) => void} onWelcome
 * @property {(cb: (m: Record<string, any>) => void) => void} onSnapshot
 * @property {(cb: (text: string) => void) => void} onNotice
 * @property {() => void} close
 */

/**
 * @param {{ transport: Transport, pingIntervalSec: number, pingExpireSec: number }} options
 *   Intervalo y expiración de ping salen de net.json (sin constantes acá).
 * @returns {NetClient}
 */
export function createNetClient({ transport, pingIntervalSec, pingExpireSec }) {
  /** @type {Array<(m: Record<string, any>) => void>} */
  const welcomeHandlers = [];
  /** @type {Array<(m: Record<string, any>) => void>} */
  const snapshotHandlers = [];
  /** @type {Array<(text: string) => void>} */
  const noticeHandlers = [];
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
      for (const cb of welcomeHandlers) cb(msg);
    } else if (msg.t === 'snapshot') {
      state.snapshotBytes = text ? utf8Bytes(text) : 0;
      for (const cb of snapshotHandlers) cb(msg);
    } else if (msg.t === 'pong') {
      const at = pendingPings.get(msg.n);
      if (at !== undefined) {
        state.rttMs = performance.now() - at;
        pendingPings.delete(msg.n);
      }
    } else if (msg.t === 'error') {
      notify(`error del servidor: ${msg.reason}`);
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

  transport.send(JSON.stringify({ t: 'join' }));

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
    close() {
      state.closed = true;
      clearInterval(timer);
      transport.close();
    },
  };
}
