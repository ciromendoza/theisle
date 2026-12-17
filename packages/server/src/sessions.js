// @ts-check
/**
 * Sesiones del servidor WebSocket: una por conexión (join → welcome con
 * configHash), validación de mensajes con el protocolo, acuse de entradas
 * (lastSeqs por jugador), ventanas de tasa de 1 s (todo mensaje cuenta, ping
 * incluido; excedentes descartados; rateViolationLimit ventanas consecutivas
 * con exceso cierran) y join timeout. Sin lógica de juego: los inputs van al
 * host y el log nunca lleva contenido de mensajes.
 */
import { parseMessage, PROTOCOL_VERSION } from '../../net/src/protocol.js';
import { configHash } from '../../sim/src/config-hash.js';

/** @typedef {import('../../sim/src/game-host.js').GameHost} GameHost */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */
/** @typedef {import('../../sim/src/curves.js').NetConfig} NetConfig */
/** @typedef {import('./input-queue.js').InputQueue} InputQueue */

import { createInputQueue } from './input-queue.js';

/**
 * @typedef {Object} Session
 * @property {any} ws Conexión WebSocket del paquete ws.
 * @property {string | null} playerId Jugador tras el join (null = sin join).
 * @property {number} openedAt Reloj de apertura (para el join timeout).
 * @property {number} windowStart Inicio de la ventana de tasa de 1 s.
 * @property {number} msgCount Mensajes recibidos en la ventana vigente.
 * @property {number} violations Ventanas de 1 s consecutivas con exceso.
 */

/**
 * @typedef {Object} ServerCtx
 * @property {GameHost} gameHost
 * @property {() => GameConfigs} getGameConfigs
 * @property {() => number} clock Segundos desde un origen monotónico.
 * @property {(event: string, detail: string) => void} log
 * @property {Set<Session>} sessions
 * @property {Map<string, InputQueue>} queues Cola de entradas por jugador.
 * @property {number} nextId
 * @property {number} snapAccum
 * @property {number} lastTick
 */

/**
 * @param {ServerCtx} ctx
 * @returns {NetConfig}
 */
export function netOf(ctx) {
  return ctx.getGameConfigs().net;
}

/**
 * @param {any} ws
 * @param {ServerCtx} ctx
 * @returns {Session}
 */
export function createSession(ws, ctx) {
  const now = ctx.clock();
  return { ws, playerId: null, openedAt: now, windowStart: now, msgCount: 0, violations: 0 };
}

/**
 * @param {any} ws
 * @param {Record<string, any>} msg
 */
function sendJson(ws, msg) {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // la conexión ya murió: onClose la limpiará
  }
}

/**
 * @param {Session} session
 * @param {ServerCtx} ctx
 * @param {string} reason
 */
export function closeSession(session, ctx, reason) {
  ctx.log('cierre', `${session.playerId ?? '(sin join)'} ${reason}`);
  try {
    session.ws.close();
  } catch {
    // ya estaba cerrada
  }
}

/**
 * @param {Session} session
 * @param {ServerCtx} ctx
 */
export function onClose(session, ctx) {
  if (session.playerId) {
    try {
      ctx.gameHost.removePlayer(session.playerId);
    } catch {
      // el jugador ya no estaba en el host
    }
    ctx.queues.delete(session.playerId);
    ctx.log('desconexion', session.playerId);
  }
  ctx.sessions.delete(session);
}

/**
 * Cierra las ventanas de 1 s transcurridas: exceso => infracción; limpia =>
 * racha en cero. Al agotar rateViolationLimit cierra la conexión.
 * @param {Session} session
 * @param {ServerCtx} ctx
 * @param {number} now
 * @returns {boolean} true si la conexión quedó cerrada.
 */
