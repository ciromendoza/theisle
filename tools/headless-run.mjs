#!/usr/bin/env node
// @ts-check
/**
 * Verificación headless de M7a (sin navegador): carga data/ del disco con
 * fs (node:fs, node:path) vía el pipeline de sim (config-load), crea un host
 * con DOS jugadores e intenciones programadas —A camina al agua y bebe, B
 * corre y luego se sienta—, avanza 30 s simulados y verifica el resultado
 * con aserciones explícitas. Corre la simulación DOS veces con las mismas
 * entradas y exige estados finales idénticos (determinismo). Imprime un
 * resumen y el veredicto; el código de salida es distinto de cero si alguna
 * aserción falla. Sin dependencias.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadGameConfigs,
  createGameHost,
  statsAt,
  timeOfDayToClock,
  formatClock,
} from '../packages/sim/src/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readFile = (/** @type {string} */ relPath) => readFileSync(path.join(ROOT, relPath), 'utf8');

/** Parámetros del escenario (tiempo de verificación, no de juego). */
const TOTAL_SEC = 30;
const RUN_SEC = 4;
const SIT_SEC = 5;

/**
 * Escenario derivado de data/: dirección y tiempo de caminata hacia el agua.
 * @param {any} configs
 */
function scenarioOf(configs) {
  const sp = configs.species[configs.entity.species];
  const s0 = statsAt(sp, configs.entity.startGrowth, configs.curves.curves);
  const [sx, sy] = configs.world.spawn.posM;
  const [wx, wy] = configs.world.waterPoints[0].posM;
  const dist = Math.hypot(wx - sx, wy - sy);
  return { walkSec: dist / s0.speedWalk, dirX: (wx - sx) / dist, dirY: (wy - sy) / dist };
}

/**
 * Simula el escenario con intenciones programadas y muestrea para las
 * aserciones.
 * @param {any} host
 * @param {any} c
 * @param {number} dt
 * @param {{ walkSec: number, dirX: number, dirY: number }} sc
 */
function simulate(host, c, dt, sc) {
  /** @type {Array<{ atSec: number, id: string, intent: any }>} */
  const schedule = [
    { atSec: 0, id: 'A', intent: { x: sc.dirX, y: sc.dirY, interact: true } },
    { atSec: sc.walkSec, id: 'A', intent: { x: 0, y: 0, interact: true } },
    { atSec: 0, id: 'B', intent: { x: 1, y: 0, run: true } },
    { atSec: RUN_SEC, id: 'B', intent: { x: 0, y: 0 } },
    { atSec: SIT_SEC, id: 'B', intent: { sitToggle: true } },
  ];
  const steps = Math.round(TOTAL_SEC / dt);
  let next = 0;
  let thirstBeforeDrink = c.thirst[0];
  let staminaAtSit = c.stamina[1];
  let sawDrinking = false;
  for (let step = 0; step < steps; step += 1) {
    const tSec = step * dt;
    while (next < schedule.length && schedule[next].atSec <= tSec) {
      const ev = schedule[next];
      host.setInput(ev.id, ev.intent);
      if (ev.id === 'A' && ev.intent.x === 0) thirstBeforeDrink = c.thirst[0];
      if (ev.id === 'B' && ev.intent.sitToggle) staminaAtSit = c.stamina[1];
      next += 1;
    }
    host.advance(dt);
    if (c.isInteracting[0] === 1) sawDrinking = true;
  }
  return {
    thirstBeforeDrink,
    staminaAtSit,
    sawDrinking,
    aThirst: c.thirst[0],
    aMaxThirst: c.maxThirst[0],
    bSitting: c.isSitting[1] === 1,
    bHealth: c.health[1],
    bMaxHealth: c.maxHealth[1],
    bStamina: c.stamina[1],
    bMaxStamina: c.maxStamina[1],
  };
}

/**
 * Una corrida del escenario: devuelve el snapshot final y las muestras que
 * verifican las aserciones.
 */
