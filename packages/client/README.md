# ISLE-LITE — packages/client

Cliente de navegador: input, render, audio posicional, HUD y orquestación.
Va sobre `sim` y `core`; no define reglas de juego (todo vive en `data/`).

## Módulos

- `config-runtime.js` → carga y valida los trece archivos de `data/` con un
  `ConfigStore` por archivo (lectura por fetch inyectada) usando el pipeline
  de `sim/src/config-load.js` (parseo, esquema con defaults, reglas
  semánticas del juego contra la config vigente, desempaquetado) y los
  recarga al evento SSE `config-changed`. La carga
  inicial inválida lanza (no arranca); una recarga inválida conserva la
  última config válida y queda en el overlay, siempre con archivo y ruta.
  `getConfigs()` devuelve la config de juego para los sistemas (mapa de
  especies y de comidas desempaquetados). Sin `/__events` el hot reload se
  desactiva en silencio.
- `input.js` → teclado (WASD y flechas) a intención normalizada + `run`
  (Shift) para correr + `interact` (E) para beber/comer + `sitToggle` (C)
  para alternar el sentado (evento por pulsación, sin repetir con la tecla
  mantenida).
- `renderer.js` → interfaz `Renderer`: `{ begin(camera), drawRects(batch),
  drawCircles(batch), drawSprites(batch), end(), getViewport(), getStats() }`
  + tipos (`SpriteItem`, `RenderStats`, `RenderSettings`, `Atlas`) y
  `assertRenderer()`. `gl-resources.js` tiene los recursos WebGL2 (textura
  del atlas, VAO, parseo de color).
- `canvas2d-renderer.js` / `webgl2-renderer.js` → implementaciones Canvas 2D
  y WebGL2 (instancing por lote); `renderer-factory.js` elige según
  `render.json` y respalda con Canvas 2D si WebGL2 falla.
- `procedural-atlas.js`, `instance-batch.js`, `camera-math.js`, `atlas-uv.js`,
  `shaders.js`, `listeners.js` → andamiaje de render.
- `scene.js` → arma los batches: el terreno se dibuja como celdas de su color
  (`terrain.json`) con culling por cámara y viewport (solo las visibles; el
  lote se reconstruye cada frame, sin caché), antes del resto; el dino se
  dibuja con el `sizeM` y el color de su especie según el growth (continuo,
  leídos de `species.json`; sin especie cargada no se dibuja, sin fallback
  escondido; sentado, con la escala vertical `sittingScale` de `render.json`
  —sin default en código— y sin config de render no se dibuja),
  los puntos de agua y los nodos de comida son círculos con su
  color de datos (los agotados, con `depletedNodeAlpha` de `render.json`), más
  el beacon como círculo y el sprite de prueba. Por último, si el tinte de
  día/noche (`daynight.json`, muestreado por `sampleLight`) tiene alpha > 0,
  un rect que cubre el viewport (`tintRectOf`, puro) tiñe la escena encima de
  todo (un solo rect extra por frame; el HUD en DOM no se tiñe). La cámara
  sigue al jugador interpolado y devuelve su posición para el oyente y las
  celdas dibujadas (al overlay). `visibleCellRange(grid, camera, viewport)` es
  el culling puro.
- `hud.js` → HUD del dino: barras de salud, stamina, hambre y sed (tinte
  cálido por debajo de `hud.lowRatio` de `render.json`, leído en cada frame y
  por lo tanto caliente), % de growth, etapa, la especie del jugador
  (`#hud-species`, desde `entity.json` y `species.json`), la hora del mundo
  con la fase del día ("HH:MM · fase" en `#hud-clock`), la pista de
  interacción ("E: beber" / "E: comer" según el objetivo en rango, oculta con
  el dino muerto), el aviso MUERTO y el aviso SENTADO (`#hud-status`, con
  MUERTO en prioridad). Los ids del DOM viven en `index.html` y los
  cubre el test de ids.
- `audio-math.js` / `audio-bus.js` → fórmulas puras de atenuación y paneo, y
  el bus de audio posicional (ver README previo para detalles).
- `game.js` → cableado del juego: un host de sim (`createGameHost`) con UN
  jugador local dentro —input → `setInput` → `advance`—, spawn con la especie
  y el growth inicial de `entity.json` (el hot reload de `entity.species`
  reaparece el dino de pie, conservando el id de entidad) y la salida
  (escena, HUD, audio y overlay). El host posee el mundo, los nodos de
  comida, el reloj y la grilla: acá no vive estado de juego. `boot.js` lo
  arranca con
  la config en caliente y los eventos del navegador (devuelve la sesión);
  `frame-loop.js` lee la intención (el evento `sitToggle` se marca sticky y
  cada paso del loop fijo lo consume una vez), avanza el loop fijo, dibuja y
  pinta el HUD con la pista.
- `debug-overlay.js`, `main.js` → orquestación y overlay de debug (ms de
  frame y de sim, FPS, errores de config, renderer, sprites, draws, celdas de
  terreno dibujadas por frame y timeOfDay con 3 decimales): el dino respawnea solo si
  cambia `entity.species` en caliente (de pie, con la nueva especie y sin
  marca de sentado pendiente); el resto de los cambios de `data/` se
  aplican sin refrescar ni reiniciar el dino (los sistemas conservan las
  proporciones al cambiar un máximo; los nodos de comida conservan su estado
  por id y se recortan al `amount` vigente).

## API pública

La interfaz `Renderer`, la interfaz del `AudioBus`, las fórmulas de
`audio-math.js`, `createHud`/`drawHud` y los tipos del cliente.

## Qué NO hace este paquete

- No define reglas de juego ni números de juego (viven en `data/`); los
  colores por barra y el gutter del atlas procedural son presentación del
  generador (el umbral de tinte del HUD vive en `render.json`).
- No hay red, ni mundo, ni combate todavía.
- No reacciona a cambios en `.js`, `.css`, `.html` ni en `data/schema/`: eso
  requiere refrescar la página a mano.
- No ordena por profundidad: el orden de dibujo es el orden de las llamadas.
