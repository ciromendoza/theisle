// @ts-check
/**
 * Curvas, stats por crecimiento, etapas y avance de growth (puro). Una curva
 * es una tabla de puntos [x, y] con x ascendente en [0, 1]; se evalúa lineal
 * por tramos y el x se recorta fuera de rango. Un stat {min, max, curve} vale
 * lerp(min, max, curva(growth)). Sin DOM, sin relojes, sin azar.
 */

/** @typedef {{ min: number, max: number, curve?: string }} StatField */
/** @typedef {{ name: string, fromGrowth: number }} Stage */
/** @typedef {{ timeToAdultSec: number }} GrowthConfig */
/** @typedef {Record<string, number[][]>} CurvesMap */

/**
 * Tipo de comida de foods.json (la ficha de un nodo).
 * @typedef {Object} FoodTypeConfig
 * @property {string[]} diets Dietas que pueden comerlo ("carnivore" | "herbivore").
 * @property {number} amount Comida total del nodo.
 * @property {number} hungerPerAmount Hambre restaurada por unidad.
 * @property {number} eatPerSec Unidades comidas por segundo.
 * @property {number} respawnSec Segundos para reaparecer lleno.
 * @property {number} interactRadiusM Radio de interacción en metros.
 * @property {string} color Color CSS del nodo.
 */

/**
 * @typedef {Object} WaterPoint
 * @property {string} id
 * @property {number[]} posM [x, y] en metros.
 * @property {number} interactRadiusM Radio de interacción en metros.
 * @property {string} color Color CSS del punto.
 */

/**
 * @typedef {Object} FoodNode
 * @property {string} id
 * @property {string} food Tipo en foods.json.
 * @property {number[]} posM [x, y] en metros.
 */

/**
 * @typedef {Object} TerrainType
 * @property {string} name
 * @property {string} color Color CSS de la celda (hex).
 * @property {boolean} walkable
 * @property {number} speedMultiplier
 */

/**
 * @typedef {Object} MapConfig
 * @property {number} cellSizeM Tamaño de celda en metros.
 * @property {number[]} originM Esquina superior izquierda [x, y] en metros.
 * @property {string[]} rows Filas de caracteres (rectangulares).
 */

/**
 * @typedef {Object} DayNightKeyframe
 * @property {number} t Posición en el día (0 a 1).
 * @property {string} name Nombre de la fase (para el HUD).
 * @property {string} color Color del tinte (#rrggbb).
 * @property {number} alpha Opacidad del tinte (0 a 1; 0 = sin tinte).
 */

/**
 * @typedef {Object} DayNightConfig
 * @property {number} dayLengthSec Duración de un día completo del juego, en segundos reales.
 * @property {number} [startTimeOfDay] Fracción inicial (0 a 1); solo se aplica al arrancar.
 * @property {number} [hourAtZero] Hora del HUD cuando timeOfDay es 0 (0 a 24).
 * @property {DayNightKeyframe[]} keyframes Colores del tinte a lo largo del día.
 */

/**
 * @typedef {Object} WorldConfig
 * @property {{ posM: number[], facingDeg: number }} spawn Posición y orientación de aparición del dino (defaults materializados del esquema).
 * @property {{ requireStill: boolean, drinkPerSec: number }} interaction
 * @property {WaterPoint[]} waterPoints
 * @property {FoodNode[]} foodNodes
 */

/**
 * @typedef {Object} SpeciesConfig
 * @property {string} diet
 * @property {Stage[]} stages
 * @property {GrowthConfig} growth
 * @property {{ health: StatField, stamina: StatField, speedWalk: StatField, speedRun: StatField, mass: StatField, sizeM: StatField, biteDamage: StatField }} stats
 * @property {{ hungerCapacity: StatField, thirstCapacity: StatField, hungerDrainPerSec: StatField, thirstDrainPerSec: StatField }} metabolism
 * @property {string} color
 */

/**
 * @typedef {Object} MetabolismConfig
 * @property {{ hunger: Record<string, number>, thirst: Record<string, number> }} multipliers
 * @property {number} hungerDamagePerSec
 * @property {number} thirstDamagePerSec
 * @property {{ runDrainPerSec: number, regenPerSecRest: number, regenPerSecWalk: number, runResumeRatio: number }} stamina
 * @property {{ healFractionPerSec: number, staminaRegenPerSec: number, healRequiresFed: boolean }} [sitting]
 */

