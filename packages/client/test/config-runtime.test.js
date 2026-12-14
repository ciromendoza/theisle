// @ts-check
/**
 * ConfigRuntime: carga inicial desde fetch y hot reload por SSE. Acá se prueba
 * que, sin /__events (sitio estático), el hot reload se desactiva en silencio:
 * ni errores en el overlay ni recargas, con la config ya cargada.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createConfigRuntime } from '../src/config-runtime.js';

/** Doble de EventSource que registra handlers y respeta close(). */
function createFakeSource() {
  /** @type {Map<string, Array<(e: any) => void>>} */
  const handlers = new Map();
  return {
    closed: false,
    addEventListener(type, cb) {
      handlers.set(type, [...(handlers.get(type) ?? []), cb]);
    },
    close() {
      this.closed = true;
    },
    emit(type, data) {
      if (this.closed) return;
      for (const cb of handlers.get(type) ?? []) cb({ data });
    },
  };
}

/**
 * fetch falso: esquemas mínimos y configs válidas para las cinco configs.
 * @param {string[]} calls
 */
function createFakeFetch(calls) {
  /** @type {typeof fetch} */
  const fakeFetch = (input) => {
    calls.push(String(input));
    const body = String(input).includes('/schema/') ? '{"type":"object"}' : '{"version":1}';
    return Promise.resolve(/** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      status: 200,
      text: async () => body,
    })));
  };
  return fakeFetch;
}

test('sin /__events el hot reload se desactiva en silencio (error del EventSource)', async () => {
  /** @type {string[]} */
  const calls = [];
  const fakeSource = createFakeSource();
  const runtime = createConfigRuntime({
    fetchImpl: createFakeFetch(calls),
    eventSourceFactory: () => /** @type {any} */ (fakeSource),
  });
  await runtime.init();
  runtime.startWatching();
  const before = calls.length;
  fakeSource.emit('config-changed', 'entity.json');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.strictEqual(calls.length, before + 1, 'antes del error, el evento sí recarga');
  fakeSource.emit('error', undefined);
  assert.strictEqual(fakeSource.closed, true, 'la conexión se cierra');
  fakeSource.emit('config-changed', 'entity.json');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.strictEqual(calls.length, before + 1, 'después del error no se recarga nada');
  assert.deepStrictEqual(runtime.getErrors(), [], 'sin errores en el overlay');
  runtime.stopWatching();
});

test('si el constructor de EventSource lanza, startWatching no lanza y no registra errores', async () => {
  const runtime = createConfigRuntime({
    fetchImpl: createFakeFetch([]),
    eventSourceFactory: () => {
      throw new Error('sin EventSource');
    },
  });
  await runtime.init();
  runtime.startWatching();
  assert.deepStrictEqual(runtime.getErrors(), []);
  runtime.stopWatching();
});
