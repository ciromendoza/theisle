// @ts-check
/**
 * Fórmulas puras de audio espacial: atenuación y paneo. Sin Web Audio ni DOM,
 * solo matemática (así se puede testear sin contexto de audio).
 *
 * Convención: dx = fuente.x - oyente.x (positivo = fuente a la derecha);
 * d = distancia euclídea entre fuente y oyente, en metros.
 *
 * Paneo:  pan = dx / max(d, refDistanceM), limitado a [-1, 1].
 * Atenuación: se usa d' = clamp(d, refDistanceM, maxDistanceM) y la curva
 * inversa refDistanceM / d' (equivale a ref / (ref + (d' - ref))); antes de
 * refDistanceM la ganancia es 1. Además hay un fundido lineal a 0 entre
 * fadeStartRatio * audibleRadiusM y audibleRadiusM (sin corte brusco), y
 * silencio total desde audibleRadiusM en adelante.
 */

/**
 * @typedef {Object} SpatialParams
 * @property {number} refDistanceM Distancia de referencia en metros (> 0).
 * @property {number} maxDistanceM Tope de distancia para la curva inversa.
 * @property {number} audibleRadiusM Radio audible en metros; desde ahí, silencio.
 * @property {number} fadeStartRatio Fracción (0 a 1) del radio donde empieza el fundido.
 */

/**
 * @typedef {Object} SpatialResult
 * @property {number} gain Ganancia espacial en [0, 1] (sin la ganancia del evento).
 * @property {number} pan Paneo en [-1, 1] (negativo = izquierda).
 */

/**
 * Factor de fundido lineal según la distancia.
 * @param {number} d
 * @param {SpatialParams} p
 * @returns {number}
 */
function fadeFactor(d, p) {
  const radius = p.audibleRadiusM;
  if (radius <= 0) return 0;
  const ratio = Math.min(1, Math.max(0, p.fadeStartRatio));
  const fadeStart = ratio * radius;
  if (d >= radius) return 0;
  if (d <= fadeStart) return 1;
  return (radius - d) / (radius - fadeStart);
}

/**
 * Ganancia espacial (0 a 1) para una distancia d.
 * @param {number} d
 * @param {SpatialParams} p
 * @returns {number}
 */
export function spatialGain(d, p) {
  const dCurve = Math.min(Math.max(d, p.refDistanceM), p.maxDistanceM);
  const inverse = p.refDistanceM / dCurve;
  return inverse * fadeFactor(d, p);
}

/**
 * Paneo equal-power según el desplazamiento horizontal.
 * @param {number} dx Fuente.x - oyente.x.
 * @param {number} d Distancia euclídea.
 * @param {SpatialParams} p
 * @returns {number} pan en [-1, 1]
 */
export function spatialPan(dx, d, p) {
  const den = Math.max(d, p.refDistanceM);
  const pan = dx / den;
  return Math.min(1, Math.max(-1, pan));
}

/**
 * Espacializa una fuente respecto del oyente.
 * @param {number} dx Fuente.x - oyente.x.
 * @param {number} dy Fuente.y - oyente.y.
 * @param {SpatialParams} p
 * @returns {SpatialResult}
 */
export function spatialize(dx, dy, p) {
  const d = Math.hypot(dx, dy);
  return { gain: spatialGain(d, p), pan: spatialPan(dx, d, p) };
}
