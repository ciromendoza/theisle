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
  interacción (beber/comer), metabolismo, crecimiento y reglas semánticas
  (`config-rules.js`, `map-rules.js`, `daynight-rules.js`, `sit-rules.js`).
  Además: `game-host.js` (host de juego con N jugadores: alta/baja,
  `setInput` saneado, `advance(elapsedSec)`, estado compartido de nodos,
  reloj y grilla; sin colisión dino contra dino), `snapshot.js` (snapshots
  JSON por id externo de jugador y `applySnapshot` sobre un mundo espejo) y
  `config-load.js` (carga de `data/` con lectura inyectada). Depende solo de `core`.
- `packages/client` — navegador: input, renderers (WebGL2 propio con respaldo
  Canvas 2D), escena, HUD, audio posicional, config en caliente y orquestación
  (`game.js` cablea un `createGameHost` con un jugador local, `boot.js`
  arranca, `frame-loop.js` dibuja).
  Va sobre `sim` y `core`.
- `tools/dev-server.mjs` — servidor estático + SSE (`/__events`) para
  desarrollo, solo `node:http` y `node:fs`.
- `tools/headless-run.mjs` — verificación headless en Node: carga `data/` con
  `node:fs`/`node:path`, un host con dos jugadores e intenciones
  programadas, aserciones sobre el resultado y determinismo entre dos
  corridas (código de salida distinto de cero si algo falla).

Regla: `client → sim → core`. `core` no importa nada; `core` y `sim` no usan
DOM, ni relojes, ni azar del entorno (`Date.now`, `performance.now` y
`Math.random` no aparecen: el tiempo entra siempre por parámetro).

## data/: única fuente de verdad

Los números y reglas del juego viven en `data/`; los defaults de cada campo
viven en `data/schema/`. Cada archivo de juego pasa además por reglas
semánticas (ver «Validación»).

| Archivo | Qué gobierna |
|---|---|
| `entity.json` | Especie del jugador y growth inicial. |
| `species.json` | Fichas por especie: dieta, etapas, maduración, stats por growth, tasas de metabolismo, color. La especie del jugador se elige en `entity.json`. |
| `curves.json` | Tablas de curvas nombradas para los stats. |
| `metabolism.json` | Multiplicadores por actividad (`rest`, `walk`, `run`, `sit`), daño por hambre/sed, stamina y sentado (`sitting`: cura por segundo, regen de stamina y si requiere alimentarse). |
| `foods.json` | Tipos de comida: dietas, unidades, hambre por unidad, consumo, reaparición, radio y color. |
| `world.json` | Posición de aparición (`spawn`), interacción (beber, quieto o no), puntos de agua y nodos de comida. |
| `terrain.json` | Tipos de terreno por carácter: nombre, color, si es caminable y multiplicador de velocidad. |
| `map.json` | Mapa de celdas: `cellSizeM`, `originM` (esquina superior izquierda) y filas de caracteres (rectangulares). |
| `daynight.json` | Reloj de día/noche: `dayLengthSec`, `startTimeOfDay`, `hourAtZero` y keyframes de tinte `{t, name, color, alpha}`. |
| `audio.json` | Voces, listener, eventos (fuentes), curva y parámetros de atenuación/paneo. |
| `sim.json` | Frecuencia de tick y pasos máximos por frame. |
| `render.json` | Renderer, píxeles por metro, colores de beacon/fondo, devicePixelRatio máximo, instancias por lote, sprite de prueba, umbral del HUD, alfa de nodo agotado y escala vertical del dino sentado. |
| `atlas.json` | Sprites en píxeles; para el atlas procedural: fondo, colores de prueba y gutter. |

## Orden por tick

`interacción → sentado → movimiento → metabolismo → crecimiento`, un tick de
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

- Cero dependencias npm (sin `node_modules` ni lockfile); JavaScript ESM con
  imports relativos `.js`.
- JSDoc con `// @ts-check`; tipos en `core/src/types.js` y `sim/src/curves.js`.
- Archivo ≤ 300 líneas, función ≤ 40, módulos de arranque < 200.
- Cero constantes de juego en el código: viven en `data/` con defaults en los
  esquemas. En código solo quedan constantes técnicas (conversiones de
  unidad, clamps de dominio, layout del HUD, algoritmos del motor).
- `core` y `sim` sin DOM, relojes ni azar del entorno.

## Correr y testear

- `npm run dev` → http://127.0.0.1:8080 (WASD/flechas, Shift corre, E
  bebe/come, C se sienta). `npm test` → `node:test`, sin instalar nada.
- `node tools/headless-run.mjs` → verificación headless en Node (dos
  jugadores, aserciones y determinismo).

## Pendiente

- Remapeo de teclas: no configurable todavía (las teclas viven en `input.js`).
- Red y servidor autoritativo: pendiente (ADR 005); `ws` se instalará recién
  desde M7 (ADR 002). El host (`createGameHost`) ya es el estado autoritativo
  ejecutable fuera del navegador (el reloj de día/noche vive en él).
- Predicción del cliente y snapshot binario o por delta: pendientes (hoy los
  snapshots son JSON completos).
- Comparación de versión o hash de config al conectarse: pendiente (un
  cliente necesita las mismas configs que el host para derivar los máximos
  del HUD).
- Combate y mapa (minimapa): pendientes.
