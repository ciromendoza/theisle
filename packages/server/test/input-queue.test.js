// @ts-check
/**
 * Cola de entradas: una entrada por paso de simulación, en orden de seq; con
 * la cola vacía repite la última intención SIN eventos (sitToggle no se
 * repite); llena descarta las MÁS VIEJAS; las seq repetidas o menores o
 * iguales que la última consumida se ignoran.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createInputQueue } from '../src/input-queue.js';

test('consume UNA entrada por paso, en orden de seq', () => {
  const q = createInputQueue({ capacity: 5 });
  assert.strictEqual(q.push(1, { x: 1 }), true);
  assert.strictEqual(q.push(2, { x: 2 }), true);
  assert.strictEqual(q.push(3, { x: 3 }), true);
  assert.strictEqual(q.depth(), 3);
  assert.deepStrictEqual(q.consume(), { seq: 1, intent: { x: 1 }, repeat: false });
  assert.deepStrictEqual(q.consume(), { seq: 2, intent: { x: 2 }, repeat: false });
  assert.strictEqual(q.lastConsumedSeq(), 2);
  assert.strictEqual(q.depth(), 1);
  assert.deepStrictEqual(q.consume(), { seq: 3, intent: { x: 3 }, repeat: false });
  assert.strictEqual(q.depth(), 0);
});

test('cola vacía repite la última intención sin eventos', () => {
  const q = createInputQueue({ capacity: 5 });
  q.push(1, { x: 1, y: 0, run: true, interact: true, sitToggle: true });
  assert.strictEqual(q.consume()?.intent.sitToggle, true, 'el evento viaja UNA vez');
  const rep = q.consume();
  assert.ok(rep);
  assert.strictEqual(rep.repeat, true);
  assert.strictEqual(rep.seq, 1, 'la seq repetida es la última consumida');
  assert.strictEqual(rep.intent.sitToggle, false, 'sitToggle NO se repite');
  assert.strictEqual(rep.intent.x, 1);
  assert.strictEqual(rep.intent.run, true, 'run e interact sí persisten');
  assert.strictEqual(rep.intent.interact, true);
});

test('sin nada consumido aún no repite nada', () => {
  const q = createInputQueue({ capacity: 5 });
  assert.strictEqual(q.consume(), null);
});

test('llena descarta las MÁS VIEJAS', () => {
  const q = createInputQueue({ capacity: 3 });
  for (let seq = 1; seq <= 6; seq += 1) q.push(seq, { x: seq });
  assert.strictEqual(q.depth(), 3, 'acotada por capacidad');
  assert.deepStrictEqual(q.consume(), { seq: 4, intent: { x: 4 }, repeat: false });
  assert.deepStrictEqual(q.consume(), { seq: 5, intent: { x: 5 }, repeat: false });
  assert.deepStrictEqual(q.consume(), { seq: 6, intent: { x: 6 }, repeat: false });
});

test('seq repetidas o viejas se ignoran (también fuera de orden)', () => {
  const q = createInputQueue({ capacity: 5 });
  assert.strictEqual(q.push(2, { x: 2 }), true);
  assert.strictEqual(q.push(2, { x: 99 }), false, 'repetida en cola');
  assert.strictEqual(q.push(4, { x: 4 }), true);
  assert.strictEqual(q.push(3, { x: 3 }), true, 'fuera de orden entra en su lugar');
  assert.strictEqual(q.push(1, { x: 1 }), true, '1 > lastConsumed(0) y no está');
  assert.strictEqual(q.depth(), 4);
  // el consumo sigue en orden de seq
  assert.strictEqual(q.consume()?.seq, 1);
  assert.strictEqual(q.consume()?.seq, 2);
  assert.strictEqual(q.consume()?.seq, 3);
  assert.strictEqual(q.push(3, { x: 3 }), false, 'consumida');
  assert.strictEqual(q.push(2, { x: 2 }), false, 'menor que la última consumida');
  assert.strictEqual(q.consume()?.seq, 4);
  assert.strictEqual(q.push(4, { x: 4 }), false, 'consumida');
  assert.strictEqual(q.push(5, { x: 5 }), true);
});
