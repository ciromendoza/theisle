# ISLE-LITE — packages/client

Cliente de navegador: input, render, audio posicional, HUD y orquestación.
Va sobre `sim` y `core`; no define reglas de juego (todo vive en `data/`).

## Módulos

- `config-runtime.js` → carga y valida los catorce archivos de `data/` con un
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
  lote se reconstruye cada frame, sin caché), antes del resto; los dinos (TODOS
  los del mundo, también los remotos) se
  dibujan con el `sizeM` y el color de su especie según su growth (continuo,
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
- `game-view.js` → `GameView`: la ÚNICA puerta de estado para escena, HUD,
  audio y overlay. Dos implementaciones: **local** (un host `createGameHost`
  en proceso con un jugador: `pushInput` → `advanceFrame`) y **remota**
  (`?server=`: mundo espejo por `applySnapshot` con `posPrev = pos` tras cada
  snapshot, input enviado a `tickHz` con `seq` creciente; SIN predicción ni
  interpolación: se dibuja el último snapshot tal cual, con los saltos de
  `snapshotHz` y el retraso de red). Expone `getWorld`, `getLocalEntity`,
  `getLocalPos`, `getFoodNodes`, `getTimeOfDay`, `getDaylight`,
  `getPlayerGrowth`, `getGrid`, `getNetStats` (modo, conexión, RTT del
  ping/pong, jugadores, KB/s, bytes por snapshot, `hashMismatch`) y `spawn`
  (solo local). Los máximos NO se replican: el HUD los calcula del growth
  actual con las configs, iguales en ambos modos.
- `net-client.js` → WebSocket NATIVO del navegador (no el paquete `ws`)
  contra `?server=ws://host:puerto`: valida cada mensaje con
  `packages/net`, manda un ping por segundo (el RTT sale del pong), acumula
  los KB/s de la última ventana de 1 s y los bytes del último snapshot. La
  pérdida de conexión avisa por el overlay y nunca lanza errores.
- `game.js` → cableado del juego sobre la vista (local o remota) y la salida
  (escena, HUD, audio y overlay): acá no vive estado de juego. El spawn del
  hot reload de `entity.species` reaparece el dino de pie, conservando el id
  de entidad (solo modo local). `boot.js` lo arranca con la config en
  caliente y los eventos del navegador (con `?server=ws://...` crea la vista
  remota; devuelve la sesión); `frame-loop.js` lee la intención (el evento
  `sitToggle` se marca sticky y cada paso del loop fijo lo consume una vez),
  avanza la vista, dibuja y pinta el HUD con la pista.
- `debug-overlay.js`, `main.js` → orquestación y overlay de debug (ms de
  frame y de sim, FPS, errores de config, renderer, sprites, draws, celdas de
  terreno dibujadas por frame, timeOfDay con 3 decimales y las estadísticas
  de red: modo local/remoto, estado de conexión, RTT del ping/pong,
  jugadores, KB/s recibidos de la última ventana de 1 s, bytes del último
  snapshot y aviso si el `configHash` del servidor difiere del propio):
  el dino respawnea solo si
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
- El modo remoto no predice ni interpola (pendiente) y no respawnea el dino
  local (lo decide el servidor); no hay combate ni minimapa.
- No reacciona a cambios en `.js`, `.css`, `.html` ni en `data/schema/`: eso
  requiere refrescar la página a mano.
- No ordena por profundidad: el orden de dibujo es el orden de las llamadas.
