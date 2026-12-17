// @ts-check
/**
 * Sistema de mordida (M5b1), firma (world, dt): baja el cooldown con dt,
 * actualiza la orientación con la intención de movimiento (normalizada; sin
 * intención se conserva), consume SIEMPRE la marca de mordida (latch: se
 * consume una vez por paso, no se acumula) y muerde cuando el dino está vivo,
 * no sentado, sin cooldown y con stamina suficiente. Un dino sentado descarta
 * la marca sin efecto; morder sin objetivo (en el aire) gasta stamina y arma
 * el cooldown igual.
 *
 * El objetivo es OTRO dino vivo (nunca el propio, nunca uno muerto) cuyo
 * borde esté a no más de rangeM del borde del atacante (círculos de radio
 * sizeM/2) y dentro del cono de ±arcDeg/2 sobre la orientación (los bordes
 * exactos entran): el más cercano de borde a borde, empates por id de entidad
 * menor. Un dino sentado SÍ es objetivo (se levanta al recibir daño).
 *
 * Daño = biteDamage (según el crecimiento del atacante) por un factor de masa
 * = clamp(masaAtacante / masaObjetivo, massFactorMin, massFactorMax). Las
 * mordidas del tick se calculan TODAS con los estados previos (dos pasos:
 * primero las mordidas, después los daños, ambos por id ascendente), así dos
 * dinos que se muerden en el mismo tick se dañan mutuamente con resultado
 * determinista e independiente del orden de setInput. El daño baja la salud
 * sin pasar de cero, registra lastDamagedTick con el tick del paso en curso
 * (el mismo que reportará el snapshot) y cancela el sentado; la muerte la
 * marca el metabolismo después en el mismo tick. Los números viven en
 * data/combat.json y data/species.json. Determinista: sin azar y sin relojes.
 */

import { componentsOf } from './components.js';
import { statsAt } from './curves.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./components.js').DinoComponents} DinoComponents */
/** @typedef {import('../../core/src/types.js').World} World */

/**
 * Marca el evento de mordida (latch: queda pendiente hasta que un paso lo
 * consuma).
 * @param {DinoComponents} c
 * @param {number} id
 */
export function markBite(c, id) {
  c.intentBite[id] = 1;
}

/**
 * Orientación desde la intención de movimiento (se normaliza; sin intención
 * no cambia).
 * @param {DinoComponents} c
 * @param {number} e
 */
function updateFacing(c, e) {
  const x = c.intent[e * 2];
  const y = c.intent[e * 2 + 1];
  if (x === 0 && y === 0) return;
  const len = Math.sqrt(x * x + y * y);
  c.facingX[e] = x / len;
  c.facingY[e] = y / len;
}

/**
 * Stats de mordida por entidad con los valores del INICIO del paso (radio del
 * círculo = sizeM / 2, masa y biteDamage según el crecimiento).
 * @param {World} world
 * @param {DinoComponents} c
 * @param {GameConfigs} cfgs
 * @returns {Array<{ radius: number, mass: number, biteDamage: number } | null>}
 */
function precomputeStats(world, c, cfgs) {
  const out = /** @type {Array<{ radius: number, mass: number, biteDamage: number } | null>} */ ([]);
  for (let e = 0; e < world.capacity; e += 1) {
    if (world.alive[e] !== 1) { out.push(null); continue; }
    const sp = cfgs.species ? cfgs.species[c.speciesName[e]] : undefined;
    if (!sp) { out.push(null); continue; }
    const s = statsAt(sp, c.growth[e], /** @type {any} */ (cfgs.curves).curves);
    out.push({ radius: s.sizeM / 2, mass: s.mass, biteDamage: s.biteDamage });
  }
  return out;
}

/**
 * Objetivo de la mordida: el vivo más cercano de borde a borde dentro del
 * cono y del alcance (bordes exactos incluidos); empates por id menor.
 * @param {World} world
 * @param {DinoComponents} c
 * @param {Array<{ radius: number, mass: number, biteDamage: number } | null>} stats
 * @param {number} attacker
 * @param {{ rangeM: number, arcDeg: number }} bite
 * @returns {number} id de entidad del objetivo, o -1 (mordida al aire).
 */
