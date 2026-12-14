// @ts-check
/**
 * ConfigStore: un almacén por archivo JSON de configuración.
 * No lee archivos por sí mismo: el cliente inyecta la función de lectura y el
 * esquema. Si la carga inicial falla, lanza (el juego no arranca). Si una
 * recarga falla, conserva la última configuración válida y expone el error.
 */

import { validateSchema, formatErrors } from './schema-validator.js';

/**
 * @typedef {import('./types.js').SchemaError} SchemaError
 */

/**
 * Error de lectura, parseo o validación de un archivo de configuración.
 */
export class ConfigError extends Error {
  /**
   * @param {string} fileName
   * @param {SchemaError[]} errors
   */
  constructor(fileName, errors) {
    super(formatErrors(fileName, errors));
    this.name = 'ConfigError';
    this.fileName = fileName;
    this.errors = errors;
  }
}

/**
 * @typedef {Object} ConfigStoreOptions
 * @property {string} fileName Nombre para los mensajes de error, p. ej. "entity.json".
 * @property {any} schema Esquema JSON (subconjunto soportado por validateSchema).
 * @property {() => (string | Promise<string>)} read Devuelve el texto JSON del archivo.
 */

/**
 * @typedef {(next: any, prev: any) => void} ChangeCallback
 * @typedef {(error: ConfigError) => void} ErrorCallback
 */

export class ConfigStore {
  /**
   * @param {ConfigStoreOptions} options
   */
  constructor({ fileName, schema, read }) {
    this.fileName = fileName;
    this._schema = schema;
    this._read = read;
    /** @type {any} */
    this._value = null;
    /** @type {ConfigError | null} */
    this.lastError = null;
    this._loaded = false;
    /** @type {Array<{ path: string, cb: ChangeCallback }>} */
    this._watchers = [];
    /** @type {ErrorCallback[]} */
    this._errorWatchers = [];
  }

  /**
   * Valor actual. Con `path` devuelve el valor en esa ruta con puntos
   * ("events.beacon.gain"); sin `path`, la config completa.
   * @param {string} [path]
   * @returns {any}
   */
  get(path) {
    return path ? getPath(this._value, path) : this._value;
  }

  /**
   * Notifica cuando el valor de `path` cambia tras una recarga exitosa.
   * @param {string} path Ruta con puntos; "" observa la config completa.
   * @param {ChangeCallback} cb
   */
  onChange(path, cb) {
    this._watchers.push({ path, cb });
  }

  /**
   * Notifica cuando una recarga inválida conserva la última config válida.
   * @param {ErrorCallback} cb
   */
  onError(cb) {
    this._errorWatchers.push(cb);
  }

  /**
   * Lee, parsea, valida y aplica. Primera carga inválida: lanza ConfigError.
   * Recarga inválida: devuelve false, conserva la última válida y avisa.
   * @returns {Promise<boolean>}
   */
  async load() {
    let text;
    try {
      text = await this._read();
    } catch (cause) {
      throw new ConfigError(this.fileName, [
        { path: '', message: `no se pudo leer el archivo (${String(cause?.message ?? cause)})` },
      ]);
    }
    return this.applyText(text);
  }

  /**
   * @param {string} text
   * @returns {boolean}
   */
  applyText(text) {
    /** @type {any} */
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (cause) {
      return this.fail([{ path: '', message: `JSON con sintaxis invalida (${String(cause?.message ?? cause)})` }]);
    }
    const result = validateSchema(parsed, this._schema);
    if (!result.ok) return this.fail(result.errors);
    const prev = this._value;
    this._value = result.value;
    this.lastError = null;
    this._loaded = true;
    if (prev !== null) this._notify(prev, result.value);
    return true;
  }

  /**
   * @param {SchemaError[]} errors
   * @returns {false}
   */
  fail(errors) {
    const error = new ConfigError(this.fileName, errors);
    if (!this._loaded) throw error;
    this.lastError = error;
    for (const cb of this._errorWatchers) cb(error);
    return false;
  }

  /**
   * @param {any} prev
   * @param {any} next
   */
  _notify(prev, next) {
    for (const { path, cb } of this._watchers) {
      const before = path ? getPath(prev, path) : prev;
      const after = path ? getPath(next, path) : next;
      if (JSON.stringify(before) !== JSON.stringify(after)) cb(after, before);
    }
  }
}

/**
 * @param {any} value
 * @param {string} path
 * @returns {any}
 */
function getPath(value, path) {
  let current = value;
  for (const key of path.split('.')) {
    if (current === null || current === undefined) return undefined;
    current = Array.isArray(current) && /^\d+$/.test(key) ? current[Number(key)] : current[key];
  }
  return current;
}
