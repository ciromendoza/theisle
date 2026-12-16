// @ts-check
/**
 * Servidor WebSocket que ejecuta el host de juego: sesiones (sessions.js) y
 * bucle. La cola de entradas por jugador entrega UNA entrada por paso de
 * simulación (gancho beforeStep del host); con la cola vacía repite la última
 * intención sin eventos. El acuse (`lastSeqs`) es la última seq CONSUMIDA y
 * `queueDepths` la profundidad de cada cola; ambos se leen al terminar el
 * último paso de cada avance y el snapshot se serializa después (posición y
 * acuse consistentes). Difusión a snapshotHz con UNA serialización por envío
 * y salteo de clientes con bufferedAmount > maxBufferedBytes. El `clock` es
 * inyectable; `tick()` (a tickHz) avanza el host con su loop de paso fijo:
 * cada iteración limita a maxStepsPerFrame pasos y el tiempo excedente se
 * descarta (si el proceso se bloquea no hay ráfaga al reanudar). Sin join en
 * joinTimeoutSec se cierra la conexión. El log nunca lleva contenido de
 * mensajes.
 */
import { WebSocketServer } from 'ws';
import {
  createSession, wireSession, closeSession, rollWindows, netOf,
} from './sessions.js';

/** @typedef {import('../../sim/src/game-host.js').GameHost} GameHost */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./sessions.js').ServerCtx} ServerCtx */
/** @typedef {import('./sessions.js').Session} Session */

/**
 * Difunde el snapshot del host (sin tocar) con el acuse de entradas y la
 * profundidad de colas; serializa UNA vez y saltea a los clientes con el
 * buffer lleno.
 * @param {ServerCtx} ctx
 */
function broadcast(ctx) {
  /** @type {Record<string, number>} */
  const lastSeqs = {};
  /** @type {Record<string, number>} */
  const queueDepths = {};
  for (const [id, queue] of ctx.queues) {
    lastSeqs[id] = queue.lastConsumedSeq();
    queueDepths[id] = queue.depth();
  }
  const msg = { t: 'snapshot', snapshot: ctx.gameHost.snapshot(), lastSeqs, queueDepths };
  const text = JSON.stringify(msg);
  const max = netOf(ctx).maxBufferedBytes;
  for (const session of ctx.sessions) {
    if (!session.playerId || session.ws.readyState !== 1) continue;
    if (session.ws.bufferedAmount > max) continue;
    try {
      session.ws.send(text);
    } catch {
      // la conexión murió: onClose la limpiará
    }
  }
}

/**
 * Un paso del bucle (tickHz): avanza el host con el tiempo del reloj y difunde
 * a snapshotHz. El loop de paso fijo limita cada iteración a maxStepsPerFrame
 * pasos; el tiempo excedente se descarta.
 * @param {ServerCtx} ctx
 */
function tick(ctx) {
  const now = ctx.clock();
  const elapsed = Math.max(0, now - ctx.lastTick);
  ctx.lastTick = now;
  ctx.gameHost.advance(elapsed);
  ctx.snapAccum += elapsed;
  const period = 1 / netOf(ctx).snapshotHz;
  if (ctx.snapAccum >= period) {
    ctx.snapAccum = 0;
    broadcast(ctx);
  }
  for (const session of [...ctx.sessions]) {
    if (rollWindows(session, ctx, now)) continue;
    if (!session.playerId && now - session.openedAt > netOf(ctx).joinTimeoutSec) {
      closeSession(session, ctx, 'join timeout');
    }
  }
}

/**
 * Cierre limpio: termina las conexiones y cierra el listener.
 * @param {ServerCtx} ctx
 * @param {WebSocketServer} wss
 */
function closeServer(ctx, wss) {
  ctx.gameHost.setBeforeStep(null);
  for (const session of ctx.sessions) {
    try {
      session.ws.terminate();
    } catch {
      // ya cerrada
    }
  }
  ctx.sessions.clear();
  try {
    wss.close();
  } catch {
    // ya cerrado
  }
}

/**
 * @typedef {Object} GameServer
 * @property {WebSocketServer} wss
 * @property {() => void} tick Un paso del bucle: avanza el host y difunde.
 * @property {() => void} close Cierre limpio (SIGINT/SIGTERM).
 * @property {() => Array<{ playerId: string | null, bufferedAmount: number, msgCount: number, violations: number }>} snapshotSessions
 */

/**
 * Crea el servidor sobre ws (perMessageDeflate: false). `port` 0 pide un
 * puerto efímero (tests); por defecto host y port salen de data/net.json.
 * @param {{
 *   gameHost: GameHost,
 *   getGameConfigs: () => GameConfigs,
 *   clock: () => number,
 *   log?: (event: string, detail: string) => void,
 *   bindHost?: string,
 *   port?: number,
 * }} options
 * @returns {GameServer}
 */
export function createGameServer(options) {
  const net = options.getGameConfigs().net;
  /** @type {ServerCtx} */
  const ctx = {
    gameHost: options.gameHost,
    getGameConfigs: options.getGameConfigs,
    clock: options.clock,
    log: options.log ?? (() => {}),
    sessions: new Set(),
    queues: new Map(),
    nextId: 1,
    snapAccum: 0,
    lastTick: options.clock(),
  };
  // Una entrada por jugador y por paso de simulación (cola vacía = repetir
  // la última intención sin eventos).
  options.gameHost.setBeforeStep(() => {
    for (const [playerId, queue] of ctx.queues) {
      const item = queue.consume();
      if (item) {
        try {
          ctx.gameHost.setInput(playerId, item.intent);
        } catch {
          // el jugador ya no está en el host
        }
      }
    }
  });
  const wss = new WebSocketServer({
    host: options.bindHost ?? net.host,
    port: options.port ?? net.port,
    perMessageDeflate: false,
  });
  wss.on('connection', (/** @type {any} */ ws) => {
    const session = createSession(ws, ctx);
    ctx.sessions.add(session);
    ctx.log('conexion', '');
    wireSession(ws, session, ctx);
  });
  return {
    wss,
    tick: () => tick(ctx),
    close: () => closeServer(ctx, wss),
    snapshotSessions: () => [...ctx.sessions].map((s) => ({
      playerId: s.playerId,
      bufferedAmount: s.ws.bufferedAmount,
      msgCount: s.msgCount,
      violations: s.violations,
    })),
  };
}
