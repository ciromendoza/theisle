// @ts-check
/**
 * Interfaz `Transport` del protocolo: solo texto, sin DOM ni sockets. El
 * WebSocket del navegador (o el paquete ws en Node) se envuelve con
 * `createWebSocketTransport`; el decorador de simulación de red
 * (sim-transport.js) la implementa también. Los binarios se ignoran.
 */

/**
 * @typedef {Object} Transport
 * @property {(text: string) => void} send Envía un mensaje de texto.
 * @property {(handler: (text: string) => void) => void} onMessage
 *   Registra el receptor de mensajes de texto (uno).
 * @property {(handler: () => void) => void} [onClose]
 *   Avisa la pérdida de conexión (opcional: send/onMessage/close solos no
 *   alcanzan para detectar la caída del par).
 * @property {() => void} close Cierra la conexión (idempotente).
 */

/**
 * @typedef {Object} RawSocket
 * @property {(data: any) => void} send
 * @property {(...args: any[]) => void} [addEventListener] WebSocket del navegador.
 * @property {(...args: any[]) => void} [on] WebSocket del paquete ws (Node).
 * @property {() => void} [close]
 * @property {number} [readyState]
 */

/**
 * Envuelve un WebSocket (nativo del navegador o del paquete ws de Node) como
 * `Transport`. Los mensajes no textuales se ignoran.
 * @param {{ socket: RawSocket }} options
 * @returns {Transport}
 */
export function createWebSocketTransport({ socket }) {
  /** @type {(text: string) => void} */
  let receive = () => {};
  /** @type {() => void} */
  let notifyClose = () => {};
  let open = typeof socket.addEventListener !== 'function' && typeof socket.on !== 'function';
  if (socket.readyState === 1) open = true;
  /** @type {string[]} Envíos antes de la apertura (ws de Node no buferiza). */
  const queued = [];
  const flush = () => {
    open = true;
    while (queued.length > 0) {
      try {
        socket.send(/** @type {string} */ (queued.shift()));
      } catch {
        // la conexión murió
      }
    }
  };
  /** @param {any} data */
  const deliver = (data) => {
    if (typeof data === 'string') receive(data);
  };
  if (typeof socket.addEventListener === 'function') {
    socket.addEventListener('message', (/** @type {any} */ event) => deliver(event && event.data));
    socket.addEventListener('open', flush);
    socket.addEventListener('close', () => notifyClose());
    socket.addEventListener('error', () => notifyClose());
  } else if (typeof socket.on === 'function') {
    socket.on('message', (/** @type {any} */ data) => {
      deliver(typeof data === 'string' ? data : (data ? data.toString('utf8') : ''));
    });
    socket.on('open', flush);
    socket.on('close', () => notifyClose());
    socket.on('error', () => notifyClose());
  }
  return {
    send(text) {
      if (!open) {
        queued.push(text);
        return;
      }
      try {
        socket.send(text);
      } catch {
        // la conexión ya murió
      }
    },
    onMessage(handler) {
      receive = handler;
    },
    onClose(handler) {
      notifyClose = handler;
    },
    close() {
      try {
        if (socket.close) socket.close();
      } catch {
        // ya cerrado
      }
    },
  };
}
