# ISLE-LITE

Survival 2D top-down de dinosaurios con motor propio en JavaScript. Sin
dependencias: solo Node (módulos nativos) y APIs del navegador, sin bundler ni
paso de compilación.

Este paso (M5a) es el dino y su supervivencia: la especie se elige en
`data/entity.json` (carnivoro_a o herbivoro_a, cada una con su dieta —carne o
fern—), con stats según el growth (0 = cría, 1 = adulto; sube con el tiempo
vivo y en un minuto se ve crecer y cambiar de etapa). Shift corre gastando
stamina (a cero deja de correr hasta recuperar el porcentaje configurado); el
hambre y la sed bajan con la actividad, dañan la salud al llegar a cero y con
la salud en cero el dino muere. Cerca de un punto de agua o de un nodo de
comida, E (quieto) bebe o come según la dieta de la especie; los nodos se
agotan y reaparecen. C deja al dino sentado: cura salud por segundo (solo con
hambre y sed en cero), regenera stamina más rápido y consume menos hambre y
sed; al moverse se levanta solo. El HUD muestra todo (con el dino muerto, la
pista de interacción se oculta). Mundo de celdas con terreno y día/noche. Sin
combate, sin red.

## Correr

- `npm run dev` → abrir http://127.0.0.1:8080 (WASD o flechas para moverse,
  Shift para correr, E para beber/comer, C para sentarse y levantarse). No
  funciona abriendo `index.html`
  con `file://` (módulos ES + fetch) y está bien así. El audio arranca con el
  primer click.
- `npm test` → tests con `node:test`, sin instalar nada.

## Estructura

- `data/` — única fuente de verdad: `entity.json` (especie del jugador y
  growth inicial), `species.json` (fichas por especie: dieta, etapas,
  maduración, stats por growth, tasas de metabolismo, color), `curves.json`
  (tablas de curvas nombradas), `metabolism.json` (multiplicadores por
  actividad, daño por hambre/sed, stamina), `foods.json` (tipos de comida:
  dietas, unidades, hambre por unidad, consumo, reaparición, radio, color),
  `world.json` (interacción: beber, quieto o no; puntos de agua y nodos de
  comida), `audio.json`, `sim.json`, `render.json`, `atlas.json` y sus
  esquemas en `data/schema/`. Cero constantes de juego en el código: los
  números son marcadores a calibrar y viven acá (los defaults de cada campo
  viven en su esquema).
- `packages/core` — ECS, RNG, validador de JSON Schema (subconjunto) y
  `ConfigStore`. No importa nada.
- `packages/sim` — loop de paso fijo, curvas/stats por growth, interacción
  (beber/comer), movimiento, metabolismo y crecimiento: headless y
  determinista. Depende solo de `core`.
- `packages/client` — input, renderers, escena, HUD del dino, audio
  posicional, config en caliente y orquestación. Va sobre `sim` y `core`.
- `tools/dev-server.mjs` — servidor estático + SSE, solo `node:http` y
  `node:fs`, únicamente en 127.0.0.1.

Regla de dependencias: `client → sim → core → nada`.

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

## Cero dependencias

`package.json` no declara `dependencies` ni `devDependencies`; no existe
`node_modules` ni lockfile. En un paso futuro se agregará `ws` para el
multiplayer (única dependencia prevista, con su ADR).

## Comandos de verificación

- `npm test` — tests del validador, `ConfigStore`, curvas y stats por growth,
  etapas, crecimiento determinista, stamina, hambre/sed y muerte, reglas
  semánticas (con archivo y ruta), registry estable de especies, movimiento,
  loop de paso fijo, fórmulas de audio, config en caliente, ids del HTML y
  dev-server (403 ante `../`).
- `grep -rn "document\|window\|AudioContext\|performance.now\|Date.now\|Math.random" packages/core packages/sim`
  — no debe devolver nada (core y sim sin DOM, sin relojes ni azar del entorno).
