// @ts-check
/**
 * Escena: arma los batches desde el mundo y se los manda al Renderer. La
 * cámara sigue al jugador (posición interpolada entre posPrev y pos con el alfa
 * del loop fijo), el dino se dibuja con el sizeM y el color de su especie
 * según el growth (sin especie cargada no se dibuja: sin defaults escondidos),
 * los puntos de agua y los nodos de comida son círculos con su color de datos
 * (los agotados, atenuados con depletedNodeAlpha de render.json) y el beacon
 * es un círculo más. El orden de dibujo es: rects, círculos, sprites.
 */

import { statAt } from '../../sim/src/index.js';

/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */
/** @typedef {import('../../sim/src/food-nodes.js').FoodNodes} FoodNodes */
/** @typedef {import('../../core/src/types.js').AudioConfig} AudioConfig */
/** @typedef {import('./renderer.js').RenderSettings} RenderSettings */
/** @typedef {import('./renderer.js').Atlas} Atlas */
/** @typedef {import('./renderer.js').Renderer} Renderer */
/** @typedef {import('./renderer.js').SpriteItem} SpriteItem */
/** @typedef {import('./renderer.js').CircleItem} CircleItem */

/**
 * @typedef {Object} SceneOptions
 * @property {World} world
 * @property {number} playerEntity
 * @property {() => number} getPlayerGrowth
 * @property {() => GameConfigs} getGameConfigs
 * @property {() => FoodNodes} getFoodNodes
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
 * la especie. Sin especie cargada devuelve null y el dino no se dibuja.
 * @param {() => GameConfigs} getGameConfigs
 * @param {number} growth
 * @returns {{ sizeM: number, color: string } | null}
 */
function playerLookOf(getGameConfigs, growth) {
  const cfgs = getGameConfigs();
  const sp = cfgs.species && cfgs.entity ? cfgs.species[cfgs.entity.species] : undefined;
  if (!sp) return null;
  const curves = cfgs.curves ? cfgs.curves.curves : {};
  return {
    sizeM: statAt(sp.stats.sizeM, growth, curves),
    color: sp.color,
  };
}

/**
 * Agrega alfa a un color hex (#rgb o #rrggbb) devolviendo rgba(). Si el color
 * no es hex, se devuelve igual (sin tocar).
 * @param {string} hex
 * @param {number} alpha
 * @returns {string}
 */
function colorWithAlpha(hex, alpha) {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return hex;
  const full = m[1].length === 3
    ? m[1].split('').map((ch) => ch + ch).join('')
    : m[1];
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Puntos de agua y nodos de comida como círculos: el radio es el de
 * interacción y el color el de los datos; los nodos agotados se atenúan con
 * `depletedAlpha` (render.json → depletedNodeAlpha).
 * @param {Pick<SceneOptions, 'getGameConfigs' | 'getFoodNodes'>} options
 * @param {number} depletedAlpha
 * @returns {CircleItem[]}
 */
function worldCirclesOf({ getGameConfigs, getFoodNodes }, depletedAlpha) {
  const cfgs = getGameConfigs();
  const world = cfgs.world;
  if (!world) return [];
  const foods = cfgs.foods;
  const nodes = getFoodNodes();
  /** @type {CircleItem[]} */
  const out = [];
  for (const p of world.waterPoints) {
    out.push({ xM: p.posM[0], yM: p.posM[1], rM: p.interactRadiusM, color: p.color });
  }
  if (!foods) return out;
  for (const n of world.foodNodes) {
    const food = foods[n.food];
    if (!food) continue;
    const state = nodes.get(n.id);
    const depleted = state !== undefined && state.remaining <= 0;
    out.push({
      xM: n.posM[0], yM: n.posM[1], rM: food.interactRadiusM,
      color: depleted ? colorWithAlpha(food.color, depletedAlpha) : food.color,
    });
  }
  return out;
}

/**
 * @param {SceneOptions} options
 */
export function createScene({
  world, playerEntity, getPlayerGrowth, getGameConfigs, getFoodNodes,
  getRenderConfig, getAudioConfig, getAtlas,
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
      if (look) renderer.drawRects([{ xM, yM, wM: look.sizeM, hM: look.sizeM, color: look.color }]);
      const beacon = getAudioConfig().events.beacon;
      renderer.drawCircles([
        ...worldCirclesOf({ getGameConfigs, getFoodNodes }, rc.depletedNodeAlpha),
        { xM: beacon.posM[0], yM: beacon.posM[1], rM: rc.beaconRadiusM, color: rc.beaconColor },
      ]);
      renderer.drawSprites(testSpriteOf({ getRenderConfig, getAtlas }));
      renderer.end();
      return { xM, yM };
    },
  };
}
