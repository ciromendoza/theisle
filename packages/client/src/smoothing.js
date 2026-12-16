// @ts-check
/**
 * Suavizado del error de reconciliación (puro, sin relojes). Si la posición
 * predicha cambia respecto a la que se mostraba, el display corrige con un
 * desplazamiento (offset) que decae LINEALMENTE en `reconcileSmoothSec`, en
 * lugar de saltar; si el error supera `reconcileSnapDistanceM` salta directo
 * (offset cero). El display es `predicha + offset`. MUTA su estado interno.
 */

/**
 * @typedef {Object} Smoothing
 * @property {(dx: number, dy: number) => 'snap' | 'smooth' | 'none'} setError
 *   dx,dy = mostrado − predicho tras reconciliar. Devuelve el modo aplicado.
 * @property {(dtSec: number) => void} step Decae el offset con el tiempo.
 * @property {() => { x: number, y: number }} getOffset
 */

/**
 * @param {{ smoothSec: number, snapDistanceM: number }} options
 *   De net.json: reconcileSmoothSec y reconcileSnapDistanceM (positivos).
 * @returns {Smoothing}
 */
export function createSmoothing({ smoothSec, snapDistanceM }) {
  let baseX = 0;
  let baseY = 0;
  let elapsed = 0;
  const scale = () => (smoothSec > 0 ? Math.max(0, 1 - elapsed / smoothSec) : 0);
  return {
    setError(dx, dy) {
      const d = Math.hypot(dx, dy);
      if (d === 0) return 'none';
      if (d > snapDistanceM) {
        baseX = 0;
        baseY = 0;
        elapsed = 0;
        return 'snap';
      }
      baseX = dx;
      baseY = dy;
      elapsed = 0;
      return 'smooth';
    },
    step(dtSec) {
      elapsed += Math.max(0, dtSec);
    },
    getOffset: () => ({ x: baseX * scale(), y: baseY * scale() }),
  };
}
