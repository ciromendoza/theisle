// @ts-check
/**
 * Ciclo de frames: por frame se lee la intención (mover, correr, interactuar),
 * avanza el loop fijo de sim, se dibuja la escena, se mueve el oyente de
 * audio, se pinta el HUD con la config de render vigente (hud.lowRatio, en
 * caliente) y la pista de interacción ("E: beber" / "E: comer" si hay
 * objetivo en rango), y se actualiza el overlay. El tiempo del frame entra por
 * parámetro (requestAnimationFrame).
 */

import { componentsOf, stageOf, nearestInteractable, formatClock, timeOfDayToClock, markSitToggle } from '../../sim/src/index.js';
import { drawHud } from './hud.js';

/** @typedef {import('./game.js').Game} Game */
/** @typedef {import('./game.js').Session} Session */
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
  const dn = cfgs.daynight;
  const light = game.getDaylight();
  return {
    health: c.health[player], maxHealth: c.maxHealth[player],
    stamina: c.stamina[player], maxStamina: c.maxStamina[player],
    hunger: c.hunger[player], maxHunger: c.maxHunger[player],
    thirst: c.thirst[player], maxThirst: c.maxThirst[player],
    growth: c.growth[player],
    stage: sp ? stageOf(sp.stages, c.growth[player]) : '',
    isDead: c.isDead[player] === 1,
    isSitting: c.isSitting[player] === 1,
    species: c.speciesName[player] ?? '',
    clock: dn && typeof dn.hourAtZero === 'number'
      ? formatClock(timeOfDayToClock(game.dayClock.timeOfDay, dn.hourAtZero))
      : '',
    phaseName: light ? light.phaseName : '',
  };
}

/**
 * Pista de interacción del HUD según el objetivo más cercano en rango.
 * @param {Game} game
 * @returns {string}
 */
function hintOf(game) {
  const { world, player, runtime, foodNodes } = game;
  const cfgs = runtime.getConfigs();
  const sp = cfgs.species && cfgs.entity ? cfgs.species[cfgs.entity.species] : undefined;
  if (!sp) return '';
  const i = player * 2;
  const target = nearestInteractable(
    { x: world.components.pos[i], y: world.components.pos[i + 1] },
    sp.diet,
    cfgs,
    foodNodes,
  );
  if (!target) return '';
  return target.kind === 'water' ? 'E: beber' : 'E: comer';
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
    c.intentInteract[player] = intent.interact ? 1 : 0;
    if (intent.sitToggle) markSitToggle(c, player);
    const t0 = performance.now();
    const result = loop.advance(intervalMs / 1000);
    stats.simMs = performance.now() - t0;
    const view = scene.render(session.bundle.renderer, result.alpha);
    audio.setListener(view);
    drawHud(hud, hudStateOf(game), game.runtime.get('render').hud.lowRatio, hintOf(game));
    const s = session.bundle.renderer.getStats();
    overlay.update({
      frameMs: performance.now() - t0,
      simMs: stats.simMs,
      fps: 1000 / Math.max(1, stats.frameMs),
      configErrors: game.runtime.getErrors(),
      renderer: s.renderer,
      sprites: s.sprites,
      drawCalls: s.drawCalls,
      cellsDrawn: view.cellsDrawn,
      timeOfDay: game.dayClock.timeOfDay,
      notice: session.bundle.notice,
    });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
