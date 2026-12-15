// @ts-check
/**
 * Independencia entre jugadores: el sentado, el hambre, la sed y el
 * crecimiento de uno no afectan al otro. Se compara contra un host de
 * control donde nadie hace nada: el jugador ocioso debe quedar idéntico.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createGameHost, componentsOf } from '../src/index.js';
import { validGameConfigs } from './config-fixtures.js';

const DT = 1 / 20;

/**
 * Host con A y B dados de alta.
 * @returns {{ host: ReturnType<typeof createGameHost>, a: number, b: number }}
 */
function twoPlayers() {
  const host = createGameHost({ getGameConfigs: () => validGameConfigs() });
  const a = host.addPlayer('A');
  const b = host.addPlayer('B');
  return { host, a, b };
}

test('el sentado de un jugador no sienta ni altera al otro', () => {
  const { host, a, b } = twoPlayers();
  host.setInput('A', { sitToggle: true });
  host.advance(DT);
  const c = componentsOf(host.getWorld());
  assert.strictEqual(c.isSitting[a], 1);
  assert.strictEqual(c.isSitting[b], 0, 'B no se sienta');
  assert.strictEqual(c.health[b], 10, 'B no lo toca la cura de A');
});

test('el hambre, la sed y el crecimiento de un jugador no afectan al otro (control)', () => {
  const busy = twoPlayers();
  const control = twoPlayers();
  for (let i = 0; i < 200; i += 1) {
    busy.host.setInput('A', { x: 1, y: 0, run: true, interact: true });
    if (i === 50) busy.host.setInput('A', { sitToggle: true, x: 1, y: 0 });
    busy.host.advance(DT);
    control.host.advance(DT);
  }
  const cb = componentsOf(control.host.getWorld());
  const bb = componentsOf(busy.host.getWorld());
  for (const key of /** @type {const} */ (['health', 'stamina', 'hunger', 'thirst', 'growth'])) {
    assert.strictEqual(bb[key][busy.b], cb[key][control.b], `${key} de B`);
  }
  assert.strictEqual(bb.isSitting[busy.b], cb.isSitting[control.b], 'sentado de B');
  assert.ok(bb.hunger[busy.a] < cb.hunger[control.a], 'la actividad de A sí cambia a A');
});
