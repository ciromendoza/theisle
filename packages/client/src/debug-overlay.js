// @ts-check
/**
 * Overlay de depuración: ms por frame, ms de simulación, FPS, errores de
 * config, el renderer activo con sus sprites y draw calls por frame, las
 * celdas de terreno dibujadas por frame, el timeOfDay del reloj (3 decimales),
 * las estadísticas de red (modo, conexión, RTT del ping/pong, jugadores,
 * KB/s recibidos de la última ventana de 1 s, bytes del último snapshot y
 * aviso de configHash distinto), y los avisos (respaldo de WebGL2 o log del
 * driver de shaders).
 */

/**
 * @typedef {Object} NetLine
 * @property {'local' | 'remote'} mode
 * @property {string | null} connection
 * @property {number | null} rttMs
 * @property {number | null} kbps
 * @property {number | null} snapshotBytes
 * @property {number} players
 * @property {boolean} [hashMismatch]
 * @property {number | null} [predictionErrorM]
 * @property {number} [correctionsPerSec]
 * @property {number} [pendingInputs]
 * @property {number} [pendingDropped]
 * @property {number | null} [serverQueueDepth]
 * @property {number | null} [interpDelaySec]
 * @property {number} [bufferCount]
 * @property {number | null} [clockOffsetMs]
 * @property {number} [underrunsPerSec]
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
 * @property {NetLine} [net]
 * @property {string | null} [notice]
 */

/**
 * Líneas de red del overlay: modo, estado, RTT del ping/pong, jugadores,
 * KB/s de la última ventana de 1 s, bytes del último snapshot y la
 * predicción (error, correcciones/s, pendientes y cola del servidor).
 * @param {NetLine} net
 * @returns {string[]}
 */
function netLinesOf(net) {
  const rtt = net.rttMs === null ? '-' : `${net.rttMs.toFixed(0)} ms`;
  const head = net.mode === 'remote'
    ? `net   remoto ${net.connection ?? ''}  |  rtt ${rtt}  |  jugadores ${net.players}`
    : `net   local  |  jugadores ${net.players}`;
  const lines = [head];
  if (net.mode === 'remote') {
    const kbps = net.kbps === null ? '-' : `${net.kbps.toFixed(2)} KB/s`;
    const bytes = net.snapshotBytes === null ? '-' : `${net.snapshotBytes} B`;
    lines.push(`net   ${kbps}  |  snapshot ${bytes}`);
    const err = net.predictionErrorM === null || net.predictionErrorM === undefined
      ? '-' : `${net.predictionErrorM.toFixed(3)} m`;
    const queue = net.serverQueueDepth === null || net.serverQueueDepth === undefined
      ? '-' : String(net.serverQueueDepth);
    lines.push(`pred  error ${err}  |  correcciones/s ${net.correctionsPerSec ?? 0}  |  pend ${net.pendingInputs ?? 0} (desc ${net.pendingDropped ?? 0})  |  cola servidor ${queue}`);
    const delay = net.interpDelaySec === null || net.interpDelaySec === undefined
      ? '-' : `${net.interpDelaySec.toFixed(3)} s`;
    const off = net.clockOffsetMs === null || net.clockOffsetMs === undefined
      ? '-' : `${net.clockOffsetMs.toFixed(1)} ms`;
    lines.push(`interp  retraso ${delay}  |  buffer ${net.bufferCount ?? 0}  |  offset ${off}  |  underruns/s ${net.underrunsPerSec ?? 0}`);
    if (net.hashMismatch) lines.push('aviso: configHash distinto al del servidor (data/ desincronizada)');
  }
  return lines;
}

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
      if (stats.net) {
        lines.push(...netLinesOf(stats.net));
      }
      if (stats.notice) {
        lines.push(...stats.notice.split('\n').map((line) => `aviso: ${line}`));
      }
      for (const error of stats.configErrors) lines.push(`config: ${error}`);
      root.textContent = lines.join('\n');
    },
  };
}
