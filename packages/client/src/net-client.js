// @ts-check
/**
 * Cliente de red del navegador: WebSocket NATIVO (no el paquete ws) hacia
 * ?server=ws://host:puerto. Valida cada mensaje con el protocolo de
 * packages/net, envía un ping por segundo (el RTT sale del pong y se muestra
 * en el overlay, reemplazando la medida por snapshots), acumula los bytes
 * recibidos por ventana de 1 s (KB/s en el overlay) y anota los bytes del
 * último snapshot. La pérdida de conexión AVISA (onNotice) y nunca lanza
 * errores. Los ping cuentan para el límite de mensajes del servidor.
 */

import { parseMessage, utf8Bytes } from '../../net/src/protocol.js';

/** Ventana de estadísticas y de ping, en ms. */
const WINDOW_MS = 1000;
/** Los pings sin respuesta más viejos que esto se olvidan. */
const PING_TTL_MS = 5000;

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
 * @param {{ url: string }} options
 * @returns {NetClient}
 */
export function createNetClient({ url }) {
  const ws = new WebSocket(url);
  /** @type {Array<(m: Record<string, any>) => void>} */
  const welcomeHandlers = [];
  /** @type {Array<(m: Record<string, any>) => void>} */
  const snapshotHandlers = [];
  /** @type {Array<(text: string) => void>} */
  const noticeHandlers = [];
  /** @type {Map<number, number>} n del ping → instante enviado. */
  const pending = new Map();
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

  const timer = setInterval(() => {
    if (state.closed) return;
    state.kbps = state.bytesWindow / 1024;
    state.bytesWindow = 0;
    state.pingSeq += 1;
    pending.set(state.pingSeq, performance.now());
    for (const [n, at] of pending) {
      if (performance.now() - at > PING_TTL_MS) pending.delete(n);
    }
    if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'ping', n: state.pingSeq }));
  }, WINDOW_MS);

  ws.onopen = () => {
    state.connection = 'abierto';
  };
  ws.onmessage = (event) => {
    const data = typeof event.data === 'string' ? event.data : '';
    state.bytesWindow += data ? utf8Bytes(data) : 0;
    const parsed = parseMessage(data);
    if (!parsed.ok) return;
    const msg = parsed.msg;
    if (msg.t === 'welcome') {
      for (const cb of welcomeHandlers) cb(msg);
    } else if (msg.t === 'snapshot') {
      state.snapshotBytes = data ? utf8Bytes(data) : 0;
      for (const cb of snapshotHandlers) cb(msg);
    } else if (msg.t === 'pong') {
      const at = pending.get(msg.n);
      if (at !== undefined) {
        state.rttMs = performance.now() - at;
        pending.delete(msg.n);
      }
    } else if (msg.t === 'error') {
      notify(`error del servidor: ${msg.reason}`);
    }
  };
  ws.onclose = () => {
    if (state.closed) return;
    state.closed = true;
    state.connection = 'cerrado';
    clearInterval(timer);
    notify('conexion con el servidor perdida');
  };
  ws.onerror = () => {
    // sin lanzar: onclose avisa
  };

  return {
    sendInput(intent, seq) {
      if (ws.readyState !== 1) return;
      ws.send(JSON.stringify({ t: 'input', seq, ...intent }));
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
      try {
        ws.close();
      } catch {
        // ya cerrado
      }
    },
  };
}
