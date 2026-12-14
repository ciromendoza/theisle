// @ts-check
/**
 * Empaquetado de instancias para el renderer WebGL2: un único Float32Array
 * intercalado con 13 floats por instancia, en este orden:
 * x, y, ancho, alto (metros), u0, v0, u1, v1 (textura), r, g, b, a, forma.
 * forma = 0: quad con textura (el rectángulo sólido usa el texel blanco);
 * forma = 1: círculo dibujado en el fragment shader.
 * Lógica pura, sin WebGL ni DOM: la capacidad llega por parámetro y el flush
 * se dispara exactamente al intentar agregar una instancia con el buffer lleno.
 */

/** Floats por instancia en el buffer intercalado. */
export const INSTANCE_FLOATS = 13;

/**
 * @typedef {Object} Instance
 * @property {number} xM Centro x en metros.
 * @property {number} yM Centro y en metros.
 * @property {number} wM Ancho en metros.
 * @property {number} hM Alto en metros.
 * @property {number} u0
 * @property {number} v0
 * @property {number} u1
 * @property {number} v1
 * @property {number} r
 * @property {number} g
 * @property {number} b
 * @property {number} a
 * @property {number} shape 0 = quad con textura, 1 = círculo.
 */

/**
 * Escribe la instancia `i` en `arr`, en i * INSTANCE_FLOATS.
 * @param {Float32Array} arr
 * @param {number} i
 * @param {Instance} inst
 * @returns {void}
 */
export function packInstance(arr, i, inst) {
  const o = i * INSTANCE_FLOATS;
  arr[o] = inst.xM;
  arr[o + 1] = inst.yM;
  arr[o + 2] = inst.wM;
  arr[o + 3] = inst.hM;
  arr[o + 4] = inst.u0;
  arr[o + 5] = inst.v0;
  arr[o + 6] = inst.u1;
  arr[o + 7] = inst.v1;
  arr[o + 8] = inst.r;
  arr[o + 9] = inst.g;
  arr[o + 10] = inst.b;
  arr[o + 11] = inst.a;
  arr[o + 12] = inst.shape;
}

/**
 * @typedef {Object} InstanceBatch
 * @property {(inst: Instance) => void} push Agrega una instancia; con el
 *   buffer lleno hace flush(onFlush con la capacidad exacta) y sigue.
 * @property {() => void} flush Vacía las instancias pendientes; sin efecto si
 *   está vacío.
 * @property {() => number} count Instancias pendientes en el buffer.
 * @property {Float32Array} data Buffer intercalado (capacity * 13 floats).
 */

/**
 * @param {{ capacity: number, onFlush: (data: Float32Array, count: number) => void }} options
 *   `capacity` es la capacidad del lote (en render.json: maxInstancesPerBatch);
 *   `onFlush(data, count)` recibe el buffer con `count` instancias válidas.
 * @returns {InstanceBatch}
 */
export function createInstanceBatch({ capacity, onFlush }) {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new Error('capacity debe ser un entero >= 1');
  }
  const data = new Float32Array(capacity * INSTANCE_FLOATS);
  let count = 0;
  return {
    data,
    count: () => count,
    push(inst) {
      if (count === capacity) {
        onFlush(data, count);
        count = 0;
      }
      packInstance(data, count, inst);
      count += 1;
    },
    flush() {
      if (count === 0) return;
      onFlush(data, count);
      count = 0;
    },
  };
}
