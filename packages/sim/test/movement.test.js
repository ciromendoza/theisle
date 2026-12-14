// @ts-check
import test from 'node:test';
import assert from 'node:assert';
import { createWorld } from '../../core/src/index.js';
import { createMovementSystem } from '../src/movement.js';

/**
 * Ejecuta una secuencia fija de pasos y devuelve la posición final.
 * @returns {[number, number]}
 */
function runSequence() {
  const world = createWorld({ capacity: 4 });
  const id = world.createEntity();
  const system = createMovementSystem(() => ({ speedMps: 5 }));
  const { intent, pos } = world.components;
  intent[id * 2] = 0.6;
  intent[id * 2 + 1] = -0.8;
  for (let k = 0; k < 20; k += 1) system(world, 0.05);
  return [pos[id * 2], pos[id * 2 + 1]];
}

test('el movimiento es determinista: misma entrada, mismo resultado', () => {
  assert.deepStrictEqual(runSequence(), runSequence());
});

test('avanza speedMps * dt por paso en la direccion de la intencion', () => {
  const world = createWorld({ capacity: 2 });
  const id = world.createEntity();
  const system = createMovementSystem(() => ({ speedMps: 4 }));
  world.components.intent[id * 2] = 1;
  system(world, 0.5);
  const { pos } = world.components;
  assert.ok(Math.abs(pos[id * 2] - 2) < 1e-6);
  assert.ok(Math.abs(pos[id * 2 + 1]) < 1e-6);
});

test('posPrev guarda la posicion del paso anterior', () => {
  const world = createWorld({ capacity: 2 });
  const id = world.createEntity();
  const system = createMovementSystem(() => ({ speedMps: 1 }));
  world.components.intent[id * 2] = 1;
  system(world, 1);
  system(world, 1);
  const { pos, posPrev } = world.components;
  assert.ok(Math.abs(posPrev[id * 2] - 1) < 1e-6);
  assert.ok(Math.abs(pos[id * 2] - 2) < 1e-6);
});

test('las entidades destruidas no se mueven y las vivas se mueven aparte', () => {
  const world = createWorld({ capacity: 4 });
  const a = world.createEntity();
  const b = world.createEntity();
  world.destroyEntity(b);
  const system = createMovementSystem(() => ({ speedMps: 2 }));
  world.components.intent[a * 2] = 1;
  world.components.intent[b * 2] = 1;
  system(world, 1);
  const { pos } = world.components;
  assert.ok(Math.abs(pos[a * 2] - 2) < 1e-6);
  assert.strictEqual(pos[b * 2], 0);
});
