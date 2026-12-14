# ISLE-LITE — packages/sim

Simulación headless y determinista sobre core. Sin DOM, sin canvas, sin audio.
Depende solo de `core`. Todo lo que define reglas de juego vive en `data/`;
acá solo hay mecanismo.

## API pública (`src/index.js`)

- `createFixedStepLoop({ step, simConfig })` → `{ advance(elapsedSec) }`
  devuelve `{ steps, alpha }`. `simConfig()` devuelve la config vigente de
  `data/sim.json` (`tickHz`, `maxStepsPerFrame`), se consulta en cada avance y
  así una recarga en caliente surte efecto. El tiempo entra siempre como
  parámetro: este paquete no mide tiempos por su cuenta.
- `createMovementSystem(getGameConfig)` → sistema `(world, dt)` que integra
  intención × velocidad × dt sobre `pos` y guarda `posPrev` para interpolar.
  La velocidad (caminar o correr) sale de la especie y el growth; corre si la
  intención trae `run` y el dino puede correr; el dino muerto no se mueve.
- `createMetabolismSystem(getGameConfig)` → sistema `(world, dt)` de stamina
  (gasto al correr, regeneración según actividad, bloqueo de carrera con
  `runResumeRatio`), hambre y sed (drenaje por actividad × multiplicador),
  daño al llegar a cero y muerte con la salud en cero. Al cambiar un máximo
  (growth o config en caliente) conserva la proporción del valor. Saltea
  entidades muertas.
- `createGrowthSystem(getGameConfig)` → sistema `(world, dt)`: el crecimiento
  es lineal —growth avanza `dt / timeToAdultSec` hasta 1, con el
  `timeToAdultSec` de la especie vigente—. Saltea entidades muertas.
- `evalCurve(points, x)`, `statAt(field, growth, curves)`,
  `statsAt(species, growth, curves)`, `stageOf(stages, growth)`,
  `nextGrowth(growth, dtSeconds, timeToAdultSec)` → curvas por tramos y
  stats por growth (módulos puros).
- `checkGameConfig(configs)` → `{ ok, errors }`: reglas semánticas que el
  esquema no expresa (min <= max, etapas desde 0 y ascendentes, curvas
  nombradas existentes, tablas de curvas con x en [0, 1], estrictamente
  ascendente, primer x 0 y último x 1, especie del jugador existente). Cada
  error trae `file`, `path` y `message`.
- `createSpeciesRegistry()` → `{ idOf(name), nameOf(id) }`: ids estables por
  nombre; solo agrega, nunca reordena ni reutiliza.
- `ensureDinoComponents(world)` / `componentsOf(world)` / `spawnDino(world,
  id, options)` → componentes del dino en typed arrays (growth, health,
  stamina, hunger, thirst, speciesId, isDead, canRun, intentRun, máximos
  cacheados, nombre de especie) y spawn con barras llenas para el growth.

Los sistemas se ejecutan en el orden movimiento → metabolismo → crecimiento
(un tick de `data/sim.json` por paso) y se llevan la config por inyección de
una función lectora: se consulta en cada tick, así el hot reload surte efecto
sin reiniciar el dino. Los sistemas resuelven la especie por nombre (nunca
por id ni por orden de claves).

## Qué NO hace este paquete

- No toca la pantalla, el audio ni el teclado.
- No mide tiempos ni genera azar por su cuenta; todo entra por parámetro.
- No lee archivos: la config llega por inyección de funciones lectoras.
- No define reglas de juego ni números de juego (viven en `data/`).
