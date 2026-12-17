# ISLE-LITE — Arquitectura

Estado actual del repositorio. Lo que todavía no existe se marca **pendiente**.

## Paquetes y regla de dependencias

- `packages/core` — ECS (mundo con componentes en typed arrays), RNG
  (xorshift), validador de JSON Schema (subconjunto) y `ConfigStore`. No
  importa nada externo.
- `packages/sim` — simulación headless y determinista sobre core: loop de paso
  fijo, curvas y stats por growth, grilla de terreno con colisión por ejes y
  velocidad por celda (`terrain-grid.js`, `movement.js`), reloj de día/noche
  y muestreo de la luz (`daynight.js`), nodos de comida,
  interacción (beber/comer), metabolismo, crecimiento, mordida básica
  (`bite.js`, M5b1) y reglas semánticas
  (`config-rules.js`, `map-rules.js`, `daynight-rules.js`, `sit-rules.js`,
  `combat-rules.js`, `net-rules.js`).
  Además: `game-host.js` (host de juego con N jugadores: alta/baja,
  `setInput` saneado, `advance(elapsedSec)`, estado compartido de nodos,
  reloj y grilla; capacidad por defecto `net.maxPlayers`; sin colisión dino
  contra dino), `snapshot.js` (snapshots JSON por id externo de jugador y
  `applySnapshot` sobre un mundo espejo), `config-hash.js` (hash de config
  FNV-1a sobre JSON canónico, para el `welcome`) y `config-load.js` (carga de
  `data/` con lectura inyectada). Depende solo de `core`.
- `packages/net` — protocolo de mensajes JSON cliente↔servidor
  (`protocol.js`): `join`, `input`, `ping` / `welcome`, `snapshot` (el
  snapshot del host sin tocar + `lastSeqs`, el acuse de la última seq
  procesada por jugador), `pong`, `error`. `PROTOCOL_VERSION` (entero) viaja
  en `join` y `welcome`; el servidor rechaza la versión distinta o ausente
  con `{"t":"error","reason":"protocolVersion"}` y cierre (M5b1). Módulo puro
  (sin DOM ni sockets): parsea, valida tipos y tamaño máximo y NUNCA lanza
  por datos malos.
- `packages/server` — servidor WebSocket en Node (paquete `ws`, con
  `perMessageDeflate: false`) que ejecuta el host de juego: `server.js`
  (bucle `tick()` a `tickHz` con reloj inyectable, difusión de snapshots a
  `snapshotHz` con UNA serialización por envío, salteo por
  `maxBufferedBytes`), `sessions.js` (join → welcome con `configHash`, acuse
  `lastSeqs`, ventanas de tasa de 1 s, `joinTimeoutSec`), `input-queue.js`
  (una entrada por paso de simulación vía el gancho `beforeStep`, acuse =
  última seq CONSUMIDA, `queueDepths`, descarte de las más viejas al llenarse
  `maxInputQueue`) y `main.js`
  (arranque con `fs`, `HOST`/`PORT`, cierre limpio SIGINT/SIGTERM). El loop
  de paso fijo del host limita cada iteración a `maxStepsPerFrame` pasos y
  descarta el tiempo excedente (sin ráfaga tras un bloqueo).
- `packages/client` — navegador: input, renderers (WebGL2 propio con respaldo
  Canvas 2D), escena (todos los dinos), HUD del jugador local, audio
  posicional, config en caliente y orquestación sobre `GameView`
  (`game-view.js`: vista local con un `createGameHost` en proceso o vista
  remota con mundo espejo por `applySnapshot` y PREDICCIÓN del dino local —
  `prediction.js` (una entrada por tick, reconciliación por acuse, almacén
  f32 del servidor) y `smoothing.js` (error que decae en
  `reconcileSmoothSec`, salto sobre `reconcileSnapDistanceM`) —; los otros
  jugadores se INTERPOLAN (M7d) desde el buffer de snapshots por tiempo de
  servidor (`remote-interpolation.js` sobre `net/clock-sync.js` +
  `net/snapshot-buffer.js`, retraso deliberado `interpolationDelaySec`,
  reinicio SOLO por welcome nuevo);
  `net-client.js` sobre `Transport` (ping/RTT y estadísticas);
  `game.js` cablea el WebSocket + simulador de red del URL
  (`?lag=&jitter=&loss=&stall=&unreliable=1`), `boot.js` arranca (con
  `?server=ws://...` elige modo remoto), `frame-loop.js` dibuja).
  Va sobre `sim`, `net` y `core`.
