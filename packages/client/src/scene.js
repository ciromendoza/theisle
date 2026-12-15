// @ts-check
/**
 * Escena: arma los batches desde el mundo y se los manda al Renderer. La
 * cámara sigue al jugador (posición interpolada entre posPrev y pos con el alfa
 * del loop fijo), el terreno se dibuja como celdas de su color (solo las
 * visibles según la cámara y el viewport; el lote se reconstruye cada frame,
 * sin caché) antes del resto, los dinos se dibujan con el sizeM y el color de
 * su especie según su growth (continuo, leídos de `species.json`; sin especie
 * cargada no se dibuja, sin fallback escondido) y escala vertical
 * `sittingScale` cuando están sentados, los puntos de agua y los
 * nodos de comida son círculos con su color de datos (los agotados, atenuados
 * con depletedNodeAlpha de `render.json`), más el beacon como círculo y el
 * sprite de prueba. Por último, si el tinte de día/noche tiene alpha > 0, un
 * rect que cubre el viewport lo tiñe encima de todo (el HUD en DOM no se
 * tiñe). El orden de dibujo es: rects (terreno y dinos), círculos, sprites,
 * rect de tinte. La escena lee SOLO de GameView más las configs de datos.
 */

import { statAt, cellColAt, cellRowAt, componentsOf } from '../../sim/src/index.js';

/** @typedef {import('../../core/src/types.js').World} World */
/** @typedef {import('../../core/src/types.js').RectItem} RectItem */
/** @typedef {import('../../core/src/types.js').Camera} Camera */
/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */
/** @typedef {import('../../sim/src/food-nodes.js').FoodNodes} FoodNodes */
/** @typedef {import('../../sim/src/terrain-grid.js').TerrainGrid} TerrainGrid */
/** @typedef {import('../../core/src/types.js').AudioConfig} AudioConfig */
/** @typedef {import('./renderer.js').RenderSettings} RenderSettings */
/** @typedef {import('./renderer.js').Atlas} Atlas */
/** @typedef {import('./renderer.js').Renderer} Renderer */
/** @typedef {import('./renderer.js').SpriteItem} SpriteItem */
/** @typedef {import('./renderer.js').CircleItem} CircleItem */

/**
 * @typedef {Object} SceneOptions
 * @property {import('./game-view.js').GameView} view Fuente de estado: mundo,
 *   entidad local, nodos de comida, luz y grilla.
 * @property {() => GameConfigs} getGameConfigs
 * @property {() => RenderSettings | null} getRenderConfig Sin config de render, la escena no dibuja.
 * @property {() => AudioConfig} getAudioConfig
 * @property {() => Atlas} getAtlas
 */

/**
 * Rect que cubre el viewport visible para una cámara (función pura).
 * @param {Camera} camera
 * @param {{ widthPx: number, heightPx: number }} viewport
 * @returns {{ xM: number, yM: number, wM: number, hM: number }}
 */
export function tintRectOf(camera, viewport) {
  return {
    xM: camera.xM,
    yM: camera.yM,
    wM: viewport.widthPx / camera.pixelsPerMeter,
    hM: viewport.heightPx / camera.pixelsPerMeter,
  };
}

/**
 * Rango de celdas visibles para una cámara y un viewport (culling): las
 * celdas cuyo rect se cruza con el viewport en metros, recortado a la grilla.
 * @param {TerrainGrid} grid
 * @param {Camera} camera
 * @param {{ widthPx: number, heightPx: number }} viewport
 * @returns {{ col0: number, col1: number, row0: number, row1: number }}
 */
export function visibleCellRange(grid, camera, viewport) {
  const halfW = viewport.widthPx / (2 * camera.pixelsPerMeter);
  const halfH = viewport.heightPx / (2 * camera.pixelsPerMeter);
  return {
    col0: Math.max(0, cellColAt(grid, camera.xM - halfW)),
    col1: Math.min(grid.cols - 1, cellColAt(grid, camera.xM + halfW)),
    row0: Math.max(0, cellRowAt(grid, camera.yM - halfH)),
    row1: Math.min(grid.rows - 1, cellRowAt(grid, camera.yM + halfH)),
  };
}

/**
 * Rects de las celdas del rango con el color de su tipo de terreno.
 * @param {TerrainGrid} grid
 * @param {{ col0: number, col1: number, row0: number, row1: number }} range
 * @returns {RectItem[]}
 */
