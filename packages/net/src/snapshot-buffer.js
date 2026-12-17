// @ts-check
/**
 * Buffer de snapshots por tiempo de servidor (puro, sin relojes: los tiempos
 * entran como números por parámetro). Guarda los últimos snapshotBufferSec
 * segundos de snapshots EN ORDEN (el filtro por tick descarta duplicados y
 * reordenados sin efecto), poda los viejos y samplea un tiempo de render:
 * por jugador, la posición y el growth se INTERPOLAN linealmente entre los dos
 * snapshots que rodean ese tiempo, y el resto de los campos (especie, salud,
 * stamina, hambre, sed, isDead, isSitting, canRun, orientación,
 * biteCooldownRemaining, lastDamagedTick) salen del snapshot más
 * reciente que no supere el tiempo de render (escalón). Casos de borde: (a) el
 * render supera al último snapshot → se mantiene la última posición (sin
 * extrapolar) y se cuenta como underrun; (b) el render es anterior al primer
 * snapshot → se usa el primero; (c) un hueco (pérdida) se interpola entre los
 * dos que lo rodean; (d) los jugadores aparecen desde su primera muestra (la
 * del snapshot de referencia) y desaparecen cuando el snapshot al que se llegó
 * ya no los contiene; (e) si dos muestras distan más que teleportDistanceM no
 * se interpola: se muestra la posición de la muestra nueva; (f) una ráfaga
 * tras un bloqueo se pone al día interpolando por tiempo de servidor.
 * El reinicio es EXPLÍCITO con reset() (nuevo welcome).
 */

/**
 * Forma estructural de sim/snapshot.js (sin importar de sim: net no depende).
 * @typedef {Object} PlayerSnapshot
 * @property {string} id
 * @property {string} species
 * @property {number[]} pos
 * @property {number} growth
 * @property {number} health
 * @property {number} stamina
 * @property {number} hunger
 * @property {number} thirst
 * @property {number} isDead
 * @property {number} isSitting
 * @property {number} canRun
 * @property {number} facingX
 * @property {number} facingY
 * @property {number} biteCooldownRemaining
 * @property {number} lastDamagedTick
 */

/**
 * @typedef {Object} GameSnapshot
 * @property {number} tick
 * @property {number} timeOfDay
 * @property {Array<{ id: string, remaining: number, respawnIn: number }>} foodNodes
 * @property {PlayerSnapshot[]} players
 */

/**
 * @typedef {Object} BufferSample
 * @property {PlayerSnapshot[]} players Muestra por jugador (posición y growth
 *   interpolados; el resto en escalón).
 * @property {boolean} underrun El tiempo de render supera al último snapshot.
 * @property {GameSnapshot | null} latest El snapshot más reciente (para nodos
 *   y timeOfDay, que NO se interpolan).
 * @property {number} count Snapshots vivos en el buffer.
 */

/**
 * @typedef {Object} SnapshotBuffer
 * @property {(tick: number, serverTimeSec: number, snapshot: GameSnapshot) => boolean} push
 *   Agrega un snapshot; false si se ignora (tick <= al último procesado).
 * @property {(renderTimeSec: number) => BufferSample} sample
 * @property {() => number} size
 * @property {() => void} reset Reinicio explícito (nuevo welcome).
 */

/**
 * @param {{ bufferSec: number, teleportDistanceM: number }} options
 * @returns {SnapshotBuffer}
 */