- `tools/dev-server.mjs` — servidor estático + SSE (`/__events`) para
  desarrollo, solo `node:http` y `node:fs`.
- `tools/headless-run.mjs` — verificación headless en Node: carga `data/` con
  `node:fs`/`node:path`, un host con dos jugadores e intenciones
  programadas, aserciones sobre el resultado y determinismo entre dos
  corridas (código de salida distinto de cero si algo falla).

Regla: `client → sim → core` y `client → net`; solo `packages/server` importa
`ws`. `core` no importa nada; `core`, `sim` y `net` no usan DOM, ni relojes,
ni azar del entorno (`Date.now`, `performance.now` y `Math.random` no
aparecen: el tiempo entra siempre por parámetro). Los relojes reales viven en
`packages/server` y en el cliente.

## data/: única fuente de verdad

Los números y reglas del juego viven en `data/`; los defaults de cada campo
viven en `data/schema/`. Cada archivo de juego pasa además por reglas
semánticas (ver «Validación»).

| Archivo | Qué gobierna |
|---|---|
| `entity.json` | Especie del jugador y growth inicial. |
| `species.json` | Fichas por especie: dieta, etapas, maduración, stats por growth (incluye `biteDamage` M5b1), tasas de metabolismo, color. La especie del jugador se elige en `entity.json`. |
| `curves.json` | Tablas de curvas nombradas para los stats. |
| `metabolism.json` | Multiplicadores por actividad (`rest`, `walk`, `run`, `sit`), daño por hambre/sed, stamina y sentado (`sitting`: cura por segundo, regen de stamina y si requiere alimentarse). |
| `foods.json` | Tipos de comida: dietas, unidades, hambre por unidad, consumo, reaparición, radio y color. |
| `world.json` | Posición y orientación de aparición (`spawn`: `posM`, `facingDeg`), interacción (beber, quieto o no), puntos de agua y nodos de comida. |
| `terrain.json` | Tipos de terreno por carácter: nombre, color, si es caminable y multiplicador de velocidad. |
| `map.json` | Mapa de celdas: `cellSizeM`, `originM` (esquina superior izquierda) y filas de caracteres (rectangulares). |
| `daynight.json` | Reloj de día/noche: `dayLengthSec`, `startTimeOfDay`, `hourAtZero` y keyframes de tinte `{t, name, color, alpha}`. |
| `audio.json` | Voces, listener, eventos (fuentes), curva y parámetros de atenuación/paneo. |
| `sim.json` | Frecuencia de tick y pasos máximos por frame. |
| `combat.json` | Mordida básica (M5b1): alcance borde-a-borde (`rangeM`), cono total (`arcDeg`), recarga (`cooldownSec`), costo de stamina y límites del factor de masa (`massFactorMin`/`Max`). |
| `net.json` | Red y servidor: host, puerto, `snapshotHz` (≤ `tickHz`), `maxPlayers` (1..64), `maxInputsPerSec`, `maxMessageBytes`, `maxBufferedBytes`, `joinTimeoutSec`, `rateViolationLimit`, `maxInputQueue`, `maxPendingInputs` (≥ `maxInputQueue`), `reconcileSmoothSec`, `reconcileSnapDistanceM`, `pingIntervalSec`, `pingExpireSec`, e interpolación remota (M7d): `interpolationDelaySec` (≥ `1 / snapshotHz`), `snapshotBufferSec` (> `2 * interpolationDelaySec`), `clockSyncWindowSec`, `teleportDistanceM` (> `reconcileSnapDistanceM`), `rateWindowSec` y `simStallDefaultMs` (≥ 0; reglas en `net-rules.js`, defaults en el esquema). |
| `render.json` | Renderer, píxeles por metro, colores de beacon/fondo, devicePixelRatio máximo, instancias por lote, sprite de prueba, umbral del HUD, alfa de nodo agotado, escala vertical del dino sentado y combate visual (M5b1): marca de orientación (`facingMarker`), destello de daño (`hitFlashSec`, `hitFlashColor`) y textos de la línea de mordida (`bitingHud`). |
| `atlas.json` | Sprites en píxeles; para el atlas procedural: fondo, colores de prueba y gutter. |

## Orden por tick

