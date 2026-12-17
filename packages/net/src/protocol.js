// @ts-check
/**
 * Protocolo de ISLE-LITE: mensajes JSON sobre WebSocket entre cliente y
 * servidor. Módulo puro y testeable: sin DOM, sin sockets y sin relojes.
 * `parseMessage` valida cada mensaje (tipo conocido, campos con tipo correcto,
 * tamaño máximo en bytes UTF-8) y devuelve el mensaje o un motivo de rechazo;
 * NUNCA lanza por datos malos. Los mensajes son:
 *
 * C→S  {"t":"join","protocolVersion":1,"species":"carnivoro_a"}   (species opcional)
 * C→S  {"t":"input","seq":0,"x":0,"y":0,"run":false,"interact":false,"sitToggle":false,"bite":false}
 * C→S  {"t":"ping","n":0}
 * S→C  {"t":"welcome","protocolVersion":1,"playerId":"jugador-1","configHash":"a1b2c3d4","tickHz":20,"snapshotHz":10}
 * S→C  {"t":"snapshot","snapshot":{...},"lastSeqs":{"jugador-1":5},"queueDepths":{"jugador-1":2}}
 * S→C  {"t":"pong","n":0}
 * S→C  {"t":"error","reason":"servidor lleno"}
 *
 * `protocolVersion` (entero, la constante PROTOCOL_VERSION de este módulo)
 * viaja en join y welcome. El servidor rechaza un join con versión distinta o
 * ausente: envía {"t":"error","reason":"protocolVersion"} y cierra; el cliente
 * muestra el motivo y no reintenta. El validador del parser exige el entero
 * en welcome y NO juzga el de join (la igualdad es semántica del servidor).
 *
 * Cola de entradas: el servidor encola cada `input` por jugador (orden de
 * seq; una entrada por paso de simulación; cola acotada por maxInputQueue y,
 * al llenarse, se descartan las más viejas; las seq repetidas o menores o
 * iguales que la última consumida se ignoran). En snapshot, `snapshot` es el
 * snapshot del host SIN TOCAR, `lastSeqs` es el acuse (por jugador, la seq de
 * la última entrada CONSUMIDA — 0 si aún no consumió ninguna) y `queueDepths`
 * (opcional) es la profundidad de la cola del servidor por jugador. Se
 * calculan al terminar el último paso de cada avance, y el snapshot se
 * serializa después: posición y acuse viajan consistentes. Los campos extra
 * de cada mensaje se ignoran.
 */

/**
 * Versión del protocolo de línea (M5b1: flag bite + protocolVersion). Subir
 * al cambiar el formato de los mensajes.
 */
export const PROTOCOL_VERSION = 1;

/** Tipos de mensaje conocidos, por dirección. */
export const CLIENT_MESSAGES = ['join', 'input', 'ping'];
export const SERVER_MESSAGES = ['welcome', 'snapshot', 'pong', 'error'];

/**
 * Tamaño en bytes UTF-8 de un texto (TextEncoder: API de conversión del
 * motor, disponible en Node y en el navegador).
 * @param {string} text
 * @returns {number}
 */
export function utf8Bytes(text) {
  return new TextEncoder().encode(text).length;
}

/**
 * @param {any} value
 * @returns {boolean}
 */
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * @param {any} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Valida lastSeqs: objeto plano con valores enteros >= 0.
 * @param {any} value
 * @returns {boolean}
 */
function isValidLastSeqs(value) {
  if (!isPlainObject(value)) return false;
  return Object.values(value).every((v) => Number.isInteger(v) && /** @type {number} */ (v) >= 0);
}

/**
 * Validadores por tipo: devuelven null si el mensaje es válido o el motivo de
 * rechazo (campo + motivo, estable para tests y logs).
 * @type {Record<string, (m: any) => string | null>}
 */
const VALIDATORS = {
  join(m) {
    if (m.species !== undefined && typeof m.species !== 'string') return 'campo invalido: join.species';
    return null;
  },
  input(m) {
    if (!Number.isInteger(m.seq) || m.seq < 0) return 'campo invalido: input.seq';
    if (!isFiniteNumber(m.x)) return 'campo invalido: input.x';
    if (!isFiniteNumber(m.y)) return 'campo invalido: input.y';
    if (typeof m.run !== 'boolean') return 'campo invalido: input.run';
    if (typeof m.interact !== 'boolean') return 'campo invalido: input.interact';
    if (typeof m.sitToggle !== 'boolean') return 'campo invalido: input.sitToggle';
    if (typeof m.bite !== 'boolean') return 'campo invalido: input.bite';
    return null;
  },
  ping(m) {
    if (!Number.isInteger(m.n)) return 'campo invalido: ping.n';
    return null;
  },
  welcome(m) {
    if (typeof m.playerId !== 'string' || m.playerId === '') return 'campo invalido: welcome.playerId';
    if (typeof m.configHash !== 'string') return 'campo invalido: welcome.configHash';
    if (!isFiniteNumber(m.tickHz) || m.tickHz <= 0) return 'campo invalido: welcome.tickHz';
    if (!isFiniteNumber(m.snapshotHz) || m.snapshotHz <= 0) return 'campo invalido: welcome.snapshotHz';
    if (!Number.isInteger(m.protocolVersion)) return 'campo invalido: welcome.protocolVersion';
    return null;
  },
  snapshot(m) {
    if (!isPlainObject(m.snapshot)) return 'campo invalido: snapshot.snapshot';
    if (!isValidLastSeqs(m.lastSeqs)) return 'campo invalido: snapshot.lastSeqs';
    if (m.queueDepths !== undefined && !isValidLastSeqs(m.queueDepths)) {
      return 'campo invalido: snapshot.queueDepths';
    }
    return null;
  },
  pong(m) {
    if (!Number.isInteger(m.n)) return 'campo invalido: pong.n';
    return null;
  },
  error(m) {
    if (typeof m.reason !== 'string') return 'campo invalido: error.reason';
    return null;
  },
};

/**
 * Parsea y valida un mensaje crudo. Devuelve el mensaje o el motivo de
 * rechazo; nunca lanza.
 * @param {string} raw Texto del mensaje (JSON).
 * @param {{ maxMessageBytes?: number }} [options] Límite de tamaño en bytes.
 * @returns {{ ok: true, msg: Record<string, any> } | { ok: false, reason: string }}
 */
export function parseMessage(raw, options = {}) {
  try {
    return parseSafe(raw, options);
  } catch {
    return { ok: false, reason: 'interno' };
  }
}

/**
 * @param {string} raw
 * @param {{ maxMessageBytes?: number }} options
 * @returns {{ ok: true, msg: Record<string, any> } | { ok: false, reason: string }}
 */
function parseSafe(raw, options) {
  if (typeof raw !== 'string') return { ok: false, reason: 'no es un texto' };
  const limit = options.maxMessageBytes;
  if (typeof limit === 'number' && utf8Bytes(raw) > limit) {
    return { ok: false, reason: 'supera maxMessageBytes' };
  }
  /** @type {any} */
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'JSON invalido' };
  }
  if (!isPlainObject(value)) return { ok: false, reason: 'no es un objeto' };
  const t = value.t;
  const validate = typeof t === 'string' ? VALIDATORS[t] : undefined;
  if (!validate) return { ok: false, reason: `tipo desconocido: ${JSON.stringify(t)}` };
  const reason = validate(value);
  return reason ? { ok: false, reason } : { ok: true, msg: value };
}
