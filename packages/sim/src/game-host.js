// @ts-check
/**
 * Host de juego headless: N jugadores, tiempo SIEMPRE por parámetro y un
 * solo estado compartido por host (nodos de comida, reloj de día/noche y
 * grilla de terreno). Ejecuta el orden de tick del juego (interacción →
 * sentado → mordida → movimiento → metabolismo → crecimiento → reloj) con el
 * loop de paso fijo existente. Sin DOM, sin relojes y sin red: un servidor
 * Node lo ejecuta tal cual y el cliente de un jugador lo usa en proceso. No
 * hay colisión dino contra dino. La resolución de nodos en disputa es por id
 * de ENTIDAD (no por orden de alta): cada sistema itera las entidades vivas
 * en orden ascendente de id.
 */

import { createWorld } from '../../core/src/index.js';
import { createFixedStepLoop } from './fixed-step-loop.js';
import { createInteractSystem } from './interact.js';
import { createSitSystem, markSitToggle } from './sit.js';
import { createBiteSystem, markBite } from './bite.js';
import { createMovementSystem } from './movement.js';
import { createMetabolismSystem } from './metabolism.js';
import { createGrowthSystem } from './growth.js';
import { createFoodNodes, syncFoodNodes } from './food-nodes.js';
import { createTerrainState } from './terrain-grid.js';
import { createDayClock } from './daynight.js';
import { createSpeciesRegistry, componentsOf, spawnDino } from './components.js';
import { snapshotOf } from './snapshot.js';

/** @typedef {import('./curves.js').GameConfigs} GameConfigs */
/** @typedef {import('./snapshot.js').GameSnapshot} GameSnapshot */

/**
 * @typedef {Object} PlayerInput
 * @property {number} [x] Intención horizontal.
 * @property {number} [y] Intención vertical.
 * @property {boolean} [run]
 * @property {boolean} [interact]
 * @property {boolean} [sitToggle] Evento: alterna el sentado una vez.
 * @property {boolean} [bite] Evento: muerde una vez (solo cuenta `true`).
 */

/**
 * @typedef {Object} GameHost
 * @property {(id: string, options?: { species?: string }) => number} addPlayer
 *   Alta de jugador; devuelve el id de entidad (especie de entity.json salvo
 *   que las opciones indiquen otra).
 * @property {(id: string) => void} removePlayer
 * @property {(id: string, intent: PlayerInput) => void} setInput
 * @property {(elapsedSec: number) => { steps: number, alpha: number }} advance
 * @property {() => import('../../core/src/types.js').World} getWorld
 * @property {() => number} getTick Tick actual del host (M5b1: ticks del destello).
 * @property {() => GameSnapshot} snapshot
 * @property {import('./food-nodes.js').FoodNodes} foodNodes Estado compartido.
 * @property {{ timeOfDay: number, tick: (dt: number) => void }} dayClock Estado compartido.
 * @property {() => import('./terrain-grid.js').TerrainGrid | null} getGrid Estado compartido.
 * @property {(fn: ((dt: number) => void) | null) => void} setBeforeStep
 *   Gancho que corre antes de cada paso fijo (una entrada por paso).
 */

/**
 * Eje saneado: numérico finito en [-1, 1]; cualquier otra cosa es 0.
 * @param {any} value
 * @returns {number}
 */
function sanitizeAxis(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(-1, Math.min(1, value))
    : 0;
}

/**
 * Intención saneada para la simulación: ejes en [-1, 1] con longitud máxima
 * 1 y flags solo si son exactamente true (más adelante llegará de la red).
 * @param {PlayerInput} raw
 * @returns {{ x: number, y: number, run: boolean, interact: boolean, sitToggle: boolean, bite: boolean }}
 */
export function sanitizeIntent(raw) {
  const x = sanitizeAxis(raw ? raw.x : 0);
  const y = sanitizeAxis(raw ? raw.y : 0);
  const len = Math.hypot(x, y);
  const scale = len > 1 ? 1 / len : 1;
  return {
    x: x * scale,
    y: y * scale,
    run: raw ? raw.run === true : false,
    interact: raw ? raw.interact === true : false,
    sitToggle: raw ? raw.sitToggle === true : false,
    bite: raw ? raw.bite === true : false,
  };
}

