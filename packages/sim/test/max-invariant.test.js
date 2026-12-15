// @ts-check
/**
 * Invariante de máximos: tras CADA tick, salud, stamina, hambre y sed quedan
 * <= su máximo para el growth actual (y los máximos componentes no quedan
 * desfasados del growth). Antes del fix, la cura sentada al tope de un máximo
 * seguido del reescalado proporcional (rescaleOne) dejaba la salud ~0.08 por
 * ENCIMA del máximo por redondeo f32. Cubre fixtures y data/ real.
 */
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { statAt, createGameHost, loadGameConfigs, componentsOf } from '../src/index.js';
import { validGameConfigs } from './config-fixtures.js';

/** @typedef {import('../src/curves.js').GameConfigs} GameConfigs */

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/**
 * Comprueba el invariante en todas las entidades vivas: cada valor <= su
 * máximo (componente f32) y cada máximo <= el máximo del growth actual.
 * @param {import('../../core/src/types.js').World} world
 * @param {GameConfigs} cfgs
 * @param {string} label
 */
function assertMaxInvariant(world, cfgs, label) {
  const c = componentsOf(world);
  const curves = cfgs.curves ? cfgs.curves.curves : {};
  for (let id = 0; id < world.capacity; id += 1) {
    if (world.alive[id] !== 1) continue;
    const sp = cfgs.species ? cfgs.species[c.speciesName[id]] : undefined;
    if (!sp) continue;
    const g = c.growth[id];
    const checks = [
      ['health', c.health[id], c.maxHealth[id], statAt(sp.stats.health, g, curves)],
      ['stamina', c.stamina[id], c.maxStamina[id], statAt(sp.stats.stamina, g, curves)],
      ['hunger', c.hunger[id], c.maxHunger[id], statAt(sp.metabolism.hungerCapacity, g, curves)],
      ['thirst', c.thirst[id], c.maxThirst[id], statAt(sp.metabolism.thirstCapacity, g, curves)],
    ];
    for (const [name, value, max, fresh] of checks) {
      assert.ok(value <= max, `${label} e${id} ${name} ${value} <= máximo ${max}`);
      assert.ok(max <= Math.fround(fresh), `${label} e${id} máximo de ${name} ${max} <= máximo del growth actual ${fresh}`);
    }
  }
}

/**
 * Escenario: uno sentado (cura al tope + growth) y uno corriendo (stamina al
 * mínimo), durante 300 ticks de 1/20 s con máximos que crecen con el growth.
 * @param {() => GameConfigs} getGameConfigs
 * @param {string} label
 */
function runScenario(getGameConfigs, label) {
  const cfgs = getGameConfigs();
  const host = createGameHost({ getGameConfigs });
  host.addPlayer('A');
  host.addPlayer('B');
  host.setInput('A', { x: 1, y: 0, run: true });
  host.setInput('B', { sitToggle: true });
  const dt = 1 / cfgs.sim.tickHz;
  for (let tick = 0; tick < 300; tick += 1) {
    host.advance(dt);
    assertMaxInvariant(host.getWorld(), cfgs, `${label} tick ${tick}`);
  }
  const c = componentsOf(host.getWorld());
  assert.strictEqual(c.isSitting[1], 1, `${label}: B sigue sentado`);
  assert.ok(c.growth[1] > 0, `${label}: B creció`);
}

/** Config con sitting habilitado y growth que mueve los máximos (f32 real). */
function fixtureConfigs() {
  const cfgs = /** @type {GameConfigs} */ (validGameConfigs());
  cfgs.metabolism.sitting = {
    healFractionPerSec: 0.2,
    staminaRegenPerSec: 12,
    healRequiresFed: false,
  };
  cfgs.species.carn.growth.timeToAdultSec = 60;
  cfgs.species.herb.growth.timeToAdultSec = 60;
  return cfgs;
}

test('el invariante de máximos se cumple tras cada tick (fixtures)', () => {
  runScenario(fixtureConfigs, 'fixture');
});

test('el invariante de máximos se cumple tras cada tick (data/ real)', () => {
  const { configs } = loadGameConfigs({ readFile: (rel) => readFileSync(path.join(root, rel), 'utf8') });
  runScenario(() => configs, 'data real');
});