`interacción → sentado → mordida → movimiento → metabolismo → crecimiento`,
un tick de
`sim.json` por paso del loop fijo (`game-host.js` define el orden para N
jugadores; `game.js` lo usa con un jugador local; `sim` expone
los sistemas). El sentado (tecla C) se alterna una vez por pulsación (una
marca que cada paso consume), levanta solo al intentar moverse, cura salud
por segundo (con hambre y sed en cero) y regenera stamina reemplazando la de
reposo. El dino muerto no interactúa, no se sienta ni se mueve; beber o come
cuenta como `rest` para el metabolismo. El movimiento usa la grilla de terreno: colisión de un
círculo (radio sizeM/2) por ejes separados y velocidad multiplicada por la
celda bajo el dino; la colisión solo impide entrar (el dino dentro de una
celda bloqueada puede salir). El reloj de día/noche avanza una vez por paso
fijo al final del tick (no depende del dino y corre con el dino muerto); su
`startTimeOfDay` solo se aplica al arrancar.

## Hot reload

`tools/dev-server.mjs` emite SSE `config-changed` al guardar un `.json`.
`config-runtime` recarga el archivo: parsear → validar esquema → reglas
semánticas (solo archivos de juego) → aplicar. Una carga inicial inválida no
arranca; una recarga inválida conserva la última config válida y muestra el
error en el overlay con archivo y ruta. El dino solo respawnea si cambia
`entity.species`; los nodos de comida conservan su estado por id; una
posición de spawn nueva solo cuenta en el próximo spawn; cambiar
`daynight.json` aplica el color, el alpha o la duración del día sin saltar la
hora (la fracción vive en el reloj, y `startTimeOfDay` no lo mueve).

## Validación

- `core/schema-validator.js` — subconjunto de JSON Schema: `type`,
  `properties`, `additionalProperties`, `items`, `minItems`/`maxItems`,
  `enum`, `minimum`/`maximum`, `default` y `required` (un campo con `default`
  no va en `required`). Aplica defaults anidados y devuelve errores con ruta.
- `sim/config-rules.js` y `sim/map-rules.js` — reglas que el esquema no
  expresa (min ≤ max, etapas, curvas, dietas del enum, campos positivos, ids
  únicos, comidas existentes, especie del jugador; claves de terreno de un
  carácter, filas rectangulares, caracteres del mapa existentes, objetos
  dentro del mapa sobre celda caminable y alcanzables desde el spawn por
  celdas caminables —ignora el tamaño del dino—, desplazamiento por tick <
  cellSizeM/2). Errores con `file`, `path` y `message`; el runtime los
  formatea `archivo -> ruta: mensaje`.

## Convenciones

- Una única dependencia npm: `ws`, con versión EXACTA y solo para
  `packages/server` (ADR 002); `package-lock.json` commiteado y `npm ci`
  previo a `npm test`. JavaScript ESM con imports relativos `.js`.
- JSDoc con `// @ts-check`; tipos en `core/src/types.js` y `sim/src/curves.js`.
- Archivo ≤ 300 líneas, función ≤ 40, módulos de arranque < 200.
- Cero constantes de juego en el código: viven en `data/` con defaults en los
  esquemas. En código solo quedan constantes técnicas (conversiones de
  unidad, clamps de dominio, layout del HUD, algoritmos del motor).
- `core`, `sim` y `net` sin DOM, relojes ni azar del entorno.

## Correr y testear

- `npm ci` (una vez) y después `npm run dev` → http://127.0.0.1:8080
  (WASD/flechas, Shift corre, E bebe/come, C se sienta, Espacio muerde) y `npm run server` →
  `ws://127.0.0.1:8081`. Con ambos, dos pestañas en
  http://127.0.0.1:8080/?server=ws://127.0.0.1:8081 se ven mutuamente.
  `npm test` → `node:test` (requiere `npm ci`).
- `node tools/headless-run.mjs` → verificación headless en Node (dos
  jugadores, aserciones y determinismo).

## Pendiente

- Sangrado y fractura (M5b2): pendiente.
- Cadáveres (M5c): pendiente.
- Sonidos: pendiente.
- Compensación de lag: pendiente.
- Snapshot binario o por delta: pendiente (hoy los snapshots son JSON
  completos).
- Interés espacial: pendiente (hoy todos reciben a todos).
- Validación de `Origin`: pendiente.
- TLS (`wss://`): pendiente.
