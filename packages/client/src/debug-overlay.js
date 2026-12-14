// @ts-check
/**
 * Overlay de debug: milisegundos por frame, milisegundos de simulación,
 * FPS y los errores de configuración (carga o recarga).
 */

/**
 * @typedef {Object} DebugStats
 * @property {number} frameMs Milisegundos entre frames.
 * @property {number} simMs Milisegundos de simulación en este frame.
 * @property {number} fps
 * @property {string[]} configErrors Errores de configuración activos.
 */

/**
 * @param {{ root: HTMLElement }} options
 * @returns {{ update: (stats: DebugStats) => void }}
 */
export function createDebugOverlay({ root }) {
  return {
    update(stats) {
      const lines = [
        `frame ${stats.frameMs.toFixed(2)} ms  |  fps ${stats.fps.toFixed(0)}`,
        `sim   ${stats.simMs.toFixed(2)} ms`,
      ];
      for (const e of stats.configErrors) lines.push(`config: ${e}`);
      root.textContent = lines.join('\n');
    },
  };
}
