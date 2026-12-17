// @ts-check
/**
 * Teclado: Espacio es un EVENTO de mordida (M5b1) — latch consumido una vez
 * por readIntent, las repeticiones de tecla no lo re-lanzan y keydown llama
 * preventDefault (no scrollea la página).
 */
import test from 'node:test';
import assert from 'node:assert';
import { createInput } from '../src/input.js';

/** EventTarget falso que captura listeners y cuenta preventDefault. */
function fakeTarget() {
  /** @type {Record<string, Array<(e: any) => void>>} */
  const listeners = {};
  let prevented = 0;
  return {
    get prevented() { return prevented; },
    addEventListener(type, cb) { (listeners[type] ??= []).push(cb); },
    removeEventListener(type, cb) {
      listeners[type] = (listeners[type] ?? []).filter((x) => x !== cb);
    },
    fire(type, key) {
      for (const cb of listeners[type] ?? []) {
        cb({ ...key, preventDefault: () => { prevented += 1; } });
      }
    },
  };
}

test('Espacio muerde una vez por pulsación (latch) y preventDefault siempre', () => {
  const t = fakeTarget();
  const input = createInput(/** @type {any} */ (t));
  t.fire('keydown', { code: 'Space', key: ' ', repeat: false });
  assert.strictEqual(input.readIntent().bite, true, 'primer read devuelve el evento');
  assert.strictEqual(input.readIntent().bite, false, 'el latch se consume');
  t.fire('keydown', { code: 'Space', key: ' ', repeat: true });
  assert.strictEqual(input.readIntent().bite, false, 'la repetición de tecla NO re-lanza');
  assert.ok(t.prevented >= 2, 'preventDefault en cada keydown de Espacio');
  input.dispose();
});

test('otras teclas no disparan la mordida y C sigue siendo el sentado', () => {
  const t = fakeTarget();
  const input = createInput(/** @type {any} */ (t));
  t.fire('keydown', { code: 'KeyE', key: 'e', repeat: false });
  assert.strictEqual(input.readIntent().bite, false);
  t.fire('keydown', { code: 'KeyC', key: 'c', repeat: false });
  const first = input.readIntent();
  assert.strictEqual(first.sitToggle, true, 'C dispara el sentado');
  assert.strictEqual(first.bite, false);
  t.fire('keydown', { code: 'Space', key: ' ', repeat: false });
  t.fire('keyup', { code: 'Space', key: ' ' });
  const second = input.readIntent();
  assert.strictEqual(second.bite, true, 'Espacio dispara la mordida');
  assert.strictEqual(second.sitToggle, false, 'sin evento de sentado colgado');
  input.dispose();
});
