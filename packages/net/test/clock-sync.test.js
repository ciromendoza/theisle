// @ts-check
/**
 * Estimador de offset de reloj: el offset es el MÍNIMO de (llegada − servidor)
 * en la ventana; converge con jitter, la ventana descarta lo viejo, los ticks
 * duplicados o reordenados no tienen efecto, un bloqueo largo del servidor NO
 * se interpreta como reinicio y el reinicio es EXPLÍCITO (reset, nuevo
 * welcome). Relojes inyectados: los tiempos son solo números.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createClockSync } from '../src/clock-sync.js';

test('el offset es el mínimo de (llegada - servidor) dentro de la ventana', () => {
  const sync = createClockSync({ windowSec: 5 });
  sync.observe(1, 10.0, 9.0); // 1.0
  sync.observe(2, 10.4, 9.2); // 1.2
  assert.strictEqual(sync.offsetSec(), 1.0);
  sync.observe(3, 10.2, 9.3); // 0.9
  assert.ok(Math.abs(sync.offsetSec() - 0.9) < 1e-9, 'offset = 0.9 (tolerancia de punto flotante)');
  assert.strictEqual(sync.count(), 3);
});

test('converge con llegadas con jitter hacia el paquete menos demorado', () => {
  const sync = createClockSync({ windowSec: 10 });
  const trueOffset = 2.0;
  const latencias = [0.32, 0.11, 0.27, 0.09, 0.4, 0.13, 0.36, 0.08, 0.22, 0.06];
  let serverTime = 50;
  latencias.forEach((lat, i) => {
    serverTime += 0.1;
    sync.observe(i + 1, serverTime + trueOffset + lat, serverTime);
  });
  assert.ok(Math.abs(sync.offsetSec() - (trueOffset + 0.06)) < 1e-9, 'mínimo = offset real + la menor latencia');
});

test('la ventana descarta lo viejo', () => {
  const sync = createClockSync({ windowSec: 5 });
  sync.observe(1, 10.0, 9.5); // 0.5
  assert.strictEqual(sync.offsetSec(), 0.5);
  sync.observe(2, 100.0, 98.8); // 1.2; la llegada anterior (10) queda fuera de la ventana
  assert.strictEqual(sync.count(), 1);
  assert.ok(Math.abs(sync.offsetSec() - 1.2) < 1e-9, 'el mínimo viejo ya no cuenta');
});

test('un tick duplicado o reordenado no altera el offset', () => {
  const sync = createClockSync({ windowSec: 30 });
  sync.observe(5, 12, 11); // 1.0
  sync.observe(5, 20, 11); // duplicado: sin efecto
  sync.observe(4, 0, -100); // reordenado: sin efecto (habría dado 100)
  assert.strictEqual(sync.count(), 1);
  assert.strictEqual(sync.offsetSec(), 1.0);
});

test('un bloqueo largo del servidor (sin avance de ticks) no se interpreta como reinicio', () => {
  const sync = createClockSync({ windowSec: 5 });
  sync.observe(1, 10, 9); // 1.0
  // 60 s sin llegadas (12 ventanas): el offset se conserva, sin reiniciar.
  assert.strictEqual(sync.offsetSec(), 1.0);
  sync.observe(2, 70, 69); // el servidor vuelve a avanzar: 1.0
  sync.observe(3, 70.3, 69.2); // 1.1
  assert.strictEqual(sync.offsetSec(), 1.0, 'sigue siendo el mínimo vivo');
  assert.strictEqual(sync.count(), 2, 'la llegada vieja se podó por la ventana');
});

test('reset() es el reinicio explícito (nuevo welcome) y acepta ticks bajos otra vez', () => {
  const sync = createClockSync({ windowSec: 5 });
  sync.observe(100, 200, 199); // 1.0
  sync.reset();
  assert.strictEqual(sync.count(), 0);
  assert.strictEqual(sync.offsetSec(), 0, 'offset al inicio');
  sync.observe(3, 1, 0.2); // tick BAJO: lo acepta tras el reset
  assert.ok(Math.abs(sync.offsetSec() - 0.8) < 1e-9);
});
