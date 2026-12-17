// @ts-check
/**
 * Utilidades de los tests del servidor: servidor con reloj falso y host de
 * fixtures, clientes ws REALES sobre 127.0.0.1 con puerto efímero, recolector
 * de mensajes y espera de tareas pendientes.
 */
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createGameHost } from '../../sim/src/game-host.js';
import { validGameConfigs } from '../../sim/test/config-fixtures.js';
import { createGameServer } from '../src/server.js';

/**
 * Servidor con reloj falso (avanzable por el test) y host de fixtures. Espera
 * al listener para devolver un puerto efímero real.
 * @param {Record<string, any>} [netOverrides] Campos de net.json a pisar.
 */
export async function startServer(netOverrides = {}) {
  const cfgs = validGameConfigs();
  Object.assign(cfgs.net, netOverrides);
  const gameHost = createGameHost({ getGameConfigs: () => cfgs });
  let now = 0;
  const server = createGameServer({
    gameHost,
    getGameConfigs: () => cfgs,
    clock: () => now,
    bindHost: '127.0.0.1',
    port: 0,
  });
  await new Promise((resolve) => {
    server.wss.on('listening', resolve);
  });
  return {
    cfgs,
    gameHost,
    server,
    port: /** @type {any} */ (server.wss.address()).port,
    /** Avanza el reloj falso y ejecuta un tick del bucle. */
    tick(/** @type {number} */ sec) {
      now += sec;
      server.tick();
    },
    /** Avanza el reloj falso sin tickear. */
    advance(/** @type {number} */ sec) {
      now += sec;
    },
  };
}

/**
 * Cliente ws real con recolector de mensajes (JSON parseado).
 * @param {number} port
 */
export async function connect(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  await once(ws, 'open');
  /** @type {Record<string, any>[]} */
  const queue = [];
  /** @type {Array<(m: Record<string, any>) => void>} */
  const waiters = [];
  ws.on('message', (/** @type {any} */ data) => {
    const msg = JSON.parse(data.toString());
    if (waiters.length > 0) /** @type {(m: any) => void} */ (waiters.shift())(msg);
    else queue.push(msg);
  });
  return {
    ws,
    /** Mensajes recibidos sin consumir con next()/until(). */
    received: queue,
    /**
     * Próximo mensaje (rechaza si no llega en el tiempo límite).
     * @param {number} [timeoutMs]
     */
    next(timeoutMs = 3000) {
      if (queue.length > 0) return Promise.resolve(/** @type {Record<string, any>} */ (queue.shift()));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout esperando mensaje')), timeoutMs);
        waiters.push((m) => {
          clearTimeout(timer);
          resolve(m);
        });
      });
    },
    /**
     * Espera el primer mensaje que cumple el predicado (descarta el resto).
     * @param {(m: Record<string, any>) => boolean} pred
     * @param {number} [timeoutMs]
     */
    async until(pred, timeoutMs = 3000) {
      for (;;) {
        const m = await this.next(timeoutMs);
        if (pred(m)) return m;
      }
    },
  };
}

/**
 * Deja pasar las tareas pendientes para que el servidor procese lo enviado y
 * el transporte entregue lo emitido.
 * @param {number} [ms]
 */
export function settle(ms = 30) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Mensaje input válido del protocolo.
 * @param {number} seq
 * @param {number} [x]
 * @param {number} [y]
 * @param {Record<string, any>} [extra]
 */
export function inputMsg(seq, x = 0, y = 0, extra = {}) {
  return { t: 'input', seq, x, y, run: false, interact: false, sitToggle: false, bite: false, ...extra };
}
