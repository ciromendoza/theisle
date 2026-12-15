// @ts-check
/**
 * Reglas semánticas del sentado y su escala de dibujo: healFractionPerSec y
 * staminaRegenPerSec >= 0, multiplicadores de la actividad sit > 0 y
 * render.json -> sittingScale en (0, 1]. Cada rechazo con archivo y ruta.
 */
import test from 'node:test';
import assert from 'node:assert';
import { checkGameConfig } from '../src/config-rules.js';

/**
 * @param {ReturnType<typeof checkGameConfig>} result
 * @param {string} file
 * @param {string} path
 */
function assertReject(result, file, path) {
  assert.strictEqual(result.ok, false);
  const err = result.errors.find((e) => e.file === file && e.path === path);
  assert.ok(err, `falta error ${file} -> ${path}, hay: ${JSON.stringify(result.errors)}`);
  assert.ok(err.message.length > 0);
}

/** Config válida de prueba. */
function valid() {
  return {
    metabolism: {
      multipliers: {
        hunger: { rest: 0.6, walk: 1, run: 1.8, sit: 0.6 },
        thirst: { rest: 0.6, walk: 1, run: 1.8, sit: 0.6 },
      },
      sitting: { healFractionPerSec: 0.02, staminaRegenPerSec: 12, healRequiresFed: true },
      stamina: { runDrainPerSec: 12, regenPerSecRest: 8, regenPerSecWalk: 4, runResumeRatio: 0.25 },
    },
    render: { sittingScale: 0.7 },
  };
}

test('la config válida pasa', () => {
  const result = checkGameConfig(valid());
  assert.strictEqual(result.ok, true, JSON.stringify(result.errors));
});

test('rechaza healFractionPerSec y staminaRegenPerSec negativos con archivo y ruta', () => {
  const cfg = valid();
  cfg.metabolism.sitting.healFractionPerSec = -0.01;
  assertReject(checkGameConfig(cfg), 'metabolism.json', 'sitting.healFractionPerSec');
  const cfg2 = valid();
  cfg2.metabolism.sitting.staminaRegenPerSec = -1;
  assertReject(checkGameConfig(cfg2), 'metabolism.json', 'sitting.staminaRegenPerSec');
});

test('rechaza multiplicadores de la actividad sit no positivos con archivo y ruta', () => {
  const cfg = valid();
  cfg.metabolism.multipliers.hunger.sit = 0;
  assertReject(checkGameConfig(cfg), 'metabolism.json', 'multipliers.hunger.sit');
  const cfg2 = valid();
  cfg2.metabolism.multipliers.thirst.sit = -0.5;
  assertReject(checkGameConfig(cfg2), 'metabolism.json', 'multipliers.thirst.sit');
});

test('rechaza sittingScale fuera de (0, 1] con archivo y ruta', () => {
  const cfg = valid();
  cfg.render.sittingScale = 0;
  assertReject(checkGameConfig(cfg), 'render.json', 'sittingScale');
  const cfg2 = valid();
  cfg2.render.sittingScale = 1.2;
  assertReject(checkGameConfig(cfg2), 'render.json', 'sittingScale');
});
