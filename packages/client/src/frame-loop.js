// @ts-check
/**
 * Ciclo de frames: por frame se lee la intención (mover, correr, interactuar),
 * se avanza la vista (host local o envío de input a la remota), se dibuja la
 * escena, se mueve el oyente de audio, se pinta el HUD con la config de render
 * vigente (hud.lowRatio, en caliente) y la pista de interacción ("E: beber" /
 * "E: comer" si hay objetivo en rango), y se actualiza el overlay con las
 * estadísticas de red de la vista. El tiempo del frame entra por parámetro
 * (requestAnimationFrame). El estado se lee SOLO de GameView.
 */

import { componentsOf, stageOf, nearestInteractable, formatClock, timeOfDayToClock, statAt } from '../../sim/src/index.js';
import { drawHud } from './hud.js';

/** @typedef {import('./game.js').Game} Game */
/** @typedef {import('./game.js').Session} Session */
/** @typedef {import('./game-view.js').GameView} GameView */
/** @typedef {import('./hud.js').HudPlayer} HudPlayer */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */

/**
 * Estado del jugador para el HUD, con la etapa según el growth. Los MÁXIMOS
 * se calculan del growth actual con las configs (no se replican en snapshots
 * y así local y remoto muestran lo mismo). Sin entidad local aún (remoto sin
 * snapshot) devuelve un HUD vacío.
 * @param {GameView} view
 * @param {() => GameConfigs} getGameConfigs
 * @returns {HudPlayer}
 */
export function hudStateOf(view, getGameConfigs) {
  const player = view.getLocalEntity();
  if (player === null) {
    return {
      health: 0, maxHealth: 0, stamina: 0, maxStamina: 0, hunger: 0, maxHunger: 0,
      thirst: 0, maxThirst: 0, growth: 0, stage: '', isDead: false, isSitting: false,
      species: '', clock: '', phaseName: '', biteCooldownSec: 0,
    };
  }
  const c = componentsOf(view.getWorld());
  const cfgs = getGameConfigs();
  const sp = cfgs.species ? cfgs.species[c.speciesName[player]] : undefined;
  const curves = cfgs.curves ? cfgs.curves.curves : {};
  const g = c.growth[player];
  const dn = cfgs.daynight;
  const light = view.getDaylight();
  return {
    health: c.health[player], maxHealth: sp ? statAt(sp.stats.health, g, curves) : 0,
    stamina: c.stamina[player], maxStamina: sp ? statAt(sp.stats.stamina, g, curves) : 0,
    hunger: c.hunger[player], maxHunger: sp ? statAt(sp.metabolism.hungerCapacity, g, curves) : 0,
    thirst: c.thirst[player], maxThirst: sp ? statAt(sp.metabolism.thirstCapacity, g, curves) : 0,
    growth: g,
    stage: sp ? stageOf(sp.stages, g) : '',
    isDead: c.isDead[player] === 1,
    isSitting: c.isSitting[player] === 1,
    species: c.speciesName[player] ?? '',
    clock: dn && typeof dn.hourAtZero === 'number'
      ? formatClock(timeOfDayToClock(view.getTimeOfDay(), dn.hourAtZero))
      : '',
    phaseName: light ? light.phaseName : '',
    biteCooldownSec: c.biteCooldownRemaining[player],
  };
}

/**
 * Pista de interacción del HUD según el objetivo más cercano en rango.
 * @param {GameView} view
 * @param {() => GameConfigs} getGameConfigs
 * @returns {string}
 */
function hintOf(view, getGameConfigs) {
  const player = view.getLocalEntity();
  const cfgs = getGameConfigs();
  if (player === null || !cfgs.species) return '';
  const c = componentsOf(view.getWorld());
  const sp = cfgs.species[c.speciesName[player]];
  if (!sp) return '';
  const i = player * 2;
  const world = view.getWorld();
  const target = nearestInteractable(
    { x: world.components.pos[i], y: world.components.pos[i + 1] },
    sp.diet,
    cfgs,
    view.getFoodNodes(),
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
    const { stats, scene, input, audio, overlay, hud, view, runtime } = game;
    const intervalMs = ts - stats.lastTs;
    stats.lastTs = ts;
    stats.frameMs = intervalMs;
    view.pushInput(input.readIntent());
    const t0 = performance.now();
    const result = view.advanceFrame(intervalMs / 1000);
    stats.simMs = performance.now() - t0;
    const out = scene.render(session.bundle.renderer, result.alpha);
    audio.setListener(view.getLocalPos(result.alpha));
    drawHud(hud, hudStateOf(view, () => runtime.getConfigs()), runtime.get('render').hud.lowRatio, hintOf(view, () => runtime.getConfigs()), runtime.get('render').bitingHud);
    const s = session.bundle.renderer.getStats();
    overlay.update({
      frameMs: performance.now() - t0,
      simMs: stats.simMs,
      fps: 1000 / Math.max(1, stats.frameMs),
      configErrors: game.runtime.getErrors(),
      renderer: s.renderer,
      sprites: s.sprites,
      drawCalls: s.drawCalls,
      cellsDrawn: out.cellsDrawn,
      timeOfDay: view.getTimeOfDay(),
      net: view.getNetStats(),
      notice: session.bundle.notice,
    });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