function pickTarget(world, c, stats, attacker, bite) {
  const a = /** @type {{ radius: number }} */ (stats[attacker]);
  const ax = c.pos[attacker * 2];
  const ay = c.pos[attacker * 2 + 1];
  const halfRad = (bite.arcDeg / 2) * Math.PI / 180;
  let best = -1;
  let bestDist = Infinity;
  for (let t = 0; t < world.capacity; t += 1) {
    if (t === attacker || world.alive[t] !== 1 || c.isDead[t] === 1) continue;
    const b = stats[t];
    if (!b) continue;
    const dx = c.pos[t * 2] - ax;
    const dy = c.pos[t * 2 + 1] - ay;
    const edgeDist = Math.sqrt(dx * dx + dy * dy) - a.radius - b.radius;
    if (!(edgeDist <= bite.rangeM)) continue;
    const cross = c.facingX[attacker] * dy - c.facingY[attacker] * dx;
    const dot = c.facingX[attacker] * dx + c.facingY[attacker] * dy;
    if (!(Math.abs(Math.atan2(cross, dot)) <= halfRad)) continue;
    if (best === -1 || edgeDist < bestDist) {
      best = t;
      bestDist = edgeDist;
    }
  }
  return best;
}

/**
 * Aplica el daño de una mordida: salud sin bajar de cero, tick del daño y
 * cancelación del sentado (la regla "se cancela al moverse o recibir daño").
 * @param {DinoComponents} c
 * @param {number} target
 * @param {number} damage
 * @param {number} tick Tick del paso en curso.
 */
function applyDamage(c, target, damage, tick) {
  c.health[target] = Math.max(0, c.health[target] - damage);
  c.lastDamagedTick[target] = tick;
  c.isSitting[target] = 0;
}

/**
 * Crea el sistema de mordida. `getTick` devuelve el tick del paso EN CURSO
 * (el host cuenta al cerrar el paso, así que es state.tick + 1 allí): el
 * lastDamagedTick coincide con el tick del snapshot que lo incluye.
 * @param {() => GameConfigs} getGameConfigs
 * @param {() => number} getTick
 * @returns {(world: World, dt: number) => void}
 */
export function createBiteSystem(getGameConfigs, getTick) {
  return (world, dt) => {
    const cfgs = getGameConfigs();
    const combat = /** @type {any} */ (cfgs).combat;
    if (!combat || !cfgs.species || !cfgs.curves) return;
    const c = componentsOf(world);
    const stats = precomputeStats(world, c, cfgs);
    const bite = combat.bite;
    /** @type {Array<{ target: number, damage: number }>} */
    const pending = [];
    for (let e = 0; e < world.capacity; e += 1) {
      if (world.alive[e] !== 1) continue;
      c.biteCooldownRemaining[e] = Math.max(0, c.biteCooldownRemaining[e] - dt);
      updateFacing(c, e);
      const pressed = c.intentBite[e] === 1;
      c.intentBite[e] = 0;
      if (!pressed || c.isDead[e] === 1 || c.isSitting[e] === 1) continue;
      if (c.biteCooldownRemaining[e] > 0 || c.stamina[e] < bite.staminaCost) continue;
      c.stamina[e] -= bite.staminaCost;
      c.biteCooldownRemaining[e] = bite.cooldownSec;
      const target = pickTarget(world, c, stats, e, bite);
      if (target === -1) continue;
      const a = /** @type {{ mass: number, biteDamage: number }} */ (stats[e]);
      const b = /** @type {{ mass: number }} */ (stats[target]);
      const factor = Math.min(Math.max(a.mass / b.mass, combat.massFactorMin), combat.massFactorMax);
      pending.push({ target, damage: a.biteDamage * factor });
    }
    const tick = getTick();
    for (const p of pending) applyDamage(c, p.target, p.damage, tick);
  };
}
