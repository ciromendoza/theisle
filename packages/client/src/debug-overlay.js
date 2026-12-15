// @ts-check
/**
 * Overlay de depuración: ms por frame, ms de simulación, FPS, errores de
 * config, el renderer activo con sus sprites y draw calls por frame, las
 * celdas de terreno dibujadas por frame, el timeOfDay del reloj (3 decimales),
 * y los avisos (respaldo de WebGL2 o log del driver de shaders).
 */

/**
 * @typedef {Object} DebugStats
 * @property {number} frameMs
 * @property {number} simMs
 * @property {number} fps
 * @property {string[]} configErrors
 * @property {string} [renderer]
 * @property {number} [sprites]
 * @property {number} [drawCalls]
 * @property {number} [cellsDrawn]
 * @property {number} [timeOfDay]
 * @property {string | null} [notice]
 */

/**
 * @param {{ root: HTMLElement }} options
 */
export function createDebugOverlay({ root }) {
  return {
    /**
     * @param {DebugStats} stats
     */
    update(stats) {
      const lines = [
        `frame ${stats.frameMs.toFixed(2)} ms  |  fps ${stats.fps.toFixed(0)}`,
        `sim   ${stats.simMs.toFixed(2)} ms`,
      ];
      if (stats.renderer !== undefined) {
        lines.push(`${stats.renderer}  |  sprites ${stats.sprites ?? 0}  |  draws ${stats.drawCalls ?? 0}`);
      }
      if (stats.cellsDrawn !== undefined) {
        lines.push(`celdas ${stats.cellsDrawn}`);
      }
      if (stats.timeOfDay !== undefined) {
        lines.push(`timeOfDay ${stats.timeOfDay.toFixed(3)}`);
      }
      if (stats.notice) {
        lines.push(...stats.notice.split('\n').map((line) => `aviso: ${line}`));
      }
      for (const error of stats.configErrors) lines.push(`config: ${error}`);
      root.textContent = lines.join('\n');
    },
  };
}
