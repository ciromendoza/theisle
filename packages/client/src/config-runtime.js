// @ts-check
/**
 * ConfigRuntime (navegador): carga, valida y recarga en caliente los
 * archivos de data/ usando el pipeline de sim/src/config-load.js (lista de
 * archivos, parseo, esquema con defaults, reglas semánticas y
 * desempaquetado). Este módulo conserva solo lo del navegador: lectura por
 * fetch, un ConfigStore por JSON, escucha de /__events (SSE) y avisos al
 * overlay. Primera carga inválida → lanza (el juego no arranca); recarga
 * inválida → conserva la última config válida y muestra el error. Todo con
 * archivo y ruta.
 */

import { ConfigStore } from '../../core/src/index.js';
import {
  CONFIG_FILES,
  gameConfigsFrom,
  parseConfigText,
  checkConfigFile,
} from '../../sim/src/index.js';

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
 * Valor crudo vigente por nombre de archivo (ausente: undefined).
 * @param {RuntimeState} state
 * @param {string} name
 */
function rawOf(state, name) {
  try {
    return storeOf(state, name).get() ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Carga con reglas (pipeline de sim): parsear, validar esquema y semántica
 * contra la config vigente y recién entonces aplicar. Cualquier fallo va por
 * store.fail: lanza en la primera carga y conserva la última válida en
 * recarga.
 * @param {RuntimeState} state
 * @param {string} name
 * @returns {Promise<boolean>}
 */
async function loadWithRules(state, name) {
  const store = storeOf(state, name);
  const text = await fetchText(state, `data/${name}.json`);
  const parsed = parseConfigText(text);
  if (!parsed.ok) return store.fail(parsed.errors);
  const checked = checkConfigFile(name, parsed.value, state.schemas.get(name) ?? {}, (n) => rawOf(state, n));
  if (!checked.ok) return store.fail(checked.errors);
  return store.applyText(text);
}

/**
 * @param {RuntimeState} state
 */
async function initStores(state) {
  for (const name of CONFIG_FILES) {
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
    getConfigs: () => gameConfigsFrom((n) => rawOf(state, n)),
    getErrors: () => state.errorLog.slice(),
    startWatching: () => startWatching(state),
    stopWatching: () => {
      state.source?.close();
      state.source = null;
    },
  };
}
