// @ts-check
/**
 * Reglas semánticas de daynight.json: cada validación rechaza con archivo y
 * ruta (dayLengthSec no positivo, menos de 2 keyframes, t desordenado, primer
 * t distinto de 0, último t ≥ 1, alpha fuera de 0..1, name vacío y color que
 * no es #rrggbb) y la config válida pasa.
 */
import test from 'node:test';
import assert from 'node:assert';
import { checkGameConfig } from '../src/config-rules.js';

/**
 * @param {ReturnType<typeof checkGameConfig>} result
 * @param {string} path
 */
function assertReject(result, path) {
  assert.strictEqual(result.ok, false);
  const err = result.errors.find((e) => e.file === 'daynight.json' && e.path === path);
  assert.ok(err, `falta error daynight.json -> ${path}, hay: ${JSON.stringify(result.errors)}`);
  assert.ok(err.message.length > 0);
}

/** Config de juego válida de prueba. */
function valid() {
  return {
    daynight: {
      dayLengthSec: 2,
      startTimeOfDay: 0,
      hourAtZero: 6,
      keyframes: [
        { t: 0, name: 'amanecer', color: '#000000', alpha: 0 },
        { t: 0.5, name: 'noche', color: '#ffffff', alpha: 1 },
      ],
    },
  };
}

test('la config válida pasa', () => {
  const result = checkGameConfig(valid());
  assert.strictEqual(result.ok, true, JSON.stringify(result.errors));
});

test('rechaza dayLengthSec 0 con archivo y ruta', () => {
  const cfg = valid();
  cfg.daynight.dayLengthSec = 0;
  assertReject(checkGameConfig(cfg), 'dayLengthSec');
});

test('rechaza menos de 2 keyframes con archivo y ruta', () => {
  const cfg = valid();
  cfg.daynight.keyframes = [{ t: 0, name: 'sola', color: '#000000', alpha: 0 }];
  assertReject(checkGameConfig(cfg), 'keyframes');
});

test('rechaza t desordenado con archivo y ruta', () => {
  const cfg = valid();
  cfg.daynight.keyframes = [
    { t: 0, name: 'a', color: '#000000', alpha: 0 },
    { t: 0.7, name: 'b', color: '#111111', alpha: 0.2 },
    { t: 0.6, name: 'c', color: '#222222', alpha: 0.4 },
  ];
  assertReject(checkGameConfig(cfg), 'keyframes[2].t');
});

test('rechaza primer t distinto de 0 y último t ≥ 1 con archivo y ruta', () => {
  const cfg = valid();
  cfg.daynight.keyframes = [
    { t: 0.2, name: 'a', color: '#000000', alpha: 0 },
    { t: 0.5, name: 'b', color: '#111111', alpha: 0.2 },
  ];
  assertReject(checkGameConfig(cfg), 'keyframes[0].t');
  const cfg2 = valid();
  cfg2.daynight.keyframes = [
    { t: 0, name: 'a', color: '#000000', alpha: 0 },
    { t: 1, name: 'b', color: '#111111', alpha: 0.2 },
  ];
  assertReject(checkGameConfig(cfg2), 'keyframes[1].t');
});

test('rechaza alpha fuera de 0..1 con archivo y ruta', () => {
  const cfg = valid();
  cfg.daynight.keyframes[1].alpha = 1.2;
  assertReject(checkGameConfig(cfg), 'keyframes[1].alpha');
  const cfg2 = valid();
  cfg2.daynight.keyframes[0].alpha = -0.1;
  assertReject(checkGameConfig(cfg2), 'keyframes[0].alpha');
});

test('rechaza name vacío con archivo y ruta', () => {
  const cfg = valid();
  cfg.daynight.keyframes[1].name = '';
  assertReject(checkGameConfig(cfg), 'keyframes[1].name');
});

test('rechaza color que no es #rrggbb con archivo y ruta', () => {
  const cfg = valid();
  cfg.daynight.keyframes[0].color = 'rojo';
  assertReject(checkGameConfig(cfg), 'keyframes[0].color');
});
