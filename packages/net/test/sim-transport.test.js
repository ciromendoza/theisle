// @ts-check
/**
 * Simulador de red: con RNG sembrado la misma configuración da la misma
 * secuencia; en modo ordered (DEFAULT, como ws sobre TCP) no pierde ni
 * reordena y la "pérdida" es una pausa de stall que retrasa ese mensaje y los
 * siguientes (head-of-line); en modo unreliable (estrés conservador)
 * descarta y puede reordenar. Los DOS sentidos se decoran, con reloj y
 * scheduler VIRTUALES (deterministas).
 */
import test from 'node:test';
import assert from 'node:assert';
import { wrapSimTransport } from '../src/sim-transport.js';

/** Reproductor virtual: reloj manual y entregas ordenadas por instante. */
function virtualNet() {
  /** @type {Array<{ at: number, fn: () => void }>} */
  const scheduled = [];
  let now = 0;
  return {
    now: () => now,
    schedule(/** @type {() => void} */ fn, /** @type {number} */ delaySec) {
      scheduled.push({ at: now + Math.max(0, delaySec), fn });
    },
    /** Avanza el tiempo y ejecuta lo que vence (en orden de instante). */
    run(/** @type {number} */ sec) {
      const until = now + sec;
      for (;;) {
        const due = scheduled
          .filter((s) => s.at <= until)
          .sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        scheduled.splice(scheduled.indexOf(due), 1);
        now = due.at;
        due.fn();
      }
      now = until;
    },
  };
}

/**
 * Un transporte decorado con observación de AMBOS sentidos:
 * `delivered` = lo que sale hacia el socket (decorado) y `received` = lo que
 * llega de él (decorado); `emitIn` inyecta lo que llega del socket.
 * @param {any} vnet
 * @param {Record<string, any>} options
 */
function channel(vnet, options) {
  /** @type {string[]} */
  const delivered = [];
  /** @type {string[]} */
  const received = [];
  /** @type {(text: string) => void} */
  let socketIn = () => {};
  const transport = {
    send(/** @type {string} */ text) {
      delivered.push(text);
    },
    onMessage(/** @type {(text: string) => void} */ handler) {
      socketIn = handler;
    },
    close() {},
  };
  const sim = wrapSimTransport({
    transport,
    now: vnet.now,
    schedule: vnet.schedule,
    ...options,
  });
  sim.onMessage((text) => received.push(text));
  return { sim, delivered, received, emitIn: (/** @type {string} */ text) => socketIn(text) };
}

test('ordered (default): salida y entrada en orden, sin pérdidas', () => {
  const vnet = virtualNet();
  const c = channel(vnet, {
    mode: 'ordered', lagSec: 0.1, jitterSec: 0.05, lossProb: 1, stallSec: 0.2, seed: 7,
  });
  c.sim.send('a');
  c.sim.send('b');
  c.emitIn('x');
  c.emitIn('y');
  vnet.run(1);
  assert.deepStrictEqual(c.delivered, ['a', 'b'], 'salida en orden de envío');
  assert.deepStrictEqual(c.received, ['x', 'y'], 'entrada en orden de llegada');
  assert.strictEqual(c.delivered.length, 2, 'con lossProb=1 NADA se pierde');
});

test('ordered: la "pérdida" es una pausa de stall con head-of-line', () => {
  const vnet = virtualNet();
  const c = channel(vnet, {
    mode: 'ordered', lagSec: 0, jitterSec: 0, lossProb: 1, stallSec: 0.5, seed: 3,
  });
  c.sim.send('a'); // pausa: se entrega en 0.5
  vnet.run(0.1);
  assert.deepStrictEqual(c.delivered, [], 'nada llega durante la pausa');
  c.sim.send('b'); // espera a que 'a' salga de la pausa (head-of-line) + su pausa
  vnet.run(0.3); // t=0.4
  assert.deepStrictEqual(c.delivered, [], 'b espera detrás de a (head-of-line)');
  vnet.run(0.15); // t=0.55: la pausa de 'a' venció en 0.5
  assert.deepStrictEqual(c.delivered, ['a'], 'a sale primero');
  vnet.run(0.6); // t=1.15: b sale en 1.0 (0.5 de espera + su pausa)
  assert.deepStrictEqual(c.delivered, ['a', 'b'], 'en orden, sin pérdidas');
});

test('unreliable: descarta con lossProb y el jitter puede reordenar', () => {
  const vnet = virtualNet();
  const c = channel(vnet, {
    mode: 'unreliable', lagSec: 0.1, jitterSec: 0.3, lossProb: 0.5, seed: 11,
  });
  const sent = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  for (const m of sent) c.sim.send(m);
  vnet.run(2);
  assert.ok(c.delivered.length < sent.length, 'hubo descartes');
  assert.ok(c.delivered.length > 0, 'llegó algo');
  assert.strictEqual(new Set(c.delivered).size, c.delivered.length, 'sin duplicados');
  for (const m of c.delivered) assert.ok(sent.includes(m), `solo enviados: ${m}`);
});

test('con RNG sembrado la misma configuración da la MISMA secuencia', () => {
  const run = () => {
    const vnet = virtualNet();
    const c = channel(vnet, {
      mode: 'unreliable', lagSec: 0.1, jitterSec: 0.3, lossProb: 0.5, seed: 42,
    });
    for (let i = 0; i < 12; i += 1) {
      c.sim.send(`s${i}`);
      c.emitIn(`r${i}`);
    }
    vnet.run(2);
    return { out: [...c.delivered], in: [...c.received] };
  };
  assert.deepStrictEqual(run(), run(), 'determinista en ambos sentidos');
});

test('ambos sentidos se decoran con latencia', () => {
  const vnet = virtualNet();
  const c = channel(vnet, {
    mode: 'ordered', lagSec: 0.1, jitterSec: 0, lossProb: 0, seed: 5,
  });
  c.sim.send('snapshot');
  c.emitIn('input');
  assert.deepStrictEqual(c.delivered, [], 'la salida también espera la latencia');
  assert.deepStrictEqual(c.received, [], 'la entrada espera la latencia');
  vnet.run(0.5);
  assert.deepStrictEqual(c.delivered, ['snapshot'], 'ida decorada');
  assert.deepStrictEqual(c.received, ['input'], 'vuelta decorada');
});

test('close descarta las entregas pendientes en ambos sentidos', () => {
  const vnet = virtualNet();
  const c = channel(vnet, {
    mode: 'ordered', lagSec: 0.1, jitterSec: 0, lossProb: 0, seed: 9,
  });
  c.sim.send('a');
  c.emitIn('x');
  c.sim.close();
  vnet.run(1);
  assert.deepStrictEqual(c.delivered, [], 'nada sale tras cerrar');
  assert.deepStrictEqual(c.received, [], 'nada entra tras cerrar');
});
