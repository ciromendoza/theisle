# ISLE-LITE

Survival 2D top-down de dinosaurios con motor propio en JavaScript. Sin
bundler ni paso de compilación; una única dependencia npm (`ws`, exacta, solo
para el servidor WebSocket; el cliente usa el WebSocket del navegador).

Este paso (M7b) une lo anterior con un servidor autoritativo: el juego de un
jugador sin `?server=` se comporta igual que siempre (la especie se elige en
`data/entity.json`, stats según el growth, Shift corre, E bebe/come, C se
sienta, hambre y sed, muerte, día/noche, mundo de celdas) y, con dos pestañas
en `?server=ws://127.0.0.1:8081`, cada una ve al dino del otro moverse,
crecer, sentarse y comer, con el día y la noche sincronizados. El servidor es
la autoridad: los clientes envían intención y predicen el dino propio
(reconciliación por acuse, una entrada por tick, error suavizado); los otros
jugadores se interpolan con un retraso deliberado (M7d) y se mueven con
fluidez a frecuencia de pantalla. La red se puede
simular en el URL (`?lag=&jitter=&loss=&stall=&unreliable=1`). Combate
básico: Espacio muerde al dino vivo que esté al alcance y delante, con
stamina y recarga (M5b1).

## Correr

- `npm ci` → instala `ws` (una vez; `npm test` y `npm run server` lo
  requieren).
- `npm run dev` → abrir http://127.0.0.1:8080 (WASD o flechas para moverse,
  Shift para correr, E para beber/comer, C para sentarse y levantarse,
  Espacio para morder). No
  funciona abriendo `index.html` con `file://` (módulos ES + fetch) y está
  bien así. El audio arranca con el primer click.
- `npm run server` → servidor WebSocket del host de juego en
  `ws://127.0.0.1:8081` (`data/net.json`; `HOST` y `PORT` sobreescriben). Con
  `npm run dev` y el servidor corriendo, abrir
  http://127.0.0.1:8080/?server=ws://127.0.0.1:8081 en dos pestañas: cada una
  ve al dino de la otra. El overlay muestra modo, conexión, RTT (ping/por
  segundo), jugadores, KB/s recibidos, bytes por snapshot y la predicción
  (error, correcciones/s, pendientes, cola del servidor); si el servidor se
  cae, el overlay avisa y no hay errores. Con `&lag=&jitter=&loss=&stall=`
  (y `&unreliable=1`) se simula la red.
- `npm test` → tests con `node:test` (requiere `npm ci` previo).
- `node tools/headless-run.mjs` → verificación headless (dos jugadores,
  aserciones y determinismo).

## Estructura

- `data/` — única fuente de verdad: `entity.json` (especie del jugador y
  growth inicial), `species.json` (fichas por especie: dieta, etapas,
  maduración, stats por growth, tasas de metabolismo, color), `curves.json`
  (tablas de curvas nombradas), `metabolism.json` (multiplicadores por
  actividad, daño por hambre/sed, stamina, sentado), `foods.json` (tipos de
  comida), `world.json` (interacción, puntos de agua y nodos de comida),
  `audio.json`, `sim.json`, `net.json` (host, puerto, snapshotHz,
  maxPlayers, límites de mensajes y bytes, joinTimeoutSec,
  rateViolationLimit, colas de entradas y parámetros de predicción),
  `render.json`, `atlas.json` y sus esquemas en
  `data/schema/`. Cero constantes de juego en el código: los números son
  marcadores a calibrar y viven acá (los defaults de cada campo viven en su
  esquema).
- `packages/core` — ECS, RNG, validador de JSON Schema (subconjunto) y
  `ConfigStore`. No importa nada.
- `packages/sim` — loop de paso fijo, curvas/stats por growth, interacción,
  movimiento, metabolismo y crecimiento: headless y determinista; más el host
  de juego con N jugadores (gancho `beforeStep` por paso), snapshots/
  applySnapshot, hash de config (FNV-1a) y reglas semánticas. Depende solo de
  `core`.
- `packages/net` — protocolo v0 (mensajes JSON de cliente↔servidor): puro,
  sin DOM ni sockets; parsea y valida y nunca lanza por datos malos; más la
  interfaz `Transport` y el simulador de red `wrapSimTransport` (lag, jitter,
  pérdida, pausas, modo no confiable) con RNG sembrado.
- `packages/server` — servidor WebSocket (Node + `ws`) que ejecuta el host:
  sesiones (join → welcome con configHash), cola de entradas (una por paso,
  acuse = última consumida + `queueDepths`), difusión a `snapshotHz` y
  robustez (tamaños, tasas, bufferedAmount, timeouts, cierre limpio).
- `packages/client` — input, renderers, escena (TODOS los dinos), HUD del
  jugador local, audio posicional, config en caliente, `GameView` (local o
  remota con predicción/`smoothing`), `prediction`, `smoothing` y
  `net-client`. Va sobre `sim`, `net` y `core`.
- `tools/dev-server.mjs` — servidor estático + SSE, solo `node:http` y
  `node:fs`, únicamente en 127.0.0.1.

Regla de dependencias: `client → sim → core → nada`, `client → net`, y solo
`packages/server` importa `ws`.

## Recarga en caliente (SSE)

- Cambiar un JSON de `data/` y guardarlo se aplica sin refrescar la página:
  el servidor avisa por `/__events`, el cliente vuelve a pedir el JSON, lo
  valida (esquema + reglas semánticas) y lo aplica.
- Si el JSON nuevo es inválido, se conserva la última configuración válida y
  el error aparece en el overlay, con archivo y ruta.
- Si un JSON es inválido al arrancar (por ejemplo `species.json` con min > max
  en un par de stats), el juego NO arranca y muestra el error con archivo y
  ruta en pantalla.
- Cambiar `timeToAdultSec` o las curvas de stats cambia el comportamiento en
  caliente, sin refrescar y sin reiniciar el dino (los valores conservan su
  proporción al cambiar un máximo). Solo un cambio de `entity.species`
  respawnea el dino.
- Cambios en archivos `.js`, `.css`, `.html` o en `data/schema/*.schema.json`
  requieren refrescar la página a mano.

## Dependencias

`package.json` declara UNA dependencia: `ws` con versión exacta (8.23.1) en
`dependencies`; nada en `devDependencies`. `package-lock.json` está commiteado
y `npm ci` es el primer paso de cualquier verificación. Ver ADR 002.

## Comandos de verificación

- `npm ci && npm test` — tests del validador, `ConfigStore`, curvas y stats
  por growth, etapas, crecimiento determinista, stamina, hambre/sed y muerte,
  reglas semánticas (con archivo y ruta), registry estable de especies,
  movimiento, loop de paso fijo, fórmulas de audio, config en caliente, ids
  del HTML, dev-server (403 ante `../`), protocolo v0, servidor (integración
  con `ws` sobre 127.0.0.1), robustez y tasa, invariante de máximos,
  configHash y GameView.
- `grep -rn "document\|window\|AudioContext\|performance.now\|Date.now\|Math.random" packages/core packages/sim packages/net`
  — no debe devolver nada (core, sim y net sin DOM, sin relojes ni azar del
  entorno; los relojes reales viven en `packages/server` y en el cliente).
