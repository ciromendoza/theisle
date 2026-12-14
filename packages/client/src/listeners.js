// @ts-check
/**
 * Registro y baja de listeners sobre un EventTarget (o doble de test).
 * attachListeners devuelve una función dispose que quita exactamente lo
 * agregado: el reemplazo del <canvas> por cambio de renderer no deja handlers
 * colgados del canvas viejo. Sin DOM: el target es cualquier objeto con
 * addEventListener/removeEventListener.
 */

/**
 * @typedef {Object} EventTargetLike
 * @property {(type: string, handler: (event: any) => void) => void} addEventListener
 * @property {(type: string, handler: (event: any) => void) => void} removeEventListener
 */

/**
 * @param {EventTargetLike} target
 * @param {Record<string, (event: any) => void>} spec Mapa tipo de evento -> handler.
 * @returns {() => void} dispose: quita todos los listeners registrados (idempotente).
 */
export function attachListeners(target, spec) {
  /** @type {Array<[string, (event: any) => void]>} */
  const attached = [];
  for (const [type, handler] of Object.entries(spec)) {
    target.addEventListener(type, handler);
    attached.push([type, handler]);
  }
  return () => {
    for (const [type, handler] of attached) target.removeEventListener(type, handler);
    attached.length = 0;
  };
}
