// @ts-check
/**
 * HUD del dino: barras de salud, stamina, hambre y sed; % de growth, etapa y
 * el aviso MUERTO. Los ids del DOM viven en index.html: hud-health,
 * hud-stamina, hud-hunger, hud-thirst, hud-growth, hud-stage, hud-status.
 */

/** Umbral de tinte cálido para barras bajas (presentación, no regla de juego). */
const HUD_LOW_RATIO = 0.25;

/**
 * @typedef {Object} Hud Elements del HUD por id.
 * @property {HTMLElement} health
 * @property {HTMLElement} stamina
 * @property {HTMLElement} hunger
 * @property {HTMLElement} thirst
 * @property {HTMLElement} growth
 * @property {HTMLElement} stage
 * @property {HTMLElement} status
 */

/**
 * @typedef {Object} HudPlayer
 * @property {number} health
 * @property {number} maxHealth
 * @property {number} stamina
 * @property {number} maxStamina
 * @property {number} hunger
 * @property {number} maxHunger
 * @property {number} thirst
 * @property {number} maxThirst
 * @property {number} growth
 * @property {string} stage
 * @property {boolean} isDead
 */

/**
 * Busca los elementos del HUD en el documento. Las llamadas son con id literal
 * para que el test de ids de index.html las cubra.
 * @param {Document} [doc]
 * @returns {Hud}
 */
export function createHud(doc = document) {
  /** @type {Record<string, HTMLElement | null>} */
  const els = {
    health: doc.getElementById('hud-health'),
    stamina: doc.getElementById('hud-stamina'),
    hunger: doc.getElementById('hud-hunger'),
    thirst: doc.getElementById('hud-thirst'),
    growth: doc.getElementById('hud-growth'),
    stage: doc.getElementById('hud-stage'),
    status: doc.getElementById('hud-status'),
  };
  for (const [key, el] of Object.entries(els)) {
    if (!el) throw new Error(`falta el elemento del HUD ${key} en index.html`);
  }
  return /** @type {Hud} */ (els);
}

/**
 * Pinta el HUD con el estado del jugador.
 * @param {Hud} hud
 * @param {HudPlayer} player
 */
export function drawHud(hud, player) {
  setBar(hud.health, player.health, player.maxHealth);
  setBar(hud.stamina, player.stamina, player.maxStamina);
  setBar(hud.hunger, player.hunger, player.maxHunger);
  setBar(hud.thirst, player.thirst, player.maxThirst);
  hud.growth.textContent = `${Math.round(player.growth * 100)}%`;
  hud.stage.textContent = player.stage;
  hud.status.textContent = player.isDead ? 'MUERTO' : '';
}

/**
 * @param {HTMLElement} el
 * @param {number} value
 * @param {number} max
 */
function setBar(el, value, max) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  el.style.width = `${ratio * 100}%`;
  el.classList.toggle('hot', ratio < HUD_LOW_RATIO);
}
