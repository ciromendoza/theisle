// @ts-check
/**
 * Reloj de día/noche y muestreo de la luz: módulos puros, sin DOM, sin red ni
 * relojes propios (todo el tiempo entra por parámetro). El reloj guarda la
 * fracción `timeOfDay` (0 a 1) y avanza dt / dayLengthSec por paso fijo dando
 * la vuelta al pasar de 1; `startTimeOfDay` solo se aplica al crear el reloj
 * (un cambio en caliente no lo mueve) y si `dayLengthSec` cambia en caliente
 * se conserva la fracción actual. El muestreo interpola color (por canal) y
 * alpha entre keyframes, con la vuelta del último al primero; el parseo de
 * colores hex vive acá, puro.
 */

/** @typedef {import('./curves.js').DayNightConfig} DayNightConfig */
/** @typedef {import('./curves.js').DayNightKeyframe} DayNightKeyframe */

/**
 * Parseo de #rrggbb a [r, g, b] en 0..255; hex inválido → null.
 * @param {string} hex
 * @returns {[number, number, number] | null}
 */
export function parseHexColor(hex) {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex ?? '');
  if (!m) return null;
  return [
    parseInt(m[1].slice(0, 2), 16),
    parseInt(m[1].slice(2, 4), 16),
    parseInt(m[1].slice(4, 6), 16),
  ];
}

/**
 * Un canal de color a dos hexadecimales con relleno de ceros.
 * @param {number} n
 * @returns {string}
 */
function hex2(n) {
  return Math.round(n).toString(16).padStart(2, '0');
}

/**
 * Reloj del mundo con estado `timeOfDay`. `tick(dt)` suma dt/dayLengthSec y da
 * la vuelta al pasar de 1; el orden por tick del dino no cambia y el reloj
 * sigue corriendo con el dino muerto.
 * @param {() => GameConfigs} getGameConfigs
 * @returns {{ timeOfDay: number, tick: (dt: number) => void }}
 */
export function createDayClock(getGameConfigs) {
  const initial = getGameConfigs().daynight;
  const clock = {
    timeOfDay: initial && typeof initial.startTimeOfDay === 'number' ? initial.startTimeOfDay : 0,
    /**
     * @param {number} dt
     */
    tick(dt) {
      const cfg = getGameConfigs().daynight;
      if (!cfg || !(cfg.dayLengthSec > 0)) return;
      clock.timeOfDay = (clock.timeOfDay + dt / cfg.dayLengthSec) % 1;
    },
  };
  return clock;
}

/**
 * Muestreo del tinte para un timeOfDay: interpola color (por canal) y alpha
 * entre keyframes; el último keyframe interpola hacia el primero dando la
 * vuelta. phaseName es el name del keyframe que empezó más recientemente.
 * Sin keyframes → null (no hay tinte).
 * @param {number} timeOfDay
 * @param {DayNightKeyframe[]} keyframes
 * @returns {{ color: string, alpha: number, phaseName: string } | null}
 */
export function sampleLight(timeOfDay, keyframes) {
  if (!Array.isArray(keyframes) || keyframes.length === 0) return null;
  const first = keyframes[0];
  if (keyframes.length === 1) {
    return { color: first.color, alpha: first.alpha, phaseName: first.name };
  }
  const t = timeOfDay >= 0 && timeOfDay < 1 ? timeOfDay : ((timeOfDay % 1) + 1) % 1;
  let from = keyframes[keyframes.length - 1];
  let to = first;
  for (let i = 0; i < keyframes.length - 1; i += 1) {
    if (t >= keyframes[i].t && t < keyframes[i + 1].t) {
      from = keyframes[i];
      to = keyframes[i + 1];
      break;
    }
  }
  const span = (to.t - from.t + 1) % 1;
  const k = span > 0 ? ((t - from.t + 1) % 1) / span : 0;
  const ca = parseHexColor(from.color);
  const cb = parseHexColor(to.color);
  if (!ca || !cb) return { color: from.color, alpha: from.alpha, phaseName: from.name };
  const color = `#${hex2(ca[0] + (cb[0] - ca[0]) * k)}${hex2(ca[1] + (cb[1] - ca[1]) * k)}${hex2(ca[2] + (cb[2] - ca[2]) * k)}`;
  const alpha = from.alpha + (to.alpha - from.alpha) * k;
  return { color, alpha, phaseName: from.name };
}

/**
 * Hora del HUD para un timeOfDay (24 h): horas 0..23 y minutos 0..59 según
 * hourAtZero (la hora del HUD cuando timeOfDay es 0). Se redondea al segundo
 * (inmune al ruido f64 en los bordes de minuto) y se trunca al minuto.
 * @param {number} timeOfDay
 * @param {number} hourAtZero
 * @returns {{ hours: number, minutes: number }}
 */
export function timeOfDayToClock(timeOfDay, hourAtZero) {
  const totalSeconds = Math.round(hourAtZero * 3600 + timeOfDay * 86400);
  const minutesOfDay = Math.floor(totalSeconds / 60) % (24 * 60);
  return {
    hours: Math.floor(minutesOfDay / 60),
    minutes: minutesOfDay % 60,
  };
}

/**
 * Hora formateada para el HUD: "HH:MM" con relleno de ceros.
 * @param {{ hours: number, minutes: number }} clock
 * @returns {string}
 */
export function formatClock(clock) {
  return `${String(clock.hours).padStart(2, '0')}:${String(clock.minutes).padStart(2, '0')}`;
}