/**
 * Sistemas de sim y su orden por tick, como un paso `(dt)` que cierra sobre
 * el mundo (el loop de paso fijo llama `step(dt)`). `beforeStep` corre ANTES
 * del paso (la cola de entradas del servidor entrega una entrada por paso).
 * Orden: interacción → sentado → mordida → movimiento → metabolismo →
 * crecimiento → reloj. `state.tick` se incrementa al CERRAR el paso, así que
 * el tick del paso en curso (que registra el daño de la mordida) es
 * `state.tick + 1` — el mismo número que reportará el snapshot de ese paso.
 * @param {import('../../core/src/types.js').World} world
 * @param {() => GameConfigs} getGameConfigs
 * @param {import('./food-nodes.js').FoodNodes} foodNodes
 * @param {() => import('./terrain-grid.js').TerrainGrid | null} getGrid
 * @param {{ timeOfDay: number, tick: (dt: number) => void }} dayClock
 * @param {{ tick: number }} state Contador de tick del host.
 * @param {{ beforeStep: ((dt: number) => void) | null }} hooks Gancho mutable
 *   previo a cada paso fijo (la cola de entradas del servidor).
 * @returns {(dt: number) => void}
 */
function createTickStep(world, getGameConfigs, foodNodes, getGrid, dayClock, state, hooks) {
  const interact = createInteractSystem(getGameConfigs, foodNodes);
  const sit = createSitSystem(getGameConfigs);
  const bite = createBiteSystem(getGameConfigs, () => state.tick + 1);
  const movement = createMovementSystem(getGameConfigs, getGrid);
  const metabolism = createMetabolismSystem(getGameConfigs);
  const growth = createGrowthSystem(getGameConfigs);
  return (dt) => {
    if (hooks.beforeStep) hooks.beforeStep(dt);
    interact(world, dt);
    sit(world, dt);
    bite(world, dt);
    movement(world, dt);
    metabolism(world, dt);
    growth(world, dt);
    dayClock.tick(dt);
    state.tick += 1;
  };
}

/**
 * Spawn de un jugador: especie por defecto de entity.json salvo que se
 * indique otra; posición de aparición de world.json. Resetea todos los
 * componentes de la entidad (también al reutilizar una liberada).
 * @param {import('../../core/src/types.js').World} world
 * @param {import('./components.js').SpeciesRegistry} registry
 * @param {() => GameConfigs} getGameConfigs
 * @param {number} entity
 * @param {string} id
 * @param {string | undefined} speciesName
 */
function spawnPlayer(world, registry, getGameConfigs, entity, id, speciesName) {
  const cfgs = getGameConfigs();
  const name = speciesName ?? cfgs.entity.species;
  spawnDino(world, entity, {
    registry,
    name,
    startGrowth: cfgs.entity.startGrowth,
    species: cfgs.species[name],
    curves: cfgs.curves.curves,
  });
  const [xM, yM] = cfgs.world.spawn.posM;
  const i = entity * 2;
  world.components.pos[i] = xM;
  world.components.pos[i + 1] = yM;
  world.components.posPrev[i] = xM;
  world.components.posPrev[i + 1] = yM;
  const facingDeg = cfgs.world.spawn.facingDeg;
  const facingRad = facingDeg * Math.PI / 180;
  const c = componentsOf(world);
  c.facingX[entity] = Math.cos(facingRad);
  c.facingY[entity] = Math.sin(facingRad);
  c.playerKey[entity] = id;
}

/**
 * @param {Map<string, number>} players
 * @param {string} id
 * @param {string} fn
 * @returns {number}
 */
function entityOf(players, id, fn) {
  const entity = players.get(id);
  if (entity === undefined) throw new Error(`${fn}: jugador desconocido "${id}"`);
  return entity;
}

