// @ts-check
/**
 * ConfigRuntime: carga, valida y recarga en caliente los archivos de data/.
 * Crea un ConfigStore por JSON, le inyecta la lectura por fetch y el esquema,
 * y escucha /__events (SSE) para revalidar cuando cambia algo en data/.
 * Además del esquema, los archivos de juego pasan por las reglas semánticas
 * (checkGameConfig de sim) contra la config vigente ANTES de aplicarse:
 * primera carga inválida → ConfigError (el juego no arranca); recarga
 * inválida → conserva la última config válida y muestra el error.
 */

import { ConfigStore, validateSchema } from '../../core/src/index.js';
import { checkGameConfig } from '../../sim/src/index.js';

/** Archivos de data/ que administra el runtime, en orden de carga inicial. */
const FILES = ['sim', 'entity', 'species', 'curves', 'metabolism', 'foods', 'world', 'terrain', 'map', 'daynight', 'audio', 'render', 'atlas'];

/** Archivos cuyo contenido alimenta las reglas semánticas del juego. */
const GAME_FILES = ['entity', 'species', 'curves', 'metabolism', 'foods', 'world', 'terrain', 'map', 'daynight', 'sim', 'render'];

/** @typedef {import('../../sim/src/curves.js').GameConfigs} GameConfigs */

/**
 * @typedef {Object} RuntimeState
 * @property {string} baseUrl
 * @property {typeof fetch} fetchImpl
 * @property {((url: string) => EventSource) | undefined} eventSourceFactory
 * @property {Map<string, ConfigStore>} stores
 * @property {Map<string, any>} schemas Esquemas ya cargados, por nombre de archivo.
 * @property {string[]} errorLog
 * @property {EventSource | null} source
 */

/**
 * @typedef {Object} ConfigRuntime
 * @property {() => Promise<void>} init Carga esquemas y configs; lanza si algo inicial es inválido.
 * @property {(name: string, path?: string) => any} get Valor actual (con defaults aplicados).
 * @property {(name: string, path: string, cb: (next: any, prev: any) => void) => void} onChange
 * @property {() => GameConfigs} getConfigs Config de juego para los sistemas (mapa de especies desempaquetado).
 * @property {() => string[]} getErrors Errores de recarga acumulados (para el overlay).
 * @property {() => void} startWatching Suscribe /__events y recarga al cambiar data/; sin SSE se desactiva en silencio.
 * @property {() => void} stopWatching
 */

/**
 * @param {RuntimeState} state
 * @param {string} message
 */
function rememberError(state, message) {
  state.errorLog.push(message);
  if (state.errorLog.length > 20) state.errorLog.shift();
}

/**
 * Une la base con una ruta relativa sin duplicar ni perder la barra.
 * @param {string} base
 * @param {string} relPath
 * @returns {string}
 */
function joinUrl(base, relPath) {
  if (!base) return relPath;
  const rel = relPath.replace(/^\/+/, '');
  return base.endsWith('/') ? base + rel : `${base}/${rel}`;
}

/**
 * @param {RuntimeState} state
 * @param {string} relPath
 * @returns {Promise<string>}
 */
async function fetchText(state, relPath) {
  const res = await state.fetchImpl(joinUrl(state.baseUrl, relPath), { cache: 'no-store' });
  if (!res.ok) throw new Error(`no se pudo leer ${relPath} (HTTP ${res.status})`);
  // Tolera un BOM (U+FEFF) al inicio del texto servido.
  return (await res.text()).replace(/^\uFEFF/, '');
}

/**
 * @param {RuntimeState} state
 * @param {string} name
 * @returns {Promise<any>}
 */
async function loadSchema(state, name) {
  const relPath = `data/schema/${name}.schema.json`;
  const text = await fetchText(state, relPath);
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new Error(`${relPath}: JSON con sintaxis invalida (${String(cause?.message ?? cause)})`);
  }
}

/**
 * @param {RuntimeState} state
 * @param {string} name
 * @returns {ConfigStore}
 */
function storeOf(state, name) {
  const store = state.stores.get(name);
  if (!store) throw new Error(`config desconocida: ${name}`);
  return store;
}

/**
 * Config de juego vigente con las formas que esperan los sistemas: el mapa de
 * especies viene desempaquetado de species.json. Tolera archivos aún no
 * cargados (las reglas semánticas se saltan lo ausente).
 * @param {RuntimeState} state
 * @returns {GameConfigs}
 */