export function rollWindows(session, ctx, now) {
  const net = netOf(ctx);
  while (now >= session.windowStart + 1) {
    session.windowStart += 1;
    if (session.msgCount > net.maxInputsPerSec) session.violations += 1;
    else session.violations = 0;
    session.msgCount = 0;
    if (session.violations >= net.rateViolationLimit) {
      closeSession(session, ctx, 'tasa de mensajes');
      return true;
    }
  }
  return false;
}

/**
 * @param {Session} session
 * @param {ServerCtx} ctx
 * @param {Record<string, any>} msg
 */
function handleJoin(session, ctx, msg) {
  const net = netOf(ctx);
  if (msg.protocolVersion !== PROTOCOL_VERSION) {
    sendJson(session.ws, { t: 'error', reason: 'protocolVersion' });
    closeSession(session, ctx, 'protocolVersion');
    return;
  }
  const known = ctx.getGameConfigs().species ?? {};
  if (msg.species !== undefined && !(msg.species in known)) {
    sendJson(session.ws, { t: 'error', reason: 'especie desconocida' });
    closeSession(session, ctx, 'especie desconocida');
    return;
  }
  if (ctx.queues.size >= net.maxPlayers) {
    sendJson(session.ws, { t: 'error', reason: 'servidor lleno' });
    closeSession(session, ctx, 'servidor lleno');
    return;
  }
  const playerId = `jugador-${ctx.nextId}`;
  ctx.nextId += 1;
  ctx.gameHost.addPlayer(playerId, msg.species !== undefined ? { species: msg.species } : {});
  ctx.queues.set(playerId, createInputQueue({ capacity: net.maxInputQueue }));
  session.playerId = playerId;
  const cfgs = ctx.getGameConfigs();
  sendJson(session.ws, {
    t: 'welcome',
    protocolVersion: PROTOCOL_VERSION,
    playerId,
    configHash: configHash(cfgs),
    tickHz: cfgs.sim.tickHz,
    snapshotHz: net.snapshotHz,
  });
  ctx.log('join', playerId);
}

/**
 * Encola la entrada del jugador (dedupe por seq); el consumo es UNA por paso
 * de simulación en el gancho beforeStep del host.
 * @param {Session} session
 * @param {ServerCtx} ctx
 * @param {Record<string, any>} msg
 */
function handleInput(session, ctx, msg) {
  const id = session.playerId;
  if (!id) return;
  const queue = ctx.queues.get(id);
  if (!queue) return;
  queue.push(msg.seq, {
    x: msg.x, y: msg.y, run: msg.run, interact: msg.interact, sitToggle: msg.sitToggle, bite: msg.bite,
  });
}

/**
 * @param {Session} session
 * @param {ServerCtx} ctx
 * @param {string} text
 * @param {boolean} isBinary
 */
function onMessage(session, ctx, text, isBinary) {
  const now = ctx.clock();
  if (rollWindows(session, ctx, now)) return;
  session.msgCount += 1;
  if (session.msgCount > netOf(ctx).maxInputsPerSec) return;
  if (isBinary) return;
  const parsed = parseMessage(text, { maxMessageBytes: netOf(ctx).maxMessageBytes });
  if (!parsed.ok) return;
  const msg = parsed.msg;
  if (!session.playerId) {
    if (msg.t === 'join') handleJoin(session, ctx, msg);
    return;
  }
  if (msg.t === 'input') handleInput(session, ctx, msg);
  else if (msg.t === 'ping') sendJson(session.ws, { t: 'pong', n: msg.n });
}

/**
 * @param {any} ws
 * @param {Session} session
 * @param {ServerCtx} ctx
 */
export function wireSession(ws, session, ctx) {
  ws.on('message', (/** @type {any} */ data, /** @type {boolean} */ isBinary) => {
    const text = isBinary ? '' : (typeof data === 'string' ? data : data.toString('utf8'));
    onMessage(session, ctx, text, isBinary);
  });
  ws.on('close', () => onClose(session, ctx));
  ws.on('error', (/** @type {any} */ err) => {
    ctx.log('error', String(err && err.message ? err.message : err));
  });
}
