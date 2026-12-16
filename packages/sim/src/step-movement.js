// @ts-check
/**
 * Física del dino, PURA y compartida por el sistema de movimiento del host y
 * la predicción del cliente. `stepEntityMovement` MUTA el estado (`x`, `y`)
 * y devuelve void — elegido por simplicidad: el sistema del host escribe
 * directo en los Float32Array y la predicción repite sus propios pasos.
 * Reproduce el almacén del servidor: la posición se guarda redondeada a f32
 * (Math.fround) tras cada paso, igual que los Float32Array del mundo, y la
 * intención viaja redondeada a f32 (como el `intent` del host). NO
 * normaliza la intención: debe llegar saneada (el host lo hace en setInput,
 * el predictor con sanitizeIntent); `maxIntentLength` documenta el contrato
 * (ejes [-1, 1], longitud máxima 1). El dino sentado o muerto no se mueve.
 * Determinista: sin azar y sin medir tiempos.
 */

import { minClearance, speedMultiplierAt } from './terrain-grid.js';

/** @typedef {import('./terrain-grid.js').TerrainGrid} TerrainGrid */

/**
 * @typedef {Object} MoveState
 * @property {number} x Posición en metros (se guarda como f32).
 * @property {number} y Posición en metros (se guarda como f32).
 * @property {number} sizeM Tamaño (diámetro) por crecimiento, en metros.
 * @property {number} speedWalk Velocidad caminando (statAt del growth).
 * @property {number} speedRun Velocidad corriendo (statAt del growth).
 * @property {number} canRun 1 si puede correr, 0 si no.
 * @property {number} isSitting 1 si está sentado, 0 si no.
 * @property {number} isDead 1 si está muerto, 0 si no.
 */

/**
 * @typedef {Object} MoveIntent
 * @property {number} x
 * @property {number} y
 * @property {boolean} run
 */

/**
 * @typedef {Object} MoveParams
 * @property {number} maxIntentLength Contrato de la intención saneada (el
 *   host la sanea en setInput; la función no la normaliza).
 */

/**
 * Si el eje puede moverse: sin superposición, la posición propuesta no debe
 * tocar lo bloqueado (despeje >= radio); con superposición actual, la
 * propuesta no debe tener menor despeje que la actual (sin meterse más
 * adentro).
 * @param {TerrainGrid} grid
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} radius
 * @returns {boolean}
 */
function canMoveAxis(grid, x0, y0, x1, y1, radius) {
  const s0 = minClearance(grid, x0, y0);
  const s1 = minClearance(grid, x1, y1);
  if (s0 >= radius) return s1 >= radius;
  return s1 >= s0;
}

/**
 * Intención a valores f32 tal como la almacena el host en `intent`
 * (Float32Array). Sin normalizar: la intención llega saneada.
 * @param {MoveIntent} intent
 * @returns {{ ix: number, iy: number }}
 */
function intentF32(intent) {
  return {
    ix: Math.fround(typeof intent.x === 'number' ? intent.x : 0),
    iy: Math.fround(typeof intent.y === 'number' ? intent.y : 0),
  };
}

/**
 * Un paso de movimiento: intención x velocidad x multiplicador de terreno x
 * dt, con colisión por ejes (x primero, después y) para deslizar por las
 * paredes. MUTA state.x/state.y (guardados como f32).
 * @param {MoveState} state
 * @param {MoveIntent} intent Intención saneada (run solo si es true).
 * @param {MoveParams} _params Contrato documentado (sin uso efectivo).
 * @param {TerrainGrid | null} terrain
 * @param {number} dt
 */
export function stepEntityMovement(state, intent, _params, terrain, dt) {
  if (state.isDead === 1 || state.isSitting === 1) return;
  const { ix, iy } = intentF32(intent);
  const running = intent.run === true && state.canRun === 1;
  const speed = running ? state.speedRun : state.speedWalk;
  const radius = state.sizeM / 2;
  const x = state.x;
  const y = state.y;
  const mult = terrain ? speedMultiplierAt(terrain, x, y) : 1;
  const step = speed * mult * dt;
  const nx = x + ix * step;
  const ny = y + iy * step;
  if (!terrain || canMoveAxis(terrain, x, y, nx, y, radius)) state.x = Math.fround(nx);
  if (!terrain || canMoveAxis(terrain, state.x, y, state.x, ny, radius)) state.y = Math.fround(ny);
}