/**
 * @typedef {Object} GameConfigs
 * @property {{ species: string, startGrowth: number }} [entity]
 * @property {Record<string, SpeciesConfig>} [species]
 * @property {{ curves: CurvesMap }} [curves]
 * @property {MetabolismConfig} [metabolism]
 * @property {Record<string, FoodTypeConfig>} [foods]
 * @property {WorldConfig} [world]
 * @property {Record<string, TerrainType>} [terrain]
 * @property {MapConfig} [map]
 * @property {DayNightConfig} [daynight]
 * @property {{ sittingScale?: number }} [render]
 * @property {import('../../core/src/types.js').SimConfig} [sim]
 * @property {NetConfig} [net]
 * @property {CombatConfig} [combat]
 */

/**
 * @typedef {Object} CombatConfig
 * @property {{ rangeM: number, arcDeg: number, cooldownSec: number, staminaCost: number }} bite
 * @property {number} massFactorMin Piso del factor de masa del daño.
 * @property {number} massFactorMax Techo del factor de masa del daño.
 */

/**
 * @typedef {Object} NetConfig
 * @property {string} host Interfaz de escucha (env HOST la sobreescribe).
 * @property {number} port Puerto TCP (env PORT lo sobreescribe).
 * @property {number} snapshotHz Difusión de snapshots por segundo.
 * @property {number} maxPlayers Capacidad del host (1..64).
 * @property {number} maxInputsPerSec Mensajes C->S por ventana de 1 s.
 * @property {number} maxMessageBytes Tamaño máximo por mensaje (bytes UTF-8).
 * @property {number} maxBufferedBytes Tope de bufferedAmount por cliente.
 * @property {number} joinTimeoutSec Segundos para enviar join.
 * @property {number} rateViolationLimit Ventanas consecutivas con exceso antes de cerrar.
 */

/**
 * Evalúa una tabla de puntos [x, y] en `x`, lineal por tramos.
 * @param {number[][]} points
 * @param {number} x
 * @returns {number}
 */
export function evalCurve(points, x) {
  const xc = Math.min(1, Math.max(0, x));
  const first = points[0];
  const last = points[points.length - 1];
  if (xc <= first[0]) return first[1];
  if (xc >= last[0]) return last[1];
  for (let i = 1; i < points.length; i += 1) {
    const [x1, y1] = points[i];
    if (xc <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((y1 - y0) * (xc - x0)) / (x1 - x0);
    }
  }
  return last[1];
}

/**
 * Valor de un stat {min, max, curve} para un growth dado. Sin nombre de
 * curva se interpola directo entre min y max: el default "linear" lo
 * materializa el esquema (species.schema.json), no el código.
 * @param {StatField} field
 * @param {number} growth
 * @param {CurvesMap} curves
 * @returns {number}
 */
export function statAt(field, growth, curves) {
  const points = field.curve ? curves[field.curve] : undefined;
  const t = points ? evalCurve(points, growth) : growth;
  return field.min + (field.max - field.min) * t;
}

/**
 * Todos los valores resueltos de una especie para un growth dado.
 * @param {SpeciesConfig} species
 * @param {number} growth
 * @param {CurvesMap} curves
 */
export function statsAt(species, growth, curves) {
  const s = species.stats;
  const m = species.metabolism;
  return {
    health: statAt(s.health, growth, curves),
    stamina: statAt(s.stamina, growth, curves),
    speedWalk: statAt(s.speedWalk, growth, curves),
    speedRun: statAt(s.speedRun, growth, curves),
    mass: statAt(s.mass, growth, curves),
    sizeM: statAt(s.sizeM, growth, curves),
    biteDamage: statAt(s.biteDamage, growth, curves),
    hungerCapacity: statAt(m.hungerCapacity, growth, curves),
    thirstCapacity: statAt(m.thirstCapacity, growth, curves),
    hungerDrainPerSec: statAt(m.hungerDrainPerSec, growth, curves),
    thirstDrainPerSec: statAt(m.thirstDrainPerSec, growth, curves),
  };
}

/**
 * Nombre de la etapa para un growth: la última cuyo fromGrowth <= growth.
 * @param {Stage[]} stages
 * @param {number} growth
 * @returns {string}
 */
export function stageOf(stages, growth) {
  let name = stages[0].name;
  for (const stage of stages) {
    if (growth >= stage.fromGrowth) name = stage.name;
  }
  return name;
}

/**
 * Avance de growth: dt / timeToAdultSec, hasta 1.
 * @param {number} growth
 * @param {number} dtSeconds
 * @param {number} timeToAdultSec
 * @returns {number}
 */
export function nextGrowth(growth, dtSeconds, timeToAdultSec) {
  return Math.min(1, growth + dtSeconds / timeToAdultSec);
}
