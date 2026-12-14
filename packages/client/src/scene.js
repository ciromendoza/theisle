// @ts-check
/**
 * Escena: arma los batches desde el mundo y se los manda al Renderer.
 * La cámara sigue al cuadrado (posición interpolada entre posPrev y pos con el
 * alfa del loop fijo) y el beacon se dibuja como un círculo.
 */

/**
 * @typedef {import('../../core/src/types.js').World} World
 * @typedef {import('../../core/src/types.js').EntityConfig} EntityConfig
 * @typedef {import('../../core/src/types.js').AudioConfig} AudioConfig
 * @typedef {import('../../core/src/types.js').RenderConfig} RenderConfig
 * @typedef {import('../../core/src/types.js').Renderer} Renderer
 * @typedef {import('../../core/src/types.js').Camera} Camera
 */

/**
 * @typedef {Object} SceneOptions
 * @property {World} world
 * @property {number} playerEntity Entidad que sigue la cámara.
 * @property {() => EntityConfig} getEntityConfig
 * @property {() => RenderConfig} getRenderConfig
 * @property {() => AudioConfig} getAudioConfig
 */

/**
 * @param {SceneOptions} options
 * @returns {{ render: (renderer: Renderer, alpha: number) => { xM: number, yM: number } }}
 */
export function createScene({ world, playerEntity, getEntityConfig, getRenderConfig, getAudioConfig }) {
  return {
    render(renderer, alpha) {
      const entity = getEntityConfig();
      const renderCfg = getRenderConfig();
      const audioCfg = getAudioConfig();
      const { pos, posPrev } = world.components;
      const i = playerEntity * 2;
      const xM = posPrev[i] + (pos[i] - posPrev[i]) * alpha;
      const yM = posPrev[i + 1] + (pos[i + 1] - posPrev[i + 1]) * alpha;

      /** @type {Camera} */
      const camera = {
        xM,
        yM,
        pixelsPerMeter: renderCfg.pixelsPerMeter,
        backgroundColor: renderCfg.backgroundColor,
      };
      renderer.begin(camera);
      renderer.drawRects([{ xM, yM, wM: entity.sizeM, hM: entity.sizeM, color: entity.color }]);
      const beacon = audioCfg.events.beacon;
      renderer.drawCircles([{
        xM: beacon.posM[0],
        yM: beacon.posM[1],
        rM: renderCfg.beaconRadiusM,
        color: renderCfg.beaconColor,
      }]);
      renderer.end();
      return { xM, yM };
    },
  };
}
