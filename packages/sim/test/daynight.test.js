// @ts-check
/**
 * Reloj de día/noche y muestreo de la luz: avance exacto por dt con vuelta de
 * día, determinismo, dayLengthSec en caliente que conserva la fracción,
 * startTimeOfDay solo al arrancar, valores exactos del muestreo en keyframes
 * y puntos medios (con la vuelta del último al primero), phaseName en los
 * límites exactos y la hora del HUD con relleno de ceros.
 */
import test from 'node:test';
import assert from 'node:assert';
import {
  createDayClock,
  sampleLight,
  timeOfDayToClock,
  formatClock,
  parseHexColor,
} from '../src/daynight.js';

/**
 * @param {number} dayLengthSec
 * @param {number} [startTimeOfDay]
 */
function cfg(dayLengthSec, startTimeOfDay = 0) {
  return {
    daynight: {
      dayLengthSec,
      startTimeOfDay,
      hourAtZero: 6,
      keyframes: [
        { t: 0, name: 'amanecer', color: '#000000', alpha: 0 },
        { t: 0.5, name: 'noche', color: '#020406', alpha: 0.4 },
      ],
    },
  };
}

test('reloj: avance exacto por dt, arranque en startTimeOfDay y vuelta de día', () => {
  const clock = createDayClock(() => cfg(2, 0.3));
  assert.strictEqual(clock.timeOfDay, 0.3, 'arranca en startTimeOfDay');
  clock.tick(0.5);
  assert.strictEqual(clock.timeOfDay, 0.55, 'avanza dt / dayLengthSec');
  const day = createDayClock(() => cfg(2));
  for (let i = 0; i < 3; i += 1) day.tick(0.5);
  assert.strictEqual(day.timeOfDay, 0.75);
  day.tick(0.5);
  assert.strictEqual(day.timeOfDay, 0, 'da la vuelta al pasar de 1');
});

test('reloj: determinismo y dayLengthSec en caliente conserva la fracción', () => {
  const a = createDayClock(() => cfg(4));
  const b = createDayClock(() => cfg(4));
  for (const dt of [0.3, 0.7, 1.1, 0.25]) {
    a.tick(dt);
    b.tick(dt);
  }
  assert.strictEqual(a.timeOfDay, b.timeOfDay, 'misma secuencia de dt, misma hora');
  const configs = cfg(2);
  const clock = createDayClock(() => configs);
  clock.tick(0.5);
  const before = clock.timeOfDay;
  configs.daynight = { ...configs.daynight, dayLengthSec: 4 };
  clock.tick(0.5);
  assert.strictEqual(clock.timeOfDay, before + 0.5 / 4, 'conserva la fracción al cambiar dayLengthSec');
});

test('reloj: startTimeOfDay solo se aplica al arrancar (hot reload no lo mueve)', () => {
  const configs = cfg(2, 0.3);
  const clock = createDayClock(() => configs);
  clock.tick(0.5);
  configs.daynight = { ...configs.daynight, startTimeOfDay: 0.9 };
  assert.strictEqual(clock.timeOfDay, 0.55, 'el reloj no salta');
});

test('muestreo: valores exactos en keyframes, puntos medios y la vuelta', () => {
  const keys = cfg(2).daynight.keyframes;
  assert.deepStrictEqual(sampleLight(0, keys), { color: '#000000', alpha: 0, phaseName: 'amanecer' });
  assert.deepStrictEqual(sampleLight(0.5, keys), { color: '#020406', alpha: 0.4, phaseName: 'noche' });
  assert.deepStrictEqual(sampleLight(0.25, keys), { color: '#010203', alpha: 0.2, phaseName: 'amanecer' });
  assert.deepStrictEqual(sampleLight(0.75, keys), { color: '#010203', alpha: 0.2, phaseName: 'noche' }, 'vuelta del último al primero');
});

test('muestreo: phaseName en los límites exactos', () => {
  const keys = cfg(2).daynight.keyframes;
  assert.strictEqual(sampleLight(0, keys)?.phaseName, 'amanecer', 'en t = 0');
  assert.strictEqual(sampleLight(0.5, keys)?.phaseName, 'noche', 'en el t del keyframe, el que empezó');
  assert.strictEqual(sampleLight(0.9999, keys)?.phaseName, 'noche', 'antes de la vuelta');
  assert.strictEqual(sampleLight(0.5 - 1e-9, keys)?.phaseName, 'amanecer', 'justo antes del límite');
});

test('hora del HUD: hourAtZero 6 con 0, 0.25 y 0.5, y vuelta de 24', () => {
  assert.deepStrictEqual(timeOfDayToClock(0, 6), { hours: 6, minutes: 0 });
  assert.deepStrictEqual(timeOfDayToClock(0.25, 6), { hours: 12, minutes: 0 });
  assert.deepStrictEqual(timeOfDayToClock(0.5, 6), { hours: 18, minutes: 0 });
  assert.deepStrictEqual(timeOfDayToClock(1 / 48, 6), { hours: 6, minutes: 30 }, 'media hora');
  assert.deepStrictEqual(timeOfDayToClock(0.5, 23), { hours: 11, minutes: 0 }, '23 + 12 da la vuelta');
});

test('hora del HUD con relleno de ceros: "06:05" y el límite de 24 h como "00:00"', () => {
  assert.strictEqual(formatClock({ hours: 6, minutes: 5 }), '06:05');
  assert.strictEqual(formatClock(timeOfDayToClock(5 / 1440, 6)), '06:05', '5 minutos exactos');
  assert.strictEqual(formatClock(timeOfDayToClock(0, 24)), '00:00', 'el límite de las 24 h');
  assert.strictEqual(formatClock(timeOfDayToClock(0.25, 18)), '00:00', '18 + 6 da la vuelta');
});

test('parseHexColor: #rrggbb a canales 0..255 y hex inválido → null', () => {
  assert.deepStrictEqual(parseHexColor('#010203'), [1, 2, 3]);
  assert.strictEqual(parseHexColor('rojo'), null);
  assert.strictEqual(parseHexColor('#0102'), null);
});
