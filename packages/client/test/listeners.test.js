// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import { attachListeners } from '../src/listeners.js';

/** Doble de EventTarget que registra altas y bajas. */
function createFakeTarget() {
  /** @type {Map<string, Array<(event: any) => void>>} */
  const handlers = new Map();
  /** @type {Array<{ type: string, handler: Function, added: boolean }>} */
  const log = [];
  return {
    handlers,
    log,
    addEventListener(type, handler) {
      const list = handlers.get(type) ?? [];
      list.push(handler);
      handlers.set(type, list);
      log.push({ type, handler, added: true });
    },
    removeEventListener(type, handler) {
      const list = handlers.get(type) ?? [];
      const i = list.indexOf(handler);
      if (i >= 0) list.splice(i, 1);
      log.push({ type, handler, added: false });
    },
    emit(type, event) {
      for (const fn of handlers.get(type) ?? []) fn(event);
    },
  };
}

test('attachListeners registra cada tipo y dispose quita exactamente lo agregado', () => {
  const target = createFakeTarget();
  /** @param {any} _e */
  const onLost = (_e) => {};
  /** @param {any} _e */
  const onRestored = (_e) => {};
  const dispose = attachListeners(target, {
    webglcontextlost: onLost,
    webglcontextrestored: onRestored,
  });
  assert.strictEqual((target.handlers.get('webglcontextlost') ?? []).length, 1);
  assert.strictEqual((target.handlers.get('webglcontextrestored') ?? []).length, 1);
  dispose();
  assert.strictEqual((target.handlers.get('webglcontextlost') ?? []).length, 0);
  assert.strictEqual((target.handlers.get('webglcontextrestored') ?? []).length, 0);
  assert.strictEqual(target.log.length, 4);
  assert.deepStrictEqual(
    target.log.map((e) => [e.type, e.added]),
    [['webglcontextlost', true], ['webglcontextrestored', true], ['webglcontextlost', false], ['webglcontextrestored', false]],
  );
});

test('dispose es idempotente y no rompe con handlers ya quitados', () => {
  const target = createFakeTarget();
  const dispose = attachListeners(target, { error: () => {} });
  dispose();
  dispose();
  assert.strictEqual(target.log.filter((e) => e.added).length, 1);
  assert.strictEqual(target.log.filter((e) => !e.added).length, 1);
});

test('los handlers registrados se disparan hasta que se hace dispose', () => {
  const target = createFakeTarget();
  let calls = 0;
  const dispose = attachListeners(target, { error: () => { calls += 1; } });
  target.emit('error', {});
  dispose();
  target.emit('error', {});
  assert.strictEqual(calls, 1);
});
