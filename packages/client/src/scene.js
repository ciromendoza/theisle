// @ts-check
/**
 * Escena: arma los batches desde el mundo y se los manda al Renderer. La
 * cámara sigue al jugador (posición interpolada entre posPrev y pos con el alfa
 * del loop fijo), el dino se dibuja con el sizeM y el color de su especie
 * según el growth (continuo), el beacon como círculo y un sprite de prueba del
 * atlas. El orden de dibujo es: rects, círculos, sprites.
 */

import { statAt } from '../../sim/src/index.js';

/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */
/** @typedef {import('../../core/src/types.js').AudioConfig} AudioConfig */
/** @typedef {import('./renderer.js').RenderSettings} RenderSettings */
/** @typedef {import('./renderer.js').Atlas} Atlas */
/** @typedef {import('./renderer.js').Renderer} Renderer */
/** @typedef {import('./renderer.js').SpriteItem} SpriteItem */

/**
 * @typedef {Object} SceneOptions
 * @property {World} world
 * @property {number} playerEntity
 * @property {() => number} getPlayerGrowth
 * @property {() => GameConfigs} getGameConfigs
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
 * Apariencia del dino: sizeM de la especie interpolado por growth y color de
 * la especie. Sin especie cargada usa valores neutros.
 * @param {() => GameConfigs} getGameConfigs
 * @param {number} growth
 * @returns {{ sizeM: number, color: string }}
 */
function playerLookOf(getGameConfigs, growth) {
  const cfgs = getGameConfigs();
  const sp = cfgs.species && cfgs.entity ? cfgs.species[cfgs.entity.species] : undefined;
  const curves = cfgs.curves ? cfgs.curves.curves : {};
  return {
    sizeM: sp ? statAt(sp.stats.sizeM, growth, curves) : 1,
    color: sp ? sp.color : '#ffffff',
  };
}

/**
 * @param {SceneOptions} options
 */
export function createScene({
  world, playerEntity, getPlayerGrowth, getGameConfigs, getRenderConfig, getAudioConfig, getAtlas,
}) {
  return {
    /**
     * Dibuja el frame con la interpolación `alpha` y devuelve la posición
     * interpolada del jugador (para el oyente de audio).
     * @param {Renderer} renderer
     * @param {number} alpha
     * @returns {{ xM: number, yM: number }}
     */
    render(renderer, alpha) {
      const { pos, posPrev } = world.components;
      const i = playerEntity * 2;
      const xM = posPrev[i] + (pos[i] - posPrev[i]) * alpha;
      const yM = posPrev[i + 1] + (pos[i + 1] - posPrev[i + 1]) * alpha;
      const rc = getRenderConfig();
      const camera = { xM, yM, pixelsPerMeter: rc.pixelsPerMeter, backgroundColor: rc.backgroundColor };
      const look = playerLookOf(getGameConfigs, getPlayerGrowth());
      renderer.begin(camera);
      renderer.drawRects([{ xM, yM, wM: look.sizeM, hM: look.sizeM, color: look.color }]);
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
