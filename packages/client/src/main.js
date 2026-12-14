// @ts-check
/**
 * Punto de entrada del cliente: el arranque y el cableado viven en boot.js,
 * el ciclo de frames en frame-loop.js y los eventos del navegador en
 * browser-events.js. Los datos viven en data/; nada de reglas ni números de
 * juego en este paquete.
 */

import { boot } from './boot.js';

void boot();
