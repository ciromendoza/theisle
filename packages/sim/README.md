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
  `runResumeRatio`), hambre y sed (drenaje por actividad × multiplicador;
  beber o comer cuenta como `rest`), daño al llegar a cero y muerte con la
  salud en cero. Al cambiar un máximo (growth o config en caliente) conserva
  la proporción del valor. Saltea entidades muertas.
- `createGrowthSystem(getGameConfig)` → sistema `(world, dt)`: el crecimiento
  es lineal —growth avanza `dt / timeToAdultSec` hasta 1, con el
  `timeToAdultSec` de la especie vigente—. Saltea entidades muertas.
- `createFoodNodes()` → `syncFoodNodes(nodes, world, foods)` /
  `tickFoodNodes(nodes, world, foods, dt)` → estado de los nodos de comida de
  `world.json` (un `Map` por id con `remaining` y `respawnIn`): sincroniza con
  la config (recorta el restante al `amount` vigente, crea llenos, quita
  ausentes) y repone un nodo agotado tras `respawnSec`. Sin config, no-op.
- `nearestInteractable(pos, diet, configs, nodes)` → objetivo en rango para
  beber o comer (agua siempre; comida según la dieta; empate por orden de
  declaración, agua antes que comida) o `null`.
- `createInteractSystem(getGameConfig, nodes)` → sistema `(world, dt)` de
  interacción: con `intentInteract` bebe (`drinkPerSec` hasta el máximo) o
  come (`eatPerSec` hasta lo restante y lo necesario, `hunger += unidades ×
  hungerPerAmount`, sin sobrealimentar) del objetivo más cercano en rango;
  `requireStill` lo bloquea en movimiento; el dino muerto no interactúa y el
  objetivo agotado no cuenta. Marca `isInteracting` para el metabolismo.
- `evalCurve(points, x)`, `statAt(field, growth, curves)`,
  `statsAt(species, growth, curves)`, `stageOf(stages, growth)`,
  `nextGrowth(growth, dtSeconds, timeToAdultSec)` → curvas por tramos y
  stats por growth (módulos puros).
- `checkGameConfig(configs)` → `{ ok, errors }`: reglas semánticas que el
  esquema no expresa (min <= max, etapas desde 0 y ascendentes, curvas
  nombradas existentes, tablas de curvas con x en [0, 1], estrictamente
  ascendente, primer x 0 y último x 1, especie del jugador existente y con
  dieta del enum, dietas de cada tipo de comida del enum, campos positivos de
  comida, ids únicos entre puntos de agua y nodos, cada nodo apunta a un tipo
  de comida existente). Cada error trae `file`, `path` y `message`.
- `createSpeciesRegistry()` → `{ idOf(name), nameOf(id) }`: ids estables por
  nombre; solo agrega, nunca reordena ni reutiliza.
- `ensureDinoComponents(world)` / `componentsOf(world)` / `spawnDino(world,
  id, options)` → componentes del dino en typed arrays (growth, health,
  stamina, hunger, thirst, speciesId, isDead, canRun, intentRun,
  intentInteract, isInteracting, máximos cacheados, nombre de especie) y
  spawn con barras llenas para el growth.

Los sistemas se ejecutan en el orden interacción → movimiento → metabolismo →
crecimiento (un tick de `data/sim.json` por paso) y se llevan la config por
inyección de una función lectora: se consulta en cada tick, así el hot reload
surte efecto sin reiniciar el dino. Los sistemas resuelven la especie por
nombre (nunca por id ni por orden de claves).

## Qué NO hace este paquete

- No toca la pantalla, el audio ni el teclado.
- No mide tiempos ni genera azar por su cuenta; todo entra por parámetro.
- No lee archivos: la config llega por inyección de funciones lectoras.
- No define reglas de juego ni números de juego (viven en `data/`).
