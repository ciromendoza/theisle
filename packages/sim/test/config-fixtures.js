// @ts-check
/**
 * Fixtures compartidos de config-runtime.test.js (cuerpos de data/ válidos
 * y dobles de fetch/EventSource).
 */
/** Doble de EventSource que registra handlers y respeta close(). */
export function createFakeSource() {
  /** @type {Map<string, Array<(e: any) => void>>} */
  const handlers = new Map();
  return {
    closed: false,
    addEventListener(type, cb) {
      handlers.set(type, [...(handlers.get(type) ?? []), cb]);
    },
    close() {
      this.closed = true;
    },
    emit(type, data) {
      if (this.closed) return;
      for (const cb of handlers.get(type) ?? []) cb({ data });
    },
  };
}

/**
 * fetch falso: esquemas mínimos y configs válidas para las cinco configs.
 * @param {string[]} calls
 */
export function createFakeFetch(calls) {
  /** @type {typeof fetch} */
  const fakeFetch = (input) => {
    calls.push(String(input));
    const url = String(input);
    const body = url.includes('/schema/')
      ? '{"type":"object"}'
      : url.endsWith('data/map.json')
        ? '{"version":1,"cellSizeM":4,"originM":[0,0],"rows":["."]}'
        : url.endsWith('data/daynight.json')
          ? '{"version":1,"dayLengthSec":2,"keyframes":[{"t":0,"name":"a","color":"#000000","alpha":0},{"t":0.5,"name":"b","color":"#ffffff","alpha":0.5}]}'
          : '{"version":1}';
    return Promise.resolve(/** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      status: 200,
      text: async () => body,
    })));
  };
  return fakeFetch;
}

/** Especie válida de prueba. */
export function validSpecies() {
  return {
    diet: 'carnivore',
    stages: [
      { name: 'cria', fromGrowth: 0 },
      { name: 'juvenil', fromGrowth: 0.25 },
      { name: 'adulto', fromGrowth: 0.75 },
    ],
    growth: { timeToAdultSec: 60 },
    stats: {
      health: { min: 10, max: 20 }, stamina: { min: 10, max: 20 },
      speedWalk: { min: 1, max: 2 }, speedRun: { min: 2, max: 4 },
      mass: { min: 1, max: 2 }, sizeM: { min: 1, max: 2 },
      biteDamage: { min: 3, max: 15 },
    },
    metabolism: {
      hungerCapacity: { min: 100, max: 200 }, thirstCapacity: { min: 100, max: 200 },
      hungerDrainPerSec: { min: 2, max: 4 }, thirstDrainPerSec: { min: 2, max: 4 },
    },
    color: '#4fd1c5',
  };
}

/**
 * Cuerpos de data/ válidos por nombre de archivo.
 * @returns {Record<string, any>}
 */
export function validBodies() {
  return {
    entity: { version: 1, species: 'carnivoro_a', startGrowth: 0 },
    species: { version: 1, species: { carnivoro_a: validSpecies() } },
    curves: { version: 1, curves: { linear: [[0, 0], [1, 1]] } },
    metabolism: {
      version: 1,
      multipliers: {
        hunger: { rest: 0.5, walk: 1, run: 2 },
        thirst: { rest: 0.5, walk: 1, run: 2 },
      },
      hungerDamagePerSec: 1,
      thirstDamagePerSec: 1,
      stamina: {
        runDrainPerSec: 10, regenPerSecRest: 4,
        regenPerSecWalk: 2, runResumeRatio: 0.25,
      },
    },
    sim: { version: 1 },
    net: {
      version: 1, host: '127.0.0.1', port: 8081, snapshotHz: 10, maxPlayers: 8,
      maxInputsPerSec: 60, maxMessageBytes: 1024, maxBufferedBytes: 65536,
      joinTimeoutSec: 10, rateViolationLimit: 2,
      maxInputQueue: 5, maxPendingInputs: 40,
      reconcileSmoothSec: 0.15, reconcileSnapDistanceM: 3,
      pingIntervalSec: 1, pingExpireSec: 5,
      interpolationDelaySec: 0.15, snapshotBufferSec: 1.0,
      clockSyncWindowSec: 5, teleportDistanceM: 8,
      rateWindowSec: 1, simStallDefaultMs: 200,
    },
    foods: validFoodsBody(),
    combat: validCombatBody(),
    world: validWorldBody(),
    terrain: validTerrainBody(),
    map: validMapBody(),
    daynight: validDayNightBody(),
    audio: { version: 1 },
    render: { version: 1 },
    atlas: { version: 1 },
  };
}

/** Combat válido de prueba (marcadores de M5b1). */
function validCombatBody() {
  return {
    version: 1,
    bite: { rangeM: 1.0, arcDeg: 90, cooldownSec: 1.0, staminaCost: 15 },
    massFactorMin: 0.5,
    massFactorMax: 2,
  };
}

/** Foods válido de prueba. */
function validFoodsBody() {
  return {
    version: 1,
    foods: {
      fern: {
        diets: ['herbivore'], amount: 6, hungerPerAmount: 12,
        eatPerSec: 2, respawnSec: 20, interactRadiusM: 1.5, color: '#4ade80',
      },
      carcass_test: {
        diets: ['carnivore'], amount: 8, hungerPerAmount: 10,
        eatPerSec: 2, respawnSec: 25, interactRadiusM: 1.5, color: '#b0563f',
      },
    },
  };
}

/** World válido de prueba. */
function validWorldBody() {
  return {
    version: 1,
    spawn: { posM: [0, 0], facingDeg: 0 },
    interaction: { requireStill: true, drinkPerSec: 25 },
    waterPoints: [{ id: 'water_a', posM: [2, 0], interactRadiusM: 2.5, color: '#38bdf8' }],
    foodNodes: [
      { id: 'fern_1', food: 'fern', posM: [4, -6] },
      { id: 'carcass_1', food: 'carcass_test', posM: [-5, 4] },
    ],
  };
}

/** Terrain válido de prueba. */
function validTerrainBody() {
  return {
    version: 1,
    terrains: {
      '.': { name: 'pasto', color: '#4ade80', walkable: true, speedMultiplier: 1 },
      '#': { name: 'roca', color: '#666666', walkable: false, speedMultiplier: 1 },
    },
  };
}

/** Map válido de prueba (8×8, celdas de 4 m, borde de roca). */
function validMapBody() {
  return {
    version: 1,
    cellSizeM: 4,
    originM: [-16, -16],
    rows: ['########', '#......#', '#......#', '#......#', '#......#', '#......#', '#......#', '########'],
  };
}

/** Daynight válido de prueba. */
function validDayNightBody() {
  return {
    version: 1,
    dayLengthSec: 2,
    startTimeOfDay: 0,
    hourAtZero: 6,
    keyframes: [
      { t: 0, name: 'amanecer', color: '#000000', alpha: 0 },
      { t: 0.5, name: 'noche', color: '#ffffff', alpha: 1 },
    ],
  };
}

/**
 * fetch falso con cuerpos por archivo, mutables para simular hot reload.
 * @param {Record<string, any>} bodies
 * @returns {typeof fetch}
 */
export function createDataFetch(bodies) {
  return /** @type {typeof fetch} */ ((input) => {
    const url = String(input);
    const body = url.includes('/schema/')
      ? '{"type":"object"}'
      : JSON.stringify(bodies[url.replace(/^.*data\//, '').replace(/\.json$/, '')] ?? { version: 1 });
    return Promise.resolve(/** @type {Response} */ (/** @type {unknown} */ ({
      ok: true,
      status: 200,
      text: async () => body,
    })));
  });
}

/**
 * Especie válida para tests del host (sin nombre de curva: interpolación
 * directa min..max según growth).
 * @param {string} diet
 * @param {string} color
 */
function hostSpecies(diet, color) {
  return {
    diet,
    stages: [{ name: 'adulto', fromGrowth: 0 }],
    growth: { timeToAdultSec: 60 },
    stats: {
      health: { min: 10, max: 20 }, stamina: { min: 30, max: 30 },
      speedWalk: { min: 2, max: 2 }, speedRun: { min: 4, max: 4 },
      mass: { min: 1, max: 1 }, sizeM: { min: 2, max: 2 },
      biteDamage: { min: 4, max: 12 },
    },
    metabolism: {
      hungerCapacity: { min: 100, max: 100 }, thirstCapacity: { min: 100, max: 100 },
      hungerDrainPerSec: { min: 1, max: 1 }, thirstDrainPerSec: { min: 1, max: 1 },
    },
    color,
  };
}

/** Metabolismo de prueba del host (valores simples para verificar). */
function hostMetabolism() {
  return {
    multipliers: {
      hunger: { rest: 0.5, walk: 1, run: 2, sit: 0.6 },
      thirst: { rest: 0.5, walk: 1, run: 2, sit: 0.6 },
    },
    hungerDamagePerSec: 1,
    thirstDamagePerSec: 1,
    stamina: {
      runDrainPerSec: 12, regenPerSecRest: 8,
      regenPerSecWalk: 4, runResumeRatio: 0.25,
    },
    sitting: { healFractionPerSec: 0.02, staminaRegenPerSec: 12, healRequiresFed: true },
  };
}

/** Mundo de prueba del host: agua y nodos sobre un mapa caminable 6×6. */
function hostWorld() {
  return {
    spawn: { posM: [0, 0], facingDeg: 0 },
    interaction: { requireStill: true, drinkPerSec: 25 },
    waterPoints: [{ id: 'water_a', posM: [2, 0], interactRadiusM: 2.5, color: '#38bdf8' }],
    foodNodes: [
      { id: 'fern_1', food: 'fern', posM: [4, 0] },
      { id: 'meat_1', food: 'meat', posM: [-4, 0] },
    ],
    terrain: {
      '.': { name: 'pasto', color: '#4ade80', walkable: true, speedMultiplier: 1 },
    },
    map: {
      cellSizeM: 4,
      originM: [-12, -12],
      rows: ['......', '......', '......', '......', '......', '......'],
    },
  };
}

/** Comidas de prueba del host. */
function hostFoods() {
  return {
    fern: {
      diets: ['herbivore'], amount: 10, hungerPerAmount: 1,
      eatPerSec: 20, respawnSec: 30, interactRadiusM: 2.5, color: '#4ade80',
    },
    meat: {
      diets: ['carnivore'], amount: 10, hungerPerAmount: 1,
      eatPerSec: 20, respawnSec: 30, interactRadiusM: 2.5, color: '#b0563f',
    },
  };
}

/**
 * Config de juego completa para tests del host: dos especies (carn por
 * defecto en entity.json, herb), agua y nodos de comida sobre un mapa
 * caminable, y valores simples para verificar por cuenta gotas.
 * @returns {import('../src/curves.js').GameConfigs}
 */
export function validGameConfigs() {
  const { terrain, map, ...world } = hostWorld();
  return /** @type {any} */ ({
    entity: { species: 'carn', startGrowth: 0 },
    species: {
      carn: hostSpecies('carnivore', '#d9644a'),
      herb: hostSpecies('herbivore', '#5fa865'),
    },
    curves: { curves: {} },
    metabolism: hostMetabolism(),
    foods: hostFoods(),
    world,
    terrain,
    map,
    daynight: {
      dayLengthSec: 120, startTimeOfDay: 0, hourAtZero: 6,
      keyframes: [
        { t: 0, name: 'a', color: '#000000', alpha: 0 },
        { t: 0.5, name: 'b', color: '#ffffff', alpha: 0.5 },
      ],
    },
    sim: { tickHz: 20, maxStepsPerFrame: 5 },
    render: {
      sittingScale: 0.7,
      facingMarker: { color: '#0b0b0b', radiusFraction: 0.08, offsetFraction: 0.5 },
      hitFlashSec: 0.25,
      hitFlashColor: '#e5484d',
      bitingHud: { readyText: 'mordida lista', cooldownPrefix: 'mordida' },
    },
    combat: {
      bite: { rangeM: 1.0, arcDeg: 90, cooldownSec: 1.0, staminaCost: 15 },
      massFactorMin: 0.5,
      massFactorMax: 2,
    },
    net: {
      host: '127.0.0.1', port: 8081, snapshotHz: 10, maxPlayers: 8,
      maxInputsPerSec: 60, maxMessageBytes: 1024, maxBufferedBytes: 65536,
      joinTimeoutSec: 10, rateViolationLimit: 2,
      maxInputQueue: 5, maxPendingInputs: 40,
      reconcileSmoothSec: 0.15, reconcileSnapDistanceM: 3,
      pingIntervalSec: 1, pingExpireSec: 5,
      interpolationDelaySec: 0.15, snapshotBufferSec: 1.0,
      clockSyncWindowSec: 5, teleportDistanceM: 8,
      rateWindowSec: 1, simStallDefaultMs: 200,
    },
  });
}
