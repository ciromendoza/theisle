// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDevServer, resolveSafePath } from '../dev-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Petición HTTP cruda (la ruta se envía tal cual, sin normalizar).
 * @param {number} port
 * @param {string} rawPath
 * @returns {Promise<{ status: number | undefined, headers: http.IncomingHttpHeaders, body: string }>}
 */
function requestRaw(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, (res) => {
      let body = '';
      res.on('data', (c) => { body += String(c); });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

/**
 * Arranca un servidor en un puerto efímero sobre el repo real.
 * @returns {Promise<{ port: number, close: (cb?: () => void) => void }>}
 */
async function startRealServer() {
  const { server, close } = createDevServer({ root: ROOT, dataDir: path.join(ROOT, 'data') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { port: address.port, close };
}

test('resolveSafePath rechaza rutas que escapan de la raiz', () => {
  assert.strictEqual(resolveSafePath(ROOT, '/../etc/passwd'), null);
  assert.strictEqual(resolveSafePath(ROOT, '/../../etc/passwd'), null);
  assert.strictEqual(resolveSafePath(ROOT, '/a/../../b'), null);
  assert.strictEqual(resolveSafePath(ROOT, '/%2e%2e/%2e%2e/etc/passwd'), null);
  assert.strictEqual(resolveSafePath(ROOT, '/data/../../secret'), null);
  assert.strictEqual(resolveSafePath(ROOT, '/x%00y'), null);
});

test('resolveSafePath acepta rutas internas y las resuelve', () => {
  assert.strictEqual(resolveSafePath(ROOT, '/'), ROOT);
  assert.strictEqual(resolveSafePath(ROOT, '/data/sim.json'), path.join(ROOT, 'data', 'sim.json'));
  assert.strictEqual(resolveSafePath(ROOT, '/data/sim.json?x=1'), path.join(ROOT, 'data', 'sim.json'));
});

test('el servidor devuelve 403 ante rutas con "../"', async () => {
  const { port, close } = await startRealServer();
  try {
    for (const rawPath of ['/../package.json', '/%2e%2e/package.json', '/data/../../package.json']) {
      const res = await requestRaw(port, rawPath);
      assert.strictEqual(res.status, 403, `esperaba 403 para ${rawPath}`);
    }
  } finally {
    await new Promise((resolve) => close(resolve));
  }
});

test('sirve estaticos con MIME y Cache-Control: no-store', async () => {
  const { port, close } = await startRealServer();
  try {
    const root = await requestRaw(port, '/');
    assert.strictEqual(root.status, 200);
    assert.match(String(root.headers['content-type']), /text\/html/);
    assert.strictEqual(root.headers['cache-control'], 'no-store');

    const js = await requestRaw(port, '/packages/sim/src/movement.js');
    assert.strictEqual(js.status, 200);
    assert.match(String(js.headers['content-type']), /javascript/);

    const json = await requestRaw(port, '/data/sim.json');
    assert.strictEqual(json.status, 200);
    assert.match(String(json.headers['content-type']), /application\/json/);

    const css = await requestRaw(port, '/packages/client/src/styles.css');
    assert.strictEqual(css.status, 200);
    assert.match(String(css.headers['content-type']), /text\/css/);

    const missing = await requestRaw(port, '/no-existe.txt');
    assert.strictEqual(missing.status, 404);
  } finally {
    await new Promise((resolve) => close(resolve));
  }
});

test('SSE: emite config-changed con el nombre del archivo al cambiar data/', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isle-dev-'));
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, 'index.html'), '<!doctype html>');
  fs.writeFileSync(path.join(tmp, 'data', 'sim.json'), '{"tickHz":20}');
  const { server, close } = createDevServer({ root: tmp, dataDir: path.join(tmp, 'data') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;

  /** @type {string[]} */
  const chunks = [];
  /** @type {NodeJS.Timeout | undefined} */
  let writeTimer;
  /** @type {NodeJS.Timeout | undefined} */
  let failTimer;
  const req = http.request({ host: '127.0.0.1', port, path: '/__events', method: 'GET' }, (res) => {
    res.on('data', (c) => {
      chunks.push(String(c));
      if (chunks.join('').includes('data: sim.json')) finish();
    });
  });
  /** @type {() => void} */
  let finish = () => {};
  const done = new Promise((resolve, reject) => {
    finish = () => {
      if (writeTimer) clearTimeout(writeTimer);
      if (failTimer) clearTimeout(failTimer);
      req.destroy();
      resolve(undefined);
    };
    failTimer = setTimeout(() => {
      req.destroy();
      reject(new Error('no llego el evento SSE'));
    }, 4000);
    writeTimer = setTimeout(() => {
      fs.writeFileSync(path.join(tmp, 'data', 'sim.json'), '{"tickHz":30}');
    }, 150);
    req.on('error', () => {});
    req.end();
  });
  try {
    await done;
  } finally {
    await new Promise((resolve) => close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  assert.match(chunks.join(''), /event: config-changed/);
  assert.match(chunks.join(''), /data: sim\.json/);
});
