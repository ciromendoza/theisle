# ISLE-LITE — Arquitectura

Estado actual del repositorio. Lo que todavía no existe se marca **pendiente**.

## Paquetes y regla de dependencias

- `packages/core` — ECS (mundo con componentes en typed arrays), RNG
  (xorshift), validador de JSON Schema (subconjunto) y `ConfigStore`. No
  importa nada externo.
- `packages/sim` — simulación headless y determinista sobre core: loop de paso
  fijo, curvas y stats por growth, nodos de comida, interacción (beber/comer),
  movimiento, metabolismo, crecimiento y reglas semánticas (`config-rules`).
  Depende solo de `core`.
- `packages/client` — navegador: input, renderers (WebGL2 propio con respaldo
  Canvas 2D), escena, HUD, audio posicional, config en caliente y orquestación
  (`game.js` cablea el juego, `boot.js` arranca, `frame-loop.js` dibuja).
  Va sobre `sim` y `core`.
- `tools/dev-server.mjs` — servidor estático + SSE (`/__events`) para
  desarrollo, solo `node:http` y `node:fs`.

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
| `species.json` | Fichas por especie: dieta, etapas, maduración, stats por growth, tasas de metabolismo, color. |
| `curves.json` | Tablas de curvas nombradas para los stats. |
| `metabolism.json` | Multiplicadores por actividad, daño por hambre/sed, stamina. |
| `foods.json` | Tipos de comida: dietas, unidades, hambre por unidad, consumo, reaparición, radio y color. |
| `world.json` | Posición de aparición (`spawn`), interacción (beber, quieto o no), puntos de agua y nodos de comida. |
| `audio.json` | Voces, listener, eventos (fuentes), curva y parámetros de atenuación/paneo. |
| `sim.json` | Frecuencia de tick y pasos máximos por frame. |
| `render.json` | Renderer, píxeles por metro, colores de beacon/fondo, devicePixelRatio máximo, instancias por lote, sprite de prueba, umbral del HUD y alfa de nodo agotado. |
| `atlas.json` | Sprites en píxeles; para el atlas procedural: fondo, colores de prueba y gutter. |

## Orden por tick

`interacción → movimiento → metabolismo → crecimiento`, un tick de `sim.json`
por paso del loop fijo (`game.js` define el orden; `sim` expone los sistemas).
El dino muerto no interactúa ni se mueve; beber o come cuenta como `rest`
para el metabolismo.

## Hot reload

`tools/dev-server.mjs` emite SSE `config-changed` al guardar un `.json`.
`config-runtime` recarga el archivo: parsear → validar esquema → reglas
semánticas (solo archivos de juego) → aplicar. Una carga inicial inválida no
arranca; una recarga inválida conserva la última config válida y muestra el
error en el overlay con archivo y ruta. El dino solo respawnea si cambia
`entity.species`; los nodos de comida conservan su estado por id; una
posición de spawn nueva solo cuenta en el próximo spawn.

## Validación

- `core/schema-validator.js` — subconjunto de JSON Schema: `type`,
  `properties`, `additionalProperties`, `items`, `minItems`/`maxItems`,
  `enum`, `minimum`/`maximum`, `default` y `required` (un campo con `default`
  no va en `required`). Aplica defaults anidados y devuelve errores con ruta.
- `sim/config-rules.js` — reglas que el esquema no expresa (min ≤ max,
  etapas, curvas, dietas del enum, campos positivos, ids únicos, comidas
  existentes, especie del jugador). Errores con `file`, `path` y `message`;
  el runtime los formatea `archivo -> ruta: mensaje`.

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
  bebe/come). `npm test` → `node:test`, sin instalar nada.

## Pendiente

- Remapeo de teclas: no configurable todavía (las teclas viven en `input.js`).
- Red y servidor autoritativo: pendiente (ADR 005); `ws` se instalará recién
  desde M7 (ADR 002).
- Combate y mapa: pendientes.
