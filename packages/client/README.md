# ISLE-LITE — packages/client

Cliente de navegador: input, render, audio posicional y orquestación. Va sobre
`sim` y `core`; no define reglas de juego (todo vive en `data/`).

## Módulos

- `config-runtime.js` → carga y valida `data/*.json` con un `ConfigStore` por
  archivo (lectura por fetch inyectada), y los recarga al evento SSE
  `config-changed`. La carga inicial inválida lanza (no arranca); una recarga
  inválida conserva la última config válida y queda en el overlay. Sin
  `/__events` (sitio estático) el hot reload se desactiva en silencio.
- `input.js` → teclado (WASD y flechas) a intención normalizada.
- `renderer.js` → interfaz `Renderer`: `{ begin(camera), drawRects(batch),
  drawCircles(batch), drawSprites(batch), end(), getStats() }` + tipos
  (`SpriteItem`, `RenderStats`, `RenderSettings`, `Atlas`) y `assertRenderer()`.
  Unidades en metros; `getStats()` informa renderer activo, sprites y draw
  calls por frame.
- `canvas2d-renderer.js` → implementación Canvas 2D (drawSprites con drawImage).
- `webgl2-renderer.js` → implementación WebGL2: un programa y una pasada por
  lote con instancing (quad unitario + `drawArraysInstanced`), mezcla
  SRC_ALPHA/ONE_MINUS_SRC_ALPHA, textura NEAREST sin mipmaps, pérdida y
  restauración de contexto sin reiniciar el juego.
- `shaders.js` → GLSL ES 3.00 del renderer WebGL2; `createProgram()` lanza con
  el log del driver ante errores de compilación o enlace.
- `renderer-factory.js` → crea el renderer según `render.json`; si WebGL2 no
  está disponible (o falla un shader) respalda con Canvas 2D y devuelve el
  aviso para el overlay.
- `instance-batch.js` → buffer intercalado de 13 floats por instancia con
  flush automático al llenarse `maxInstancesPerBatch`.
- `camera-math.js` → mundo → clip y uniforms de cámara (viewport, posición,
  escala), sin matrices.
- `atlas-uv.js` → rectángulo del atlas a UV exactas (borde a borde).
- `procedural-atlas.js` → atlas procedural de prueba: fondo blanco, bloque
  blanco reservado ("white") y un bloque de color por sprite, con gutter de 2
  px rellenado extendiendo el color del borde.
- `listeners.js` → altas/bajas de listeners con `dispose()` idempotente.
- `scene.js` → arma los batches (cuadrado interpolado + beacon como círculo +
  sprite de prueba de `render.json`), la cámara sigue al jugador y devuelve la
  posición del oyente.
- `audio-math.js` → fórmulas puras de atenuación y paneo (sin Web Audio).
- `audio-bus.js` → `setListener(pos)`, `playAt(eventId, pos)` (voz con
  oscilador a `toneHz`; devuelve `{ stop() }`), `unlock()` y `refresh()`.
  Paneo equal-power con StereoPannerNode (sin HRTF ni PannerNode) y ganancia
  `event.gain * spatialGain`; silencio total desde `audibleRadiusM`.
- `debug-overlay.js` → ms por frame, ms de simulación, FPS, renderer activo
  con sprites y draw calls, avisos (respaldo de WebGL2, log del driver) y
  errores de config.
- `main.js` → orquesta todo; el renderer cambia en caliente con `render.json`
  (canvas nuevo + listeners re-registrados) y el tiempo del frame se pasa como
  parámetro al loop fijo de `sim`.

## API pública

Para el resto del juego: la interfaz `Renderer` (para sumar otra
implementación), la interfaz del `AudioBus`, las fórmulas de `audio-math.js` y
los tipos nuevos del cliente (`SpriteItem`, `RenderStats`, `RenderSettings`,
`Atlas`).

## Qué NO hace este paquete

- No define reglas de juego ni números de juego (viven en `data/`); los colores
  y el gutter del atlas procedural son datos de prueba del generador.
- No hay red, ni mundo, ni dinosaurio todavía.
- No reacciona a cambios en `.js`, `.css`, `.html` ni en `data/schema/`: eso
  requiere refrescar la página a mano.
- Un atlas real (`source: "image"`) necesita el mismo gutter de 2 px entre
  sprites, rellenado extendiendo el color del borde hacia afuera: con NEAREST
  y sin mipmaps, así un sprite no se pinta con los colores del vecino.
- No ordena por profundidad: el orden de dibujo es el orden de las llamadas.
- `audio-math.js` no toca el entorno de audio: es matemática pura testeable.
