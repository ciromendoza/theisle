// @ts-check
/**
 * ConfigRuntime: carga, valida y recarga en caliente los archivos de data/.
 * Crea un ConfigStore por JSON, le inyecta la lectura por fetch y los esquemas,
 * y escucha /__events (SSE) para revalidar cuando cambia algo en data/.
 * No contiene reglas de juego: solo lectura, validación y aviso de errores.
 */

import { ConfigStore } from '../../core/src/index.js';

  const FILES = ['entity', 'audio', 'sim', 'render', 'atlas'];

/**
 * @typedef {Object} RuntimeState
 * @property {string} baseUrl
 * @property {typeof fetch} fetchImpl
 * @property {((url: string) => EventSource) | undefined} eventSourceFactory
 * @property {Map<string, ConfigStore>} stores
 * @property {string[]} errorLog
 * @property {EventSource | null} source
 */

/**
 * @typedef {Object} ConfigRuntime
 * @property {() => Promise<void>} init Carga esquemas y configs; lanza si algo inicial es inválido.
 * @property {(name: string, path?: string) => any} get Valor actual (con defaults aplicados).
 * @property {(name: string, path: string, cb: (next: any, prev: any) => void) => void} onChange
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
 * @param {RuntimeState} state
 */
async function initStores(state) {
  for (const name of FILES) {
    const schema = await loadSchema(state, name);
    const fileName = `${name}.json`;
    const store = new ConfigStore({
      fileName,
      schema,
      read: () => fetchText(state, `data/${fileName}`),
    });
    store.onError((error) => rememberError(state, error.message));
    state.stores.set(name, store);
    await store.load();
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
    const store = state.stores.get(fileName.replace(/\.json$/, ''));
    if (store) void store.load();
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
    errorLog: [],
    source: null,
  };
  return {
    init: () => initStores(state),
    get: (name, path) => storeOf(state, name).get(path),
    onChange: (name, path, cb) => storeOf(state, name).onChange(path, cb),
    getErrors: () => state.errorLog.slice(),
    startWatching: () => startWatching(state),
    stopWatching: () => {
      state.source?.close();
      state.source = null;
    },
  };
}
