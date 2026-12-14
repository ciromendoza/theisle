// @ts-check
/**
 * Escena: arma los batches desde el mundo y se los manda al Renderer.
 * La cámara sigue al cuadrado (posición interpolada entre posPrev y pos con el
 * alfa del loop fijo), el beacon se dibuja como un círculo y hay un sprite de
 * prueba (andamiaje provisorio: nombre y posición en render.json) para
 * verificar el camino de texturas. El orden de dibujo es: rects, círculos,
 * sprites (el orden de llamadas es el orden de dibujo).
 */

/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('../../core/src/types.js').EntityConfig} EntityConfig */
/** @typedef {import('../../core/src/types.js').AudioConfig} AudioConfig */
/** @typedef {import('./renderer.js').RenderSettings} RenderSettings */
/** @typedef {import('./renderer.js').Atlas} Atlas */
/** @typedef {import('./renderer.js').Renderer} Renderer */
/** @typedef {import('./renderer.js').SpriteItem} SpriteItem */

/**
 * @typedef {Object} SceneOptions
 * @property {World} world
 * @property {number} playerEntity
 * @property {() => EntityConfig} getEntityConfig
 * @property {() => RenderSettings} getRenderConfig
 * @property {() => AudioConfig} getAudioConfig
 * @property {() => Atlas} getAtlas
 */

/**
 * Sprite de prueba (andamiaje provisorio): nombre y posición vienen de
 * render.json; el tamaño en metros es el tamaño en píxeles del atlas dividido
 * por pixelsPerMeter. Si el nombre no existe en el atlas se omite.
 * @param {Pick<SceneOptions, 'getRenderConfig' | 'getAtlas'>} options
 * @returns {SpriteItem[]}
 */
function testSpriteOf({ getRenderConfig, getAtlas }) {
  const renderCfg = getRenderConfig();
  const test = renderCfg.testSprite;
  const rect = getAtlas().sprites[test.sprite];
  if (!rect) return [];
  return [{
    xM: test.posM[0],
    yM: test.posM[1],
    wM: rect.w / renderCfg.pixelsPerMeter,
    hM: rect.h / renderCfg.pixelsPerMeter,
    sprite: test.sprite,
  }];
}

/**
 * @param {SceneOptions} options
 */
export function createScene({
  world, playerEntity, getEntityConfig, getRenderConfig, getAudioConfig, getAtlas,
}) {
  return {
    /**
     * Dibuja el frame con la interpolación `alpha` y devuelve la posición
     * interpolada del cuadrado (para el oyente de audio).
     * @param {Renderer} renderer
     * @param {number} alpha
     * @returns {{ xM: number, yM: number }}
     */
    render(renderer, alpha) {
      const entity = getEntityConfig();
      const { pos, posPrev } = world.components;
      const i = playerEntity * 2;
      const xM = posPrev[i] + (pos[i] - posPrev[i]) * alpha;
      const yM = posPrev[i + 1] + (pos[i + 1] - posPrev[i + 1]) * alpha;
      const rc = getRenderConfig();
      const camera = { xM, yM, pixelsPerMeter: rc.pixelsPerMeter, backgroundColor: rc.backgroundColor };
      renderer.begin(camera);
      renderer.drawRects([{ xM, yM, wM: entity.sizeM, hM: entity.sizeM, color: entity.color }]);
      const beacon = getAudioConfig().events.beacon;
      renderer.drawCircles([
        { xM: beacon.posM[0], yM: beacon.posM[1], rM: rc.beaconRadiusM, color: rc.beaconColor },
      ]);
      renderer.drawSprites(testSpriteOf({ getRenderConfig, getAtlas }));
      renderer.end();
      return { xM, yM };
    },
  };
}
