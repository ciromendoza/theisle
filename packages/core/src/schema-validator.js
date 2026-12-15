// @ts-check
/**
 * Validador de un subconjunto estándar de JSON Schema.
 * Soporta: type (object, array, string, number, integer, boolean), required,
 * properties, additionalProperties (false, true o un esquema: cada clave
 * dinámica se valida contra él con su ruta completa y con sus defaults),
 * items, minItems, maxItems, enum, minimum, maximum y default.
 * Aplica los defaults del esquema al validar: los valores por defecto viven
 * en el esquema, nunca en el código. Los errores indican ruta y motivo.
 */

/**
 * @typedef {import('./types.js').SchemaError} SchemaError
 * @typedef {import('./types.js').ValidationResult} ValidationResult
 */

const SUPPORTED_TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean']);

/**
 * Valida `value` contra `schema` y devuelve el valor con defaults aplicados.
 * @param {any} value
 * @param {any} schema
 * @returns {ValidationResult}
 */
export function validateSchema(value, schema) {
  /** @type {SchemaError[]} */
  const errors = [];
  const out = validateNode(value, schema, '', errors);
  return { ok: errors.length === 0, errors, value: out };
}

/**
 * Da formato legible a los errores, con nombre de archivo y ruta.
 * @param {string} fileName
 * @param {SchemaError[]} errors
 * @returns {string}
 */
export function formatErrors(fileName, errors) {
  return errors
    .map((e) => `${e.file ?? fileName}${e.path ? ' -> ' + e.path : ''}: ${e.message}`)
    .join('\n');
}

/**
 * @param {string} path
 * @param {string} message
 * @returns {SchemaError}
 */
function err(path, message) {
  return { path, message };
}

/**
 * @param {string} path
 * @param {string} key
 * @returns {string}
 */
function join(path, key) {
  return path ? `${path}.${key}` : key;
}

/**
 * @param {any} value
 * @returns {string}
 */
function describeType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/**
 * @param {any} value
 * @returns {any}
 */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * @param {any} value
 * @param {string} type
 * @returns {boolean}
 */
function matchesType(value, type) {
  switch (type) {
    case 'object': return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'array': return Array.isArray(value);
    case 'string': return typeof value === 'string';
    case 'boolean': return typeof value === 'boolean';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'integer': return typeof value === 'number' && Number.isInteger(value);
    default: return false;
  }
}

/**
 * @param {any} value
 * @param {any} schema
 * @param {string} path
 * @param {SchemaError[]} errors
 * @returns {any} valor con defaults aplicados
 */
function validateNode(value, schema, path, errors) {
  const type = schema.type;
  if (typeof type !== 'string' || !SUPPORTED_TYPES.has(type)) {
    errors.push(err(path, `tipo de esquema no soportado: ${JSON.stringify(type)}`));
    return value;
  }
  if (!matchesType(value, type)) {
    errors.push(err(path, `se esperaba ${type}, llego ${describeType(value)}`));
    return value;
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((o) => o === value)) {
    errors.push(err(path, `valor no permitido; opciones: ${schema.enum.join(', ')}`));
    return value;
  }
  if (type === 'number' || type === 'integer') {
    validateNumber(value, schema, path, errors);
    return value;
  }
  if (type === 'object') return validateObject(value, schema, path, errors);
  if (type === 'array') return validateArray(value, schema, path, errors);
  return value;
}

/**
 * @param {number} value
 * @param {any} schema
 * @param {string} path
 * @param {SchemaError[]} errors
 */
function validateNumber(value, schema, path, errors) {
  if (typeof schema.minimum === 'number' && value < schema.minimum) {
    errors.push(err(path, `valor ${value} por debajo del minimo ${schema.minimum}`));
  }
  if (typeof schema.maximum === 'number' && value > schema.maximum) {
    errors.push(err(path, `valor ${value} por encima del maximo ${schema.maximum}`));
  }
}

/**
 * @param {Record<string, any>} value
 * @param {any} schema
 * @param {string} path
 * @param {SchemaError[]} errors
 * @returns {Record<string, any>}
 */
function validateObject(value, schema, path, errors) {
  const props = schema.properties ?? {};
  /** @type {Record<string, any>} */
  const out = { ...value };
  for (const key of schema.required ?? []) {
    if (!(key in value)) errors.push(err(join(path, key), 'falta la propiedad requerida'));
  }
  for (const [key, sub] of Object.entries(props)) {
    const subPath = join(path, key);
    if (key in value) {
      out[key] = validateNode(value[key], sub, subPath, errors);
    } else if ('default' in sub) {
      out[key] = validateNode(clone(sub.default), sub, subPath, errors);
    }
  }
  const extra = schema.additionalProperties;
  if (extra === false) {
    for (const key of Object.keys(value)) {
      if (!(key in props)) errors.push(err(join(path, key), 'propiedad no permitida'));
    }
  } else if (extra && typeof extra === 'object') {
    // Claves dinámicas: cada una se valida contra el esquema `extra`, con la
    // ruta completa (p. ej. species.carnivoro_a.stats.health.max) y defaults.
    for (const key of Object.keys(value)) {
      if (key in props) continue;
      out[key] = validateNode(value[key], extra, join(path, key), errors);
    }
  }
  return out;
}

/**
 * @param {any[]} value
 * @param {any} schema
 * @param {string} path
 * @param {SchemaError[]} errors
 * @returns {any[]}
 */
function validateArray(value, schema, path, errors) {
  if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
    errors.push(err(path, `el arreglo tiene ${value.length} items; el minimo es ${schema.minItems}`));
  }
  if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
    errors.push(err(path, `el arreglo tiene ${value.length} items; el maximo es ${schema.maxItems}`));
  }
  if (!schema.items || typeof schema.items !== 'object') {
    errors.push(err(path, 'el esquema del arreglo no declara "items"'));
    return value.slice();
  }
  return value.map((item, i) => validateNode(item, schema.items, `${path}[${i}]`, errors));
}