export function createSnapshotBuffer({ bufferSec, teleportDistanceM }) {
  if (!(bufferSec > 0)) {
    throw new TypeError('createSnapshotBuffer: bufferSec debe ser positivo');
  }
  /** @type {Array<{ tick: number, serverTimeSec: number, snapshot: GameSnapshot }>} */
  let entries = [];
  let lastTick = -Infinity;

  return {
    push(tick, serverTimeSec, snapshot) {
      if (!(tick > lastTick)) return false; // duplicado o reordenado: sin efecto
      lastTick = tick;
      entries.push({ tick, serverTimeSec, snapshot });
      const newest = entries[entries.length - 1].serverTimeSec;
      let cut = 0;
      while (entries.length - cut > 2 && entries[cut].serverTimeSec < newest - bufferSec) cut += 1;
      if (cut > 0) entries = entries.slice(cut);
      return true;
    },
    sample(renderTimeSec) {
      return sampleOn(entries, renderTimeSec, teleportDistanceM);
    },
    size() {
      return entries.length;
    },
    reset() {
      entries = [];
      lastTick = -Infinity;
    },
  };
}

/**
 * @param {GameSnapshot} snap
 * @param {string} id
 * @returns {PlayerSnapshot | null}
 */
function findIn(snap, id) {
  return snap.players.find((p) => p.id === id) ?? null;
}

/**
 * @param {Array<{ tick: number, serverTimeSec: number, snapshot: GameSnapshot }>} entries
 * @param {number} renderTimeSec
 * @param {number} teleportDistanceM
 * @returns {BufferSample}
 */
function sampleOn(entries, renderTimeSec, teleportDistanceM) {
  if (entries.length === 0) return { players: [], underrun: false, latest: null, count: 0 };
  const newest = entries[entries.length - 1];
  const underrun = renderTimeSec > newest.serverTimeSec;
  let stepIdx = -1;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].serverTimeSec <= renderTimeSec) {
      stepIdx = i;
      break;
    }
  }
  // Caso (b): render anterior al primer snapshot → se usa el primero.
  const first = stepIdx === -1;
  const step = first ? entries[0] : entries[stepIdx];
  const next = first ? entries[1] ?? null : entries[stepIdx + 1] ?? null;
  /** @type {PlayerSnapshot[]} */
  const players = [];
  for (const p of step.snapshot.players) {
    const to = next ? findIn(next.snapshot, p.id) : null;
    const hold = first || underrun || to === null;
    players.push(sampledPlayer(p, to, step.serverTimeSec, next ? next.serverTimeSec : 0, renderTimeSec, hold, teleportDistanceM));
  }
  return { players, underrun, latest: newest.snapshot, count: entries.length };
}

/**
 * @param {PlayerSnapshot} from
 * @param {PlayerSnapshot | null} to
 * @param {number} tFrom
 * @param {number} tTo
 * @param {number} t
 * @param {boolean} hold Sin interpolación (underrun, antes del primero, o sin
 *   muestra siguiente de este jugador).
 * @param {number} teleportDistanceM
 * @returns {PlayerSnapshot}
 */
function sampledPlayer(from, to, tFrom, tTo, t, hold, teleportDistanceM) {
  /** @type {PlayerSnapshot} */
  const out = {
    id: from.id, species: from.species,
    pos: [from.pos[0], from.pos[1]],
    growth: from.growth, health: from.health, stamina: from.stamina,
    hunger: from.hunger, thirst: from.thirst,
    isDead: from.isDead, isSitting: from.isSitting, canRun: from.canRun,
    facingX: from.facingX, facingY: from.facingY,
    biteCooldownRemaining: from.biteCooldownRemaining, lastDamagedTick: from.lastDamagedTick,
  };
  if (hold || to === null || !(tTo > tFrom)) return out;
  const u = Math.min(1, Math.max(0, (t - tFrom) / (tTo - tFrom)));
  const dx = to.pos[0] - from.pos[0];
  const dy = to.pos[1] - from.pos[1];
  if (Math.sqrt(dx * dx + dy * dy) > teleportDistanceM) {
    // Caso (e): salto grande (respawn o cambio de especie): sin interpolar.
    out.pos[0] = to.pos[0];
    out.pos[1] = to.pos[1];
  } else {
    out.pos[0] = from.pos[0] + dx * u;
    out.pos[1] = from.pos[1] + dy * u;
  }
  out.growth = from.growth + (to.growth - from.growth) * u;
  return out;
}
