// @ts-check
/**
 * Contrato de createAudioBus: exige { getAudioConfig } — la función que
 * devuelve la config vigente, el shape que main.js debe pasar — y devuelve la
 * interfaz del bus. Solo la construcción, setListener, refresh, onFrame (la
 * bomba de los visores) y la cola pendiente se prueban en Node, con un
 * AudioContext falso para el arranque diferido de voces (sin tocar el
 * entorno de audio real).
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
  for (const method of ['unlock', 'onFrame', 'setListener', 'playAt', 'refresh']) {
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

test('playAt sin unlock queda pendiente y stop() la cancela sin errores', () => {
  const bus = createAudioBus({ getAudioConfig: () => config });
  const voice = bus.playAt('beacon', { xM: 8, yM: 0 });
  assert.strictEqual(typeof voice.stop, 'function');
  assert.strictEqual(bus.isUnlocked, false);
  voice.stop();
});

/** Doble de AudioContext que arranca suspendido y cuenta los arranques. */
function createFakeAudioContext() {
  const ctx = {
    started: 0,
    state: 'suspended',
    destination: {},
    resume() {
      return Promise.resolve().then(() => {
        ctx.state = 'running';
      });
    },
    createOscillator() {
      return {
        frequency: { value: 0 },
        connect(target) {
          return target;
        },
        start() {
          ctx.started += 1;
        },
        stop() {},
      };
    },
    createGain() {
      return { gain: { value: 0 }, connect: (target) => target };
    },
    createStereoPanner() {
      return { pan: { value: 0 }, connect: (target) => target };
    },
  };
  return ctx;
}

test('las voces arrancan recién cuando el contexto queda running', async () => {
  const ctx = createFakeAudioContext();
  Reflect.set(globalThis, 'AudioContext', function AudioContext() {
    return ctx;
  });
  try {
    const bus = createAudioBus({ getAudioConfig: () => config });
    bus.unlock();
    bus.playAt('beacon', { xM: 8, yM: 0 });
    assert.strictEqual(ctx.started, 0, 'nada arranca con el contexto suspendido');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(ctx.started, 1, 'la voz pendiente arranca al quedar running');
  } finally {
    Reflect.deleteProperty(globalThis, 'AudioContext');
  }
});

test('onFrame crea el AudioContext y bombea las voces pendientes', () => {
  const ctx = createFakeAudioContext();
  Reflect.set(globalThis, 'AudioContext', function AudioContext() {
    return ctx;
  });
  try {
    const bus = createAudioBus({ getAudioConfig: () => config });
    bus.onFrame();
    assert.strictEqual(bus.isUnlocked, true, 'onFrame crea el AudioContext');
    const voice = bus.playAt('beacon', { xM: 8, yM: 0 });
    bus.onFrame();
    assert.strictEqual(ctx.started, 0, 'suspendido: la voz sigue pendiente');
    ctx.state = 'running';
    bus.onFrame();
    assert.strictEqual(ctx.started, 1, 'running: onFrame arranca la voz pendiente');
    voice.stop();
    bus.onFrame();
    assert.strictEqual(ctx.started, 1, 'sin pendientes no arranca nada más');
  } finally {
    Reflect.deleteProperty(globalThis, 'AudioContext');
  }
});
