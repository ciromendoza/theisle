// @ts-check
/**
 * Apariencia y marcas de combate de los dinos para la escena (M5b1): aspecto
 * por especie/growth, marca de orientación (facingMarker) y destello de daño
 * (hitFlash). Funciones puras sobre componentes y config de render: sin DOM ni
 * relojes. La marca se dibuja sobre el borde del dino hacia donde mira (el
 * offset es una fracción de sizeM; 0.5 = el borde). El destello usa la
 * condición M1 completa y el tick de render M4: `lastDamagedTick >= 0`
 * (centinela: -1 = nunca dañado ⇒ NUNCA destella), el tick de render debe ser
 * >= al de la mordida y la ventana dura `hitFlashSec`.
 */

import { statAt } from '../../sim/src/index.js';

/**
 * @typedef {Object} FacingMarkerCfg
 * @property {string} color
 * @property {number} radiusFraction Fracción de sizeM para el radio de la marca.
 * @property {number} offsetFraction Fracción de sizeM para el offset (0.5 = borde).
 */

/**
 * Aspecto del dino: sizeM de su especie interpolado por growth y color de la
 * especie. Sin especie cargada devuelve null y el dino no se dibuja.
 * @param {() => import('../../sim/src/curves.js').GameConfigs} getGameConfigs
 * @param {string} speciesName
 * @param {number} growth
 * @returns {{ sizeM: number, color: string } | null}
 */
export function dinoLookOf(getGameConfigs, speciesName, growth) {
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
export function colorWithAlpha(hex, alpha) {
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
 * ¿Está activo el destello de daño en el tick de render dado? Condición M1
 * EXPLÍCITA: el centinela -1 nunca destella; un render anterior al tick de la
 * mordida tampoco; la ventana es hitFlashSec.
 * @param {number} lastDamagedTick
 * @param {number} tickRef
 * @param {number} tickHz
 * @param {number} hitFlashSec
 * @returns {boolean}
 */
export function isHitFlashing(lastDamagedTick, tickRef, tickHz, hitFlashSec) {
  return lastDamagedTick >= 0
    && tickRef >= lastDamagedTick
    && (tickRef - lastDamagedTick) / tickHz < hitFlashSec;
}

/**
 * Círculo de la marca de orientación sobre el borde del dino hacia donde mira.
 * @param {{ xM: number, yM: number, sizeM: number, facingX: number, facingY: number }} dino
 * @param {FacingMarkerCfg} marker
 * @returns {{ xM: number, yM: number, rM: number, color: string }}
 */
export function facingMarkerOf(dino, marker) {
  return {
    xM: dino.xM + dino.facingX * marker.offsetFraction * dino.sizeM,
    yM: dino.yM + dino.facingY * marker.offsetFraction * dino.sizeM,
    rM: marker.radiusFraction * dino.sizeM,
    color: marker.color,
  };
}
