// @ts-check
/**
 * Contrato de createAudioBus: exige { getAudioConfig } — la función que
 * devuelve la config vigente, el shape que main.js debe pasar — y devuelve la
 * interfaz del bus. Sin AudioContext: se prueba solo la construcción,
 * setListener y refresh con el bus vacío (no tocan el entorno de audio).
 */
import test from 'node:test';
import assert from 'node:assert';
import { createAudioBus } from '../src/audio-bus.js';

/** Config mínima de audio para las pruebas (no se reproduce sonido). */
const config = /** @type {import('../../core/src/types.js').AudioConfig} */ ({
  version: 1,
  listener: { pan: 'equal_power', rolloff: 'inverse', refDistanceM: 4, maxDistanceM: 60 },
  events: {
    beacon: {
      gain: 0.8, audibleRadiusM: 40, fadeStartRatio: 0.6,
      loop: true, posM: [8, 0], toneHz: 220,
    },
  },
});

test('createAudioBus({ getAudioConfig }) devuelve la interfaz del bus', () => {
  let calls = 0;
  const bus = createAudioBus({
    getAudioConfig: () => {
      calls += 1;
      return config;
    },
  });
  for (const method of ['unlock', 'setListener', 'playAt', 'refresh']) {
    assert.strictEqual(typeof bus[method], 'function', method);
  }
  assert.strictEqual(bus.isUnlocked, false);
  bus.setListener({ xM: 1, yM: -2 });
  bus.refresh();
  assert.strictEqual(calls, 1, 'setListener consulta getAudioConfig; refresh sin ctx no');
});

test('createAudioBus sin getAudioConfig falla temprano y con mensaje claro', () => {
  assert.throws(
    () => createAudioBus(/** @type {any} */ (() => config)),
    /getAudioConfig/,
    'una función suelta no es el shape esperado',
  );
  assert.throws(() => createAudioBus(/** @type {any} */ ({})), /getAudioConfig/);
});