/**
 * @typedef {Object} HostCtx
 * @property {import('../../core/src/types.js').World} world
 * @property {Map<string, number>} players
 * @property {import('./components.js').SpeciesRegistry} registry
 * @property {() => GameConfigs} getGameConfigs
 * @property {import('./food-nodes.js').FoodNodes} foodNodes
 * @property {{ timeOfDay: number, tick: (dt: number) => void }} dayClock
 * @property {() => import('./terrain-grid.js').TerrainGrid | null} getGrid
 * @property {ReturnType<typeof createFixedStepLoop>} loop
 * @property {{ tick: number }} state
 * @property {{ beforeStep: ((dt: number) => void) | null }} hooks
 */

/**
 * API pública del host sobre el contexto compartido.
 * @param {HostCtx} ctx
 * @returns {GameHost}
 */
function hostApiOf(ctx) {
  const { world, players, state } = ctx;
  return {
    foodNodes: ctx.foodNodes,
    dayClock: ctx.dayClock,
    getGrid: ctx.getGrid,
    getWorld: () => world,
    getTick: () => state.tick,
    addPlayer(id, options = {}) {
      if (players.has(id)) throw new Error(`addPlayer: jugador ya registrado "${id}"`);
      const entity = world.createEntity();
      spawnPlayer(world, ctx.registry, ctx.getGameConfigs, entity, id, options.species);
      players.set(id, entity);
      return entity;
    },
    removePlayer(id) {
      const entity = entityOf(players, id, 'removePlayer');
      world.destroyEntity(entity);
      componentsOf(world).playerKey[entity] = '';
      players.delete(id);
    },
    setInput(id, intent) {
      const entity = entityOf(players, id, 'setInput');
      const s = sanitizeIntent(intent);
      const c = componentsOf(world);
      const i = entity * 2;
      c.intent[i] = s.x;
      c.intent[i + 1] = s.y;
      c.intentRun[entity] = s.run ? 1 : 0;
      c.intentInteract[entity] = s.interact ? 1 : 0;
      if (s.sitToggle) markSitToggle(c, entity);
      if (s.bite) markBite(c, entity);
    },
    advance: (elapsedSec) => ctx.loop.advance(elapsedSec),
    setBeforeStep(fn) {
      ctx.hooks.beforeStep = fn;
    },
    snapshot: () => snapshotOf(world, {
      tick: state.tick, timeOfDay: ctx.dayClock.timeOfDay, foodNodes: ctx.foodNodes,
    }),
  };
}

/**
 * @param {{ getGameConfigs: () => GameConfigs, capacity?: number, beforeStep?: (dt: number) => void }} options
 *   `capacity` por defecto es `net.maxPlayers` (data/net.json); `beforeStep`
 *   es un gancho que corre antes de cada paso fijo (la cola de entradas del
 *   servidor entrega allí una entrada por jugador y por paso).
 * @returns {GameHost}
 */
export function createGameHost({ getGameConfigs, capacity, beforeStep }) {
  const cap = capacity === undefined ? getGameConfigs().net.maxPlayers : capacity;
  const world = createWorld({ capacity: cap });
  const registry = createSpeciesRegistry();
  const foodNodes = createFoodNodes();
  const getGrid = createTerrainState(getGameConfigs);
  const dayClock = createDayClock(getGameConfigs);
  const cfgs0 = getGameConfigs();
  if (cfgs0.world && cfgs0.foods) syncFoodNodes(foodNodes, cfgs0.world, cfgs0.foods);
  /** @type {Map<string, number>} Id externo → id de entidad. */
  const players = new Map();
  const state = { tick: 0 };
  const hooks = { beforeStep: beforeStep ?? null };
  const step = createTickStep(world, getGameConfigs, foodNodes, getGrid, dayClock, state, hooks);
  const loop = createFixedStepLoop({ step, simConfig: () => getGameConfigs().sim });
  return hostApiOf({
    world, players, registry, getGameConfigs, foodNodes, dayClock, getGrid, loop, state, hooks,
  });
}
