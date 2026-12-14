// @ts-check
/**
 * Servidor de desarrollo de ISLE-LITE: archivos estáticos + SSE para recarga
 * en caliente de data/. Solo node:http y node:fs, sin dependencias. Escucha
 * únicamente en 127.0.0.1 (puerto 8080 o PORT). Protegido contra path
 * traversal: toda ruta que escape de la raíz devuelve 403.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** @type {Record<string, string>} */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const DEBOUNCE_MS = 50;

/**
 * Resuelve una ruta de URL dentro de root. Devuelve null si escapa de la raíz
 * (path traversal), ya sea con "..", con codificación %2e%2e o con nulos.
 * @param {string} root
 * @param {string} urlPath
 * @returns {string | null}
 */
export function resolveSafePath(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const clean = decoded.split('?')[0].split('#')[0];
  if (clean.includes('\0')) return null;
  const resolved = path.resolve(root, clean.replace(/^\/+/, ''));
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  if (resolved !== root && !resolved.startsWith(rootWithSep)) return null;
  return resolved;
}

/**
 * @param {http.ServerResponse} res
 * @param {number} status
 */
function sendStatus(res, status) {
  /** @type {Record<number, string>} */
  const text = {
    403: '403 Forbidden',
    404: '404 Not Found',
    405: '405 Method Not Allowed',
    500: '500 Internal Server Error',
  };
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text[status] ?? String(status));
}

/**
 * @param {string} filePath
 * @param {http.ServerResponse} res
 */
function serveFile(filePath, res) {
  let target = filePath;
  let stat = fs.existsSync(target) ? fs.statSync(target) : null;
  if (stat?.isDirectory()) {
    target = path.join(target, 'index.html');
    stat = fs.existsSync(target) ? fs.statSync(target) : null;
  }
  if (!stat?.isFile()) {
    sendStatus(res, 404);
    return;
  }
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  const stream = fs.createReadStream(target);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

/**
 * @param {Set<http.ServerResponse>} clients
 * @param {string} name
 */
function broadcast(clients, name) {
  const message = `event: config-changed\ndata: ${name}\n\n`;
  for (const res of clients) res.write(message);
}

/**
 * @param {Map<string, NodeJS.Timeout>} pending
 * @param {(name: string) => void} emit
 * @param {string} _event
 * @param {string | Buffer | null} filename
 */
function onWatchEvent(pending, emit, _event, filename) {
  const name = filename ? String(filename).split(path.sep).join('/') : '';
  if (!name) return;
  const prev = pending.get(name);
  if (prev) clearTimeout(prev);
  pending.set(name, setTimeout(() => {
    pending.delete(name);
    emit(name);
  }, DEBOUNCE_MS));
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {Set<http.ServerResponse>} clients
 */
function handleEvents(req, res, clients) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
  });
  res.write(': conectado\n\n');
  clients.add(res);
  req.on('close', () => clients.delete(res));
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {string} root
 * @param {Set<http.ServerResponse>} clients
 */
function handle(req, res, root, clients) {
  const url = req.url ?? '/';
  if (url === '/__events' || url.startsWith('/__events?')) {
    handleEvents(req, res, clients);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendStatus(res, 405);
    return;
  }
  const filePath = resolveSafePath(root, url);
  if (filePath === null) {
    sendStatus(res, 403);
    return;
  }
  serveFile(filePath, res);
}

/**
 * Crea el servidor sin escuchar (para testearlo con un puerto efímero).
 * Vigila dataDir con fs.watch (debounce de 50 ms) y emite por SSE el evento
 * "config-changed" con el nombre del archivo que cambió.
 * @param {{ root: string, dataDir: string }} options
 * @returns {{ server: http.Server, close: (cb?: () => void) => void }}
 */
export function createDevServer({ root, dataDir }) {
  /** @type {Set<http.ServerResponse>} */
  const clients = new Set();
  /** @type {Map<string, NodeJS.Timeout>} */
  const pending = new Map();
  /** @type {(name: string) => void} */
  const emit = (name) => broadcast(clients, name);
  const watcher = fs.watch(
    dataDir,
    { recursive: true },
    (event, filename) => onWatchEvent(pending, emit, event, filename),
  );
  const server = http.createServer((req, res) => handle(req, res, root, clients));
  return {
    server,
    close(cb) {
      watcher.close();
      for (const t of pending.values()) clearTimeout(t);
      pending.clear();
      for (const res of clients) res.end();
      clients.clear();
      server.close(cb);
    },
  };
}

const isMain = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { server } = createDevServer({ root, dataDir: path.join(root, 'data') });
  const port = Number(process.env.PORT) || 8080;
  server.listen(port, '127.0.0.1', () => {
    console.log(`ISLE-LITE dev-server en http://127.0.0.1:${port}`);
    console.log('Los cambios en data/*.json se aplican sin refrescar; los .js requieren refrescar a mano.');
  });
}
