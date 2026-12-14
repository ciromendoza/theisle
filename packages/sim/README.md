# ISLE-LITE — packages/sim

Simulación headless y determinista sobre core. Sin DOM, sin canvas, sin audio.
Depende solo de `core` (y hoy solo lo referencia por tipos).

## API pública (`src/index.js`)

- `createFixedStepLoop({ step, simConfig })` → `{ advance(elapsedSec) }`
  devuelve `{ steps, alpha }`. `simConfig()` devuelve la config vigente de
  `data/sim.json` (`tickHz`, `maxStepsPerFrame`), se consulta en cada avance y
  así una recarga en caliente surte efecto. El tiempo entra siempre como
  parámetro: este paquete no mide tiempos por su cuenta. `alpha ∈ [0, 1)` es
  la fracción de paso acumulada para interpolar en el render. Al llegar al
  tope de pasos por frame se descarta el exceso de deuda (sin espiral).
- `createMovementSystem(getConfig)` → sistema `(world, dt) => void` que integra
  intención × velocidad × dt sobre `pos` y guarda `posPrev` para interpolar.
  `getConfig()` devuelve `{ speedMps }` (data/entity.json) y se consulta en
  cada tick.

Los sistemas son funciones `(world, dt) => void` y se ejecutan en el orden que
el cliente decida; en este paso solo hay movimiento.

## Qué NO hace este paquete

- No toca la pantalla, el audio ni el teclado.
- No mide tiempos ni genera azar por su cuenta; todo entra por parámetro.
- No lee archivos: la config llega por inyección de funciones lectoras.
- No define reglas de juego ni números de juego (viven en `data/`).