function runOnce() {
  const { configs } = loadGameConfigs({ readFile });
  const host = createGameHost({ getGameConfigs: () => configs });
  host.addPlayer('A');
  host.addPlayer('B');
  const dt = 1 / configs.sim.tickHz;
  const checks = simulate(host, host.getWorld().components, dt, scenarioOf(configs));
  return { snap: host.snapshot(), checks, hourAtZero: configs.daynight.hourAtZero };
}

/**
 * @param {ReturnType<typeof runOnce>} result
 */
function printSummary(result) {
  const { snap, checks } = result;
  console.log(`tick: ${snap.tick}  timeOfDay: ${snap.timeOfDay.toFixed(3)}`);
  for (const p of snap.players) {
    const extra = p.id === 'A'
      ? `sed ${checks.aThirst.toFixed(2)}/${checks.aMaxThirst.toFixed(2)} (antes de beber: ${checks.thirstBeforeDrink.toFixed(2)})`
      : `sentado=${checks.bSitting} salud ${checks.bHealth.toFixed(2)}/${checks.bMaxHealth.toFixed(2)} stamina ${checks.bStamina.toFixed(2)}/${checks.bMaxStamina.toFixed(2)} (al sentarse: ${checks.staminaAtSit.toFixed(2)})`;
    console.log(`  ${p.id} [${p.species}] pos (${p.pos[0].toFixed(2)}, ${p.pos[1].toFixed(2)}) ${extra}`);
  }
  console.log(`  nodos: ${snap.foodNodes.map((n) => `${n.id}=${n.remaining}`).join(' ')}`);
  console.log(`hora: ${formatClock(timeOfDayToClock(snap.timeOfDay, result.hourAtZero))}`);
}

/** Corrida principal: escenario, aserciones y determinismo. */
function main() {
  /** @type {string[]} */
  const failures = [];
  /** @type {(ok: boolean, label: string) => void} */
  const check = (ok, label) => {
    if (!ok) failures.push(label);
    console.log(`${ok ? 'ok  ' : 'FALLA'} ${label}`);
  };
  console.log('== corrida 1 ==');
  const first = runOnce();
  printSummary(first);
  const k = first.checks;
  // El tope de la cura sentada y el reescala proporcional de máximos
  // (metabolismo) difieren en un tick de crecimiento por redondeo f32
  // (artefacto preexistente de M5a): se compara al máximo con tolerancia.
  const nearMax = (/** @type {number} */ v, /** @type {number} */ m) => v >= m * 0.999 && v <= m * 1.001;
  check(k.sawDrinking, 'A bebió del agua en algún paso');
  check(k.aThirst > k.thirstBeforeDrink, `A termina con la sed más alta que antes de beber (${k.aThirst.toFixed(2)} > ${k.thirstBeforeDrink.toFixed(2)})`);
  check(k.bSitting, 'B termina sentado');
  check(nearMax(k.bHealth, k.bMaxHealth), `B termina con la salud al máximo (${k.bHealth.toFixed(2)}/${k.bMaxHealth.toFixed(2)})`);
  check(k.bStamina > k.staminaAtSit, `B regeneró stamina al sentarse (${k.bStamina.toFixed(2)} > ${k.staminaAtSit.toFixed(2)})`);
  check(nearMax(k.bStamina, k.bMaxStamina), `B termina con la stamina al máximo (${k.bStamina.toFixed(2)}/${k.bMaxStamina.toFixed(2)})`);
  console.log('== corrida 2 (mismas entradas) ==');
  const second = runOnce();
  const same = JSON.stringify(first.snap) === JSON.stringify(second.snap);
  check(same, 'determinismo: dos corridas con las mismas entradas => estados finales idénticos');
  console.log('== veredicto ==');
  if (failures.length > 0) {
    console.log(`FALLA (${failures.length} aserción/as):`);
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
  console.log('OK: verificación headless superada (6/6 aserciones + determinismo)');
}

main();
