// @ts-check
/**
 * ISLE-LITE core: ECS, RNG sembrable, validador de esquemas y ConfigStore.
 * Este paquete no importa nada externo y no usa APIs del entorno.
 */
export { createWorld } from './world.js';
export { createRng } from './rng.js';
export { validateSchema, formatErrors } from './schema-validator.js';
export { ConfigStore, ConfigError } from './config-store.js';
