// @ts-check
/**
 * Arranque del servidor: carga data/ con el cargador de sim (fs), crea el
 * host de juego y el servidor WebSocket, y corre el bucle a tickHz con relojes
 * reales (performance.now). HOST y PORT (env) sobreescriben data/net.json.
 * Cierre limpio con SIGINT y SIGTERM. El log registra conexiones, joins,
 * desconexiones, cierres y errores, sin contenido de mensajes.
 */
import { readFileSync } from 'node:fs';
import { loadGameConfigs } from '../../sim/src/config-load.js';
import { createGameHost } from '../../sim/src/game-host.js';
import { createGameServer } from './server.js';

const { configs } = loadGameConfigs({ readFile: (rel) => readFileSync(rel, 'utf8') });
const gameHost = createGameHost({ getGameConfigs: () => configs });
const clock = () => performance.now() / 1000;
const bindHost = process.env.HOST ?? configs.net.host;
const port = process.env.PORT ? Number(process.env.PORT) : configs.net.port;
/** @param {string} event @param {string} detail */
const log = (event, detail) => console.log(`[server] ${event}${detail ? ` ${detail}` : ''}`);

const server = createGameServer({ gameHost, getGameConfigs: () => configs, clock, log, bindHost, port });
const timer = setInterval(() => server.tick(), 1000 / configs.sim.tickHz);

/** @param {string} signal */
function shutdown(signal) {
  log('cierre', signal);
  clearInterval(timer);
  server.close();
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.wss.on('listening', () => log('escuchando', `ws://${bindHost}:${port}`));
