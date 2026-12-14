# ISLE-LITE

Survival 2D top-down de dinosaurios con motor propio en JavaScript. Sin
dependencias: solo Node (módulos nativos) y APIs del navegador, sin bundler ni
paso de compilación.

Este paso (M2) es el núcleo mínimo: un cuadrado controlable con WASD, cuya
velocidad sale de `data/entity.json` validado, dibujado por una interfaz
`Renderer`, con un beacon sonoro fijo en el mapa que se panea y atenúa según
la posición del cuadrado. Sin red, sin dinosaurio, sin mapa todavía.

## Correr

- `npm run dev` → abrir http://127.0.0.1:8080 (WASD o flechas para moverse).
  No funciona abriendo `index.html` con `file://` (módulos ES + fetch) y está
  bien así. El audio arranca con el primer click (política de autoplay).
- `npm test` → tests con `node:test`, sin instalar nada.

## Estructura

- `data/` — única fuente de verdad: `entity.json`, `audio.json`, `sim.json`,
  `render.json` y sus esquemas en `data/schema/`. Cero constantes de juego en
  el código.
- `packages/core` — ECS, RNG, validador de JSON Schema (subconjunto) y
  `ConfigStore`. No importa nada.
- `packages/sim` — loop de paso fijo y movimiento, headless y determinista.
  Depende solo de `core`.
- `packages/client` — input, renderer Canvas 2D, escena, audio posicional,
  overlay de debug y orquestación. Va sobre `sim` y `core`.
- `tools/dev-server.mjs` — servidor estático + SSE, solo `node:http` y
  `node:fs`, únicamente en 127.0.0.1.

Regla de dependencias: `client → sim → core → nada`.

## Recarga en caliente (SSE)

- Cambiar un JSON de `data/` y guardarlo se aplica sin refrescar la página:
  el servidor avisa por `/__events`, el cliente vuelve a pedir el JSON, lo
  valida y lo aplica.
- Si el JSON nuevo es inválido, se conserva la última configuración válida y
  el error aparece en el overlay de debug.
- Si un JSON es inválido al arrancar, el juego NO arranca y muestra el error
  con archivo y ruta en pantalla.
- Cambios en archivos `.js`, `.css`, `.html` o en `data/schema/*.schema.json`
  requieren refrescar la página a mano.

## Cero dependencias

`package.json` no declara `dependencies` ni `devDependencies`; no existe
`node_modules` ni lockfile. En un paso futuro se agregará `ws` para el
multiplayer (única dependencia prevista, con su ADR).

## Comandos de verificación

- `npm test` — tests del validador, `ConfigStore`, movimiento determinista,
  loop de paso fijo, fórmulas de audio espacial y dev-server (403 ante `../`).
- `grep -rn "document\|window\|AudioContext\|performance.now\|Date.now\|Math.random" packages/core packages/sim`
  — no debe devolver nada (core y sim sin DOM, sin relojes ni azar del entorno).
