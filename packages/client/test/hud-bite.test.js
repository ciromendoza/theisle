// @ts-check
/**
 * HUD de la mordida (M5b1): la línea hud-bite muestra los textos de
 * bitingHud (render.json) — readyText con la recarga terminada y
 * "cooldownPrefix (X.Xs)" con el tiempo restante — y hudStateOf expone
 * biteCooldownSec desde el mundo.
 */
import test from 'node:test';
import assert from 'node:assert';
import { createHud, drawHud } from '../src/hud.js';
import { hudStateOf } from '../src/frame-loop.js';
import { createGameHost } from '../../sim/src/game-host.js';
import { createLocalGameView } from '../src/game-view.js';
import { validGameConfigs } from '../../sim/test/config-fixtures.js';

const BITING = { readyText: 'mordida lista', cooldownPrefix: 'mordida' };

/** Documento falso: crea los elementos al vuelo por id. */
function fakeDoc() {
  /** @type {Record<string, any>} */
  const els = {};
  return {
    els,
    getElementById(id) {
      if (!els[id]) els[id] = { textContent: '', style: {}, classList: { toggle() {} } };
      return els[id];
    },
  };
}

test('drawHud: lista con recarga 0 y "mordida (X.Xs)" con tiempo restante', () => {
  const doc = fakeDoc();
  const hud = createHud(/** @type {any} */ (doc));
  const base = {
    health: 10, maxHealth: 10, stamina: 30, maxStamina: 30, hunger: 1, maxHunger: 1,
    thirst: 1, maxThirst: 1, growth: 0, stage: 'adulto', isDead: false, isSitting: false,
    species: 'carn', clock: '06:00', phaseName: 'día',
  };
  drawHud(hud, /** @type {any} */ ({ ...base, biteCooldownSec: 0 }), 0.25, '', BITING);
  assert.strictEqual(doc.els['hud-bite'].textContent, 'mordida lista');
  drawHud(hud, /** @type {any} */ ({ ...base, biteCooldownSec: 1.25 }), 0.25, '', BITING);
  assert.strictEqual(doc.els['hud-bite'].textContent, 'mordida (1.3s)', 'tiempo restante con 1 decimal (1.25 → 1.3)');
});

test('hudStateOf: biteCooldownSec sale del mundo (biteCooldownRemaining del local)', () => {
  const cfgs = validGameConfigs();
  const gameHost = createGameHost({ getGameConfigs: () => cfgs });
  const view = createLocalGameView({ getGameConfigs: () => cfgs, gameHost });
  let state = hudStateOf(view, () => cfgs);
  assert.strictEqual(state.biteCooldownSec, 0, 'recién aparecido: lista');
  const entity = /** @type {number} */ (view.getLocalEntity());
  gameHost.getWorld().components.biteCooldownRemaining[entity] = 0.75;
  state = hudStateOf(view, () => cfgs);
  assert.strictEqual(state.biteCooldownSec, 0.75, 'con recarga: el tiempo crudo del mundo');
});
