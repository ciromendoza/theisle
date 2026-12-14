# ISLE-LITE — packages/client

Cliente de navegador: input, render, audio posicional y orquestación. Va sobre
`sim` y `core`; no define reglas de juego (todo vive en `data/`).

## Módulos

- `config-runtime.js` → carga y valida `data/*.json` con un `ConfigStore` por
  archivo (lectura por fetch inyectada), y los recarga al evento SSE
  `config-changed`. La carga inicial inválida lanza (no arranca); una recarga
  inválida conserva la última config válida y queda en el overlay.
- `input.js` → teclado (WASD y flechas) a intención normalizada.
- `renderer.js` → interfaz `Renderer`: `{ begin(camera), drawRects(batch),
  drawCircles(batch), end() }` + `assertRenderer()`. Unidades en metros.
- `canvas2d-renderer.js` → implementación Canvas 2D de la interfaz.
- `scene.js` → arma los batches (cuadrado interpolado + beacon como círculo),
  la cámara sigue al jugador y devuelve la posición del oyente.
- `audio-math.js` → fórmulas puras de atenuación y paneo (sin Web Audio).
- `audio-bus.js` → `setListener(pos)`, `playAt(eventId, pos)` (voz con
  oscilador a `toneHz`; devuelve `{ stop() }`), `unlock()` y `refresh()`.
  Paneo equal-power con StereoPannerNode (sin HRTF ni PannerNode) y ganancia
  `event.gain * spatialGain`; silencio total desde `audibleRadiusM`.
- `debug-overlay.js` → ms por frame, ms de simulación, FPS y errores de config.
- `main.js` → orquesta todo; el tiempo del frame se mide acá y se pasa como
  parámetro al loop fijo de `sim`.

## API pública

Para el resto del juego: la interfaz `Renderer` (para sumar otra
implementación), la interfaz del `AudioBus` y las fórmulas de `audio-math.js`.

## Qué NO hace este paquete

- No define reglas de juego ni números de juego (viven en `data/`).
- No hay red, ni mundo, ni dinosaurio todavía.
- No reacciona a cambios en `.js`, `.css`, `.html` ni en `data/schema/`: eso
  requiere refrescar la página a mano.
- `audio-math.js` no toca el entorno de audio: es matemática pura testeable.
