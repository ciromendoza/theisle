# ISLE-LITE — packages/client

Cliente de navegador: input, render, audio posicional, HUD y orquestación.
Va sobre `sim` y `core`; no define reglas de juego (todo vive en `data/`).

## Módulos

- `config-runtime.js` → carga y valida `data/*.json` con un `ConfigStore` por
  archivo (lectura por fetch inyectada) y los recarga al evento SSE
  `config-changed`. Por archivo: parsear → validar esquema → chequear las
  reglas semánticas del juego (`checkGameConfig` de sim) contra la config
  vigente → aplicar. La carga inicial inválida lanza (no arranca); una recarga
  inválida conserva la última config válida y queda en el overlay, siempre con
  archivo y ruta. `getConfigs()` devuelve la config de juego para los sistemas
  (mapa de especies desempaquetado). Sin `/__events` el hot reload se
  desactiva en silencio.
- `input.js` → teclado (WASD y flechas) a intención normalizada + `run`
  (Shift) para correr.
- `renderer.js` → interfaz `Renderer`: `{ begin(camera), drawRects(batch),
  drawCircles(batch), drawSprites(batch), end(), getStats() }` + tipos
  (`SpriteItem`, `RenderStats`, `RenderSettings`, `Atlas`) y `assertRenderer()`.
- `canvas2d-renderer.js` / `webgl2-renderer.js` → implementaciones Canvas 2D
  y WebGL2 (instancing por lote); `renderer-factory.js` elige según
  `render.json` y respalda con Canvas 2D si WebGL2 falla.
- `procedural-atlas.js`, `instance-batch.js`, `camera-math.js`, `atlas-uv.js`,
  `shaders.js`, `listeners.js` → andamiaje de render.
- `scene.js` → arma los batches: el dino se dibuja con el `sizeM` y el color
  de su especie según el growth (continuo, leídos de `species.json`), más el
  beacon como círculo y el sprite de prueba. La cámara sigue al jugador
  interpolado y devuelve su posición para el oyente.
- `hud.js` → HUD del dino: barras de salud, stamina, hambre y sed (tinte
  cálido por debajo de `hud.lowRatio` de `render.json`, leído en cada frame y
  por lo tanto caliente), % de growth, etapa y el aviso MUERTO. Los ids del
  DOM viven en `index.html` y los cubre el test de ids.
- `audio-math.js` / `audio-bus.js` → fórmulas puras de atenuación y paneo, y
  el bus de audio posicional (ver README previo para detalles).
- `debug-overlay.js`, `main.js` → orquestación: el dino respawnea solo si
  cambia `entity.species` en caliente; el resto de los cambios de `data/` se
  aplican sin refrescar ni reiniciar el dino (los sistemas conservan las
  proporciones al cambiar un máximo).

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
