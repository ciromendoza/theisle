// @ts-check
/**
 * HUD del dino: barras de salud, stamina, hambre y sed; % de growth, etapa,
 * la hora del mundo con la fase del día ("HH:MM · fase"), el aviso MUERTO y la
 * línea de mordida (lista / recarga con el tiempo restante; M5b1). Los ids del
 * DOM viven en index.html: hud-health, hud-stamina, hud-hunger,
 * hud-thirst, hud-growth, hud-stage, hud-clock, hud-bite, hud-status. El
 * umbral de tinte cálido de las barras bajas vive en data/render.json
 * (hud.lowRatio, default en su esquema) y llega por parámetro: se lee en cada
 * frame y así el hot reload surte efecto sin tocar este módulo. El HUD en DOM
 * no se tiñe.
 */

/**
 * @typedef {Object} Hud Elements del HUD por id.
 * @property {HTMLElement} health
 * @property {HTMLElement} stamina
 * @property {HTMLElement} hunger
 * @property {HTMLElement} thirst
 * @property {HTMLElement} growth
 * @property {HTMLElement} stage
 * @property {HTMLElement} species
 * @property {HTMLElement} clock
 * @property {HTMLElement} bite
 * @property {HTMLElement} hint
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
 * @property {boolean} isSitting
 * @property {string} species Nombre de la especie del jugador.
 * @property {string} clock Hora del mundo ya formateada ("HH:MM").
 * @property {string} phaseName Nombre de la fase del día.
 * @property {number} biteCooldownSec Recarga restante de la mordida (s; 0 = lista).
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
    species: doc.getElementById('hud-species'),
    clock: doc.getElementById('hud-clock'),
    bite: doc.getElementById('hud-bite'),
    hint: doc.getElementById('hud-hint'),
    status: doc.getElementById('hud-status'),
  };
  for (const [key, el] of Object.entries(els)) {
    if (!el) throw new Error(`falta el elemento del HUD ${key} en index.html`);
  }
  return /** @type {Hud} */ (els);
}

/**
 * Pinta el HUD con el estado del jugador. La pista de interacción no se
 * muestra con el dino muerto. La línea de mordida muestra readyText cuando la
 * recarga terminó y, si no, "cooldownPrefix (X.Xs)" con el tiempo restante.
 * @param {Hud} hud
 * @param {HudPlayer} player
 * @param {number} lowRatio Umbral de tinte cálido (data/render.json → hud.lowRatio).
 * @param {string} hint Pista de interacción ("E: beber" | "E: comer" | "").
 * @param {{ readyText: string, cooldownPrefix: string }} biting Textos (render.json → bitingHud).
 */
export function drawHud(hud, player, lowRatio, hint, biting) {
  setBar(hud.health, player.health, player.maxHealth, lowRatio);
  setBar(hud.stamina, player.stamina, player.maxStamina, lowRatio);
  setBar(hud.hunger, player.hunger, player.maxHunger, lowRatio);
  setBar(hud.thirst, player.thirst, player.maxThirst, lowRatio);
  hud.growth.textContent = `${Math.round(player.growth * 100)}%`;
  hud.stage.textContent = player.stage;
  hud.species.textContent = player.species;
  hud.clock.textContent = player.clock ? `${player.clock} · ${player.phaseName}` : '';
  hud.bite.textContent = player.biteCooldownSec > 0
    ? `${biting.cooldownPrefix} (${player.biteCooldownSec.toFixed(1)}s)`
    : biting.readyText;
  hud.hint.textContent = player.isDead ? '' : hint;
  hud.status.textContent = player.isDead ? 'MUERTO' : player.isSitting ? 'SENTADO' : '';
}

/**
 * @param {HTMLElement} el
 * @param {number} value
 * @param {number} max
 * @param {number} lowRatio
 */
function setBar(el, value, max, lowRatio) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  el.style.width = `${ratio * 100}%`;
  el.classList.toggle('hot', ratio < lowRatio);
}
