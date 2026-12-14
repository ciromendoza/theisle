// @ts-check
/**
 * Ciclo de frames: por frame se lee la intención, avanza el loop fijo de sim,
 * se dibuja la escena, se mueve el oyente de audio, se pinta el HUD con la
 * config de render vigente (hud.lowRatio, en caliente) y se actualiza el
 * overlay. El tiempo del frame entra por parámetro (requestAnimationFrame).
 */

import { componentsOf, stageOf } from '../../sim/src/index.js';
import { drawHud } from './hud.js';

/** @typedef {import('./boot.js').Game} Game */
/** @typedef {import('./boot.js').Session} Session */
/** @typedef {import('./hud.js').HudPlayer} HudPlayer */

/**
 * Estado del jugador para el HUD, con la etapa según el growth.
 * @param {Game} game
 * @returns {HudPlayer}
 */
function hudStateOf(game) {
  const { world, player, runtime } = game;
  const c = componentsOf(world);
  const cfgs = runtime.getConfigs();
  const sp = cfgs.species && cfgs.entity ? cfgs.species[cfgs.entity.species] : undefined;
  return {
    health: c.health[player], maxHealth: c.maxHealth[player],
    stamina: c.stamina[player], maxStamina: c.maxStamina[player],
    hunger: c.hunger[player], maxHunger: c.maxHunger[player],
    thirst: c.thirst[player], maxThirst: c.maxThirst[player],
    growth: c.growth[player],
    stage: sp ? stageOf(sp.stages, c.growth[player]) : '',
    isDead: c.isDead[player] === 1,
  };
}

/**
 * @param {Session} session
 */
export function startFrameLoop(session) {
  const game = session.game;
  /** @param {number} ts */
  function frame(ts) {
    const { stats, loop, scene, input, world, player, audio, overlay, hud } = game;
    const intervalMs = ts - stats.lastTs;
    stats.lastTs = ts;
    stats.frameMs = intervalMs;
    const intent = input.readIntent();
    const c = componentsOf(world);
    c.intent[player * 2] = intent.x;
    c.intent[player * 2 + 1] = intent.y;
    c.intentRun[player] = intent.run ? 1 : 0;
    const t0 = performance.now();
    const result = loop.advance(intervalMs / 1000);
    stats.simMs = performance.now() - t0;
    const listener = scene.render(session.bundle.renderer, result.alpha);
    audio.setListener(listener);
    drawHud(hud, hudStateOf(game), game.runtime.get('render').hud.lowRatio);
    const s = session.bundle.renderer.getStats();
    overlay.update({
      frameMs: performance.now() - t0,
      simMs: stats.simMs,
      fps: 1000 / Math.max(1, stats.frameMs),
      configErrors: game.runtime.getErrors(),
      renderer: s.renderer,
      sprites: s.sprites,
      drawCalls: s.drawCalls,
      notice: session.bundle.notice,
    });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