function gameConfigsOf(state) {
  /** @param {string} name */
  const raw = (name) => {
    try {
      return storeOf(state, name).get() ?? undefined;
    } catch {
      return undefined;
    }
  };
  const speciesRaw = raw('species');
  const foodsRaw = raw('foods');
  const terrainRaw = raw('terrain');
  return {
    entity: raw('entity'),
    species: speciesRaw ? speciesRaw.species : undefined,
    curves: raw('curves'),
    metabolism: raw('metabolism'),
    foods: foodsRaw ? foodsRaw.foods : undefined,
    world: raw('world'),
    terrain: terrainRaw ? terrainRaw.terrains : undefined,
    map: raw('map'),
    daynight: raw('daynight'),
    sim: raw('sim'),
    render: raw('render'),
  };
}

/**
 * Carga con reglas: parsear, validar esquema, chequear la semántica del juego
 * contra la config vigente y recién entonces aplicar. Cualquier fallo va por
 * store.fail: lanza en la primera carga y conserva la última válida en recarga.
 * @param {RuntimeState} state
 * @param {string} name
 * @returns {Promise<boolean>}
 */
async function loadWithRules(state, name) {
  const store = storeOf(state, name);
  const text = await fetchText(state, `data/${name}.json`);
  /** @type {any} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    return store.fail([
      { path: '', message: `JSON con sintaxis invalida (${String(cause?.message ?? cause)})` },
    ]);
  }
  const result = validateSchema(parsed, state.schemas.get(name) ?? {});
  if (!result.ok) return store.fail(result.errors);
  if (GAME_FILES.includes(name)) {
    const candidate = /** @type {any} */ (gameConfigsOf(state));
    if (name === 'entity') candidate.entity = parsed;
    if (name === 'species') candidate.species = parsed.species;
    if (name === 'curves') candidate.curves = parsed;
    if (name === 'metabolism') candidate.metabolism = parsed;
    if (name === 'foods') candidate.foods = parsed.foods;
    if (name === 'world') candidate.world = parsed;
    if (name === 'terrain') candidate.terrain = parsed.terrains;
    if (name === 'map') candidate.map = parsed;
    if (name === 'daynight') candidate.daynight = parsed;
    if (name === 'sim') candidate.sim = parsed;
    if (name === 'render') candidate.render = parsed;
    const sem = checkGameConfig(candidate);
    if (!sem.ok) return store.fail(sem.errors.map((e) => ({ file: e.file, path: e.path, message: e.message })));
  }
  return store.applyText(text);
}

/**
 * @param {RuntimeState} state
 */
async function initStores(state) {
  for (const name of FILES) {
    const schema = await loadSchema(state, name);
    state.schemas.set(name, schema);
    const store = new ConfigStore({
      fileName: `${name}.json`,
      schema,
      read: () => fetchText(state, `data/${name}.json`),
    });
    store.onError((error) => rememberError(state, error.message));
    state.stores.set(name, store);
    await loadWithRules(state, name);
  }
}

/**
 * @param {RuntimeState} state
 */
function startWatching(state) {
  /** @type {EventSource} */
  let source;
  try {
    const make = state.eventSourceFactory ?? ((url) => new EventSource(url));
    source = make(joinUrl(state.baseUrl, '/__events'));
  } catch {
    // Sitio estático sin /__events: hot reload desactivado en silencio.
    return;
  }
  state.source = source;
  source.addEventListener('config-changed', (event) => {
    const fileName = String(/** @type {MessageEvent} */ (event).data);
    const name = fileName.replace(/\.json$/, '');
    if (state.stores.has(name)) {
      void loadWithRules(state, name).catch((cause) => {
        rememberError(state, cause instanceof Error ? cause.message : String(cause));
      });
    }
  });
  source.addEventListener('error', () => {
    // Sin SSE (producción): se cierra y queda desactivado, sin errores.
    source.close();
    if (state.source === source) state.source = null;
  });
}

/**
 * `fetch` se captura con bind: un fetch nativo suelto pierde el `this` y el
 * navegador lanza "Illegal invocation" al llamarlo como método de otro objeto.
 * @param {{ baseUrl?: string, fetchImpl?: typeof fetch, eventSourceFactory?: (url: string) => EventSource }} [options]
 * @returns {ConfigRuntime}
 */
export function createConfigRuntime({ baseUrl = '', fetchImpl = globalThis.fetch.bind(globalThis), eventSourceFactory } = {}) {
  /** @type {RuntimeState} */
  const state = {
    baseUrl,
    fetchImpl,
    eventSourceFactory,
    stores: new Map(),
    schemas: new Map(),
    errorLog: [],
    source: null,
  };
  return {
    init: () => initStores(state),
    get: (name, path) => storeOf(state, name).get(path),
    onChange: (name, path, cb) => storeOf(state, name).onChange(path, cb),
    getConfigs: () => gameConfigsOf(state),
    getErrors: () => state.errorLog.slice(),
    startWatching: () => startWatching(state),
    stopWatching: () => {
      state.source?.close();
      state.source = null;
    },
  };
}