function terrainRectsOf(grid, range) {
  /** @type {RectItem[]} */
  const rects = [];
  const size = grid.cellSizeM;
  for (let r = range.row0; r <= range.row1; r += 1) {
    for (let c = range.col0; c <= range.col1; c += 1) {
      const type = grid.types[grid.ids[r * grid.cols + c]];
      rects.push({
        xM: grid.originM[0] + (c + 0.5) * size,
        yM: grid.originM[1] + (r + 0.5) * size,
        wM: size,
        hM: size,
        color: type.color,
      });
    }
  }
  return rects;
}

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
 * Apariencia de un dino: sizeM de su especie interpolado por growth y color de
 * la especie. Sin especie cargada devuelve null y el dino no se dibuja.
 * @param {() => GameConfigs} getGameConfigs
 * @param {string} speciesName
 * @param {number} growth
 * @returns {{ sizeM: number, color: string } | null}
 */
function dinoLookOf(getGameConfigs, speciesName, growth) {
  const cfgs = getGameConfigs();
  const sp = cfgs.species ? cfgs.species[speciesName] : undefined;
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
 * Cámara centrada en la posición interpolada del jugador local.
 * @param {import('./game-view.js').GameView} view
 * @param {number} alpha
 * @param {RenderSettings} rc
 * @returns {{ camera: Camera, xM: number, yM: number }}
 */
function cameraOf(view, alpha, rc) {
  const { xM, yM } = view.getLocalPos(alpha);
  const camera = { xM, yM, pixelsPerMeter: rc.pixelsPerMeter, backgroundColor: rc.backgroundColor };
  return { camera, xM, yM };
}

/**
 * Rects de TODOS los dinos vivos: sizeM de su especie y, sentados, escala
 * vertical sittingScale. Posición interpolada entre posPrev y pos.
 * @param {import('./game-view.js').GameView} view
 * @param {number} alpha
 * @param {RenderSettings} rc
 * @param {() => GameConfigs} getGameConfigs
 * @returns {RectItem[]}
 */
function dinoRectsOf(view, alpha, rc, getGameConfigs) {
  const world = view.getWorld();
  const c = componentsOf(world);
  const { pos, posPrev } = world.components;
  /** @type {RectItem[]} */
  const rects = [];
  for (let e = 0; e < world.capacity; e += 1) {
    if (world.alive[e] !== 1 || !c.speciesName[e]) continue;
    const look = dinoLookOf(getGameConfigs, c.speciesName[e], c.growth[e]);
    if (!look) continue;
    const i = e * 2;
    const xM = posPrev[i] + (pos[i] - posPrev[i]) * alpha;
    const yM = posPrev[i + 1] + (pos[i + 1] - posPrev[i + 1]) * alpha;
    const hM = look.sizeM * (c.isSitting[e] === 1 ? rc.sittingScale : 1);
    rects.push({ xM, yM, wM: look.sizeM, hM, color: look.color });
  }
  return rects;
}

/**
 * Rect de tinte al final del frame, solo con alpha > 0.
 * @param {Renderer} renderer
 * @param {Camera} camera
 * @param {{ color: string, alpha: number, phaseName: string } | null} light
 */
function drawTint(renderer, camera, light) {
  if (!light || light.alpha <= 0) return;
  const rect = { ...tintRectOf(camera, renderer.getViewport()), color: colorWithAlpha(light.color, light.alpha) };
  renderer.drawRects([rect]);
}

/**
 * @param {SceneOptions} options
 */
export function createScene({
  view, getGameConfigs, getRenderConfig, getAudioConfig, getAtlas,
}) {
  return {
    /**
     * Dibuja el frame con la interpolación `alpha` y devuelve la posición
     * interpolada del jugador local (para el oyente de audio) y las celdas de
     * terreno dibujadas (para el overlay).
     * @param {Renderer} renderer
     * @param {number} alpha
     * @returns {{ xM: number, yM: number, cellsDrawn: number }}
     */
    render(renderer, alpha) {
      const rc = getRenderConfig();
      if (!rc) return { xM: 0, yM: 0, cellsDrawn: 0 };
      const { camera, xM, yM } = cameraOf(view, alpha, rc);
      const grid = view.getGrid();
      const rects = grid
        ? terrainRectsOf(grid, visibleCellRange(grid, camera, renderer.getViewport()))
        : [];
      const cellsDrawn = rects.length;
      rects.push(...dinoRectsOf(view, alpha, rc, getGameConfigs));
      renderer.begin(camera);
      if (rects.length > 0) renderer.drawRects(rects);
      const beacon = getAudioConfig().events.beacon;
      renderer.drawCircles([
        ...worldCirclesOf({ getGameConfigs, getFoodNodes: view.getFoodNodes }, rc.depletedNodeAlpha),
        { xM: beacon.posM[0], yM: beacon.posM[1], rM: rc.beaconRadiusM, color: rc.beaconColor },
      ]);
      renderer.drawSprites(testSpriteOf({ getRenderConfig, getAtlas }));
      drawTint(renderer, camera, view.getDaylight());
      renderer.end();
      return { xM, yM, cellsDrawn };
    },
  };
}
