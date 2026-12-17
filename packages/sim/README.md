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
- `stepEntityMovement(state, intent, params, terrain, dt)` (step-movement.js)
  → la física del dino, PURA y compartida por el sistema de movimiento y la
  predicción del cliente: intención × velocidad × multiplicador de terreno ×
  dt con colisión por ejes (x primero, después y: desliza por las paredes).
  MUTA `state.x/y` y devuelve void. Reproduce el almacén del servidor:
  posición e intención en f32 (`Math.fround`) como los Float32Array del mundo.
  La intención llega saneada (el host en `setInput`, el predictor con
  `sanitizeIntent`); `maxIntentLength` documenta el contrato. El dino sentado
  o muerto no se mueve.
- `createGameHost({ getGameConfigs, capacity, beforeStep })` → host headless
  con N jugadores (`capacity` por defecto `net.maxPlayers` de `data/net.json`;
  `beforeStep` es un gancho que corre antes de cada paso fijo — el servidor
  entrega allí una entrada de su cola por jugador y por paso — y también se
  instala con `setBeforeStep(fn)`): `addPlayer(id, { species? })` (devuelve el id de entidad; especie
  por defecto la de `entity.json`, spawn la de `world.json`; al reutilizar una
  entidad liberada resetea TODOS sus componentes: nada de hambre, sed,
  sentado ni latch heredados), `removePlayer(id)`, `setInput(id, intent)`
  (entrada saneada para la red: ejes numéricos finitos en [-1, 1] con
  longitud máxima 1 — cualquier otra cosa 0 — y `run`/`interact`/`sitToggle`/
  `bite` solo si son exactamente `true`; un id desconocido lanza error claro),
  `advance(elapsedSec)`, `getWorld()`, `getTick()` y `snapshot()`. Compartido por host (una
  sola instancia): nodos de comida (`foodNodes`), reloj de día/noche
  (`dayClock`) y grilla de terreno (`getGrid`). El orden por tick es el del
  juego (interacción → sentado → mordida → movimiento → metabolismo →
  crecimiento → reloj) y cada sistema itera las entidades vivas en orden
  ascendente de id:
  la disputa de un nodo se resuelve por id de ENTIDAD (no por orden de alta)
  y la comida del nodo baja una sola vez por unidad consumida. NO hay
  colisión dino contra dino. Sin DOM ni relojes (el tiempo entra por
  parámetro): un servidor Node lo ejecuta tal cual y el cliente de un
  jugador lo usa en proceso.
- `createBiteSystem(getGameConfigs, getTick)` / `markBite` (bite.js) → la
  mordida básica (M5b1): marca `intentBite` (evento consumido siempre),
  compuertas (vivo, NO sentado, recarga en 0, stamina suficiente), un
  objetivo vivo al alcance y dentro del cono (borde-a-borde ≤ `rangeM`,
  cono ± `arcDeg/2`, bordes inclusivos; más cercano, empate por id de entidad
  menor; el sentado SÍ es objetivo y se levanta al recibir daño), daño =
  `biteDamage(growth)` × clamp(masaA/masaT, `massFactorMin`, `massFactorMax`)
  sin bajar de 0 y `lastDamagedTick` = tick del paso (getTick inyectado =
  `state.tick + 1`). Morder al aire gasta stamina y arma la recarga. Las
  simultáneas A↔B se resuelven con los estados previos (dos pasadas,
  determinista). Los archivos y valores viven en `data/combat.json` y
  `biteDamage` de `species.json` (reglas en `combat-rules.js`).
- `snapshotOf(world, aux)` / `applySnapshot(world, snap)` /
  `REPLICATED_COMPONENTS` → snapshots JSON-serializables: número de tick,
  `timeOfDay`, nodos de comida (restante y temporizador) y por jugador su id
  externo, especie y componentes replicados (la lista vive SOLO en
  `snapshot.js`: pos, growth, health, stamina, hunger, thirst, isDead,
  isSitting, canRun, y M5b1: facingX, facingY, biteCooldownRemaining,
  lastDamagedTick — este último entero con centinela -1 = nunca dañado).
  `applySnapshot` escribe sobre un mundo espejo mapeando
  por id EXTERNO (los ids de entidad del espejo pueden diferir): crea las
  entidades que falten, escribe los replicados y ELIMINA las de jugadores
  ausentes del snapshot. Los máximos NO se replican: los que usa el HUD
  (salud, stamina, hambre, sed) se derivan de la config y la etapa, así que
  un cliente necesita las mismas configs que el host. Sin binario ni delta:
  **pendiente**.
- `configHash(configs)` / `canonicalJson(value)` / `fnv1a32(text)` /
  `fnv1a32OfBytes(bytes)` → hash de configuración (FNV-1a de 32 bits sobre el
  JSON canónico con claves ordenadas, en hex de 8 caracteres): el servidor lo
  manda en `welcome` y el cliente compara contra el propio; si difieren, los
  datos de `data/` no coinciden y el overlay avisa sin bloquear. Puro y
  estable ante el orden de claves.
- `loadGameConfigs({ readFile })` + `CONFIG_FILES`, `GAME_CONFIG_FILES`,
  `gameConfigsFrom`, `parseConfigText`, `checkConfigFile` → carga de config
  sin navegador: lista de archivos, parseo, esquema (con los defaults del
  esquema) y reglas semánticas, con la LECTURA INYECTADA (`readFile`
  síncrono: `fs` en Node, fetch en el navegador). Devuelve las configs
  desempaquetadas o lanza `ConfigError` con archivo y ruta. El
  `config-runtime` del cliente usa este mismo pipeline.
- `createMovementSystem(getGameConfig, getGrid)` → sistema `(world, dt)` que
  integra intención × velocidad × multiplicador de terreno × dt sobre `pos`
  y guarda `posPrev` para interpolar. La velocidad (caminar o correr) sale de
  la especie y el growth; el multiplicador, de la celda bajo el centro del
  dino. La colisión trata al dino como un círculo de radio sizeM/2 y resuelve
  por ejes separados (x primero, después y): si el círculo propuesto toca una
  celda no caminable (o el exterior del mapa), ese eje no avanza y el dino se
  desliza por las paredes. Si el círculo actual ya se superpone con lo
  bloqueado (creció pegado a una pared o el mapa cambió en caliente), solo se
  permite un eje cuya posición propuesta no se meta más adentro: puede salir,
  sin teletransportarlo. El dino muerto no se mueve.
- `createMetabolismSystem(getGameConfig)` → sistema `(world, dt)` de stamina
  (gasto al correr; regeneración según actividad, salvo sentado que la saltea:
  la regen sentada la aplica el sistema de sentado), hambre y sed (drenaje por
  actividad × multiplicador —`rest`, `walk`, `run` y `sit`—; beber o comer
  cuenta como `rest`), daño al llegar a cero y muerte con la salud en cero.
  Al cambiar un máximo (growth o config en caliente) conserva la proporción
  del valor. Al morir, limpia el estado sentado y su marca pendiente.
- `createSitSystem()` → sistema `(world, dt)` del estado sentado (tecla C,
  alternado por el latch `intentSitToggle`: una pulsación alterna una vez,
  consumida incluso con el dino muerto —que no se sienta—, y limpiada al
  reaparecer o cambiar de especie). Sentado, la regeneración de stamina es
  exactamente `sitting.staminaRegenPerSec` y REEMPLAZA a la de reposo (no se
  suma); cura salud `sitting.healFractionPerSec` × salud máxima por segundo,
  solo con hambre y sed en cero (`healRequiresFed`), hasta el máximo; consume
  menos hambre y sed (multiplicador `sit` de `metabolism.json`); y se levanta
  solo al intentar moverse (la regen de carrera vuelve a aplicar con
  `runResumeRatio`). El dino muerto no se sienta.
- `createGrowthSystem(getGameConfig)` → sistema `(world, dt)`: el crecimiento
  es lineal —growth avanza `dt / timeToAdultSec` hasta 1, con el
  `timeToAdultSec` de la especie vigente—. Saltea entidades muertas.
- `createFoodNodes()` → `syncFoodNodes(nodes, world, foods)` /
  `tickFoodNodes(nodes, world, foods, dt)` → estado de los nodos de comida de
  `world.json` (un `Map` por id con `remaining` y `respawnIn`): sincroniza con
  la config (recorta el restante al `amount` vigente, crea llenos, quita
  ausentes) y repone un nodo agotado tras `respawnSec`. Sin config, no-op.
- `createTerrainGrid(map, terrains)` → grilla de `map.json`: las filas pasan
  a un typed array de ids de terreno; consultas `terrainAt`, `isWalkableAt`
  (fuera del mapa: no caminable), `speedMultiplierAt` (fuera: 1),
  `minClearance` (despeje firmado a las celdas bloqueadas y al exterior) y
  `reachableCells` (BFS de 4 vecinos sobre celdas caminables; ignora el
  tamaño del dino: un paso de una celda de ancho puede ser demasiado angosto
  para un dino grande). `createTerrainState(getGameConfigs)` devuelve la
  grilla vigente y la reconstruye al cambiar map/terrain en caliente.
- `createDayClock(getGameConfigs)` → reloj de día/noche con estado
  `timeOfDay` (fracción 0 a 1): `tick(dt)` suma dt/dayLengthSec y da la
  vuelta al pasar de 1; se ejecuta una vez por paso fijo, no depende del dino
  y sigue corriendo con el dino muerto. `startTimeOfDay` solo se aplica al
  arrancar: un cambio en caliente NO mueve el reloj; si `dayLengthSec` cambia
  en caliente se conserva la fracción actual. `sampleLight(timeOfDay,
  keyframes)` → `{ color, alpha, phaseName }` interpolando color (por canal) y
  alpha entre keyframes (el último interpola hacia el primero dando la vuelta;
  phaseName es el name del keyframe que empezó más recientemente).
  `timeOfDayToClock(timeOfDay, hourAtZero)` → `{ hours, minutes }` (24 h) y
  `formatClock` → "HH:MM" con relleno de ceros; `parseHexColor` es el parseo
  de #rrggbb, puro.
- `nearestInteractable(pos, diet, configs, nodes)` → objetivo en rango para
  beber o comer (agua siempre; comida según la dieta; empate por orden de
  declaración, agua antes que comida) o `null`.
- `createInteractSystem(getGameConfig, nodes)` → sistema `(world, dt)` de
  interacción: con `intentInteract` bebe (`drinkPerSec` hasta el máximo) o
  come (`eatPerSec` hasta lo restante y lo necesario, `hunger += unidades ×
  hungerPerAmount`, sin sobrealimentar) del objetivo más cercano en rango;
  `requireStill` lo bloquea para empezar en movimiento (estar sobre el
  objetivo es estar quieto, con o sin interacción); el dino muerto no
  interactúa y el objetivo agotado no cuenta. Marca `isInteracting` para el
  metabolismo.
- `evalCurve(points, x)`, `statAt(field, growth, curves)`,
  `statsAt(species, growth, curves)`, `stageOf(stages, growth)`,
  `nextGrowth(growth, dtSeconds, timeToAdultSec)` → curvas por tramos y
  stats por growth (módulos puros). Sin nombre de curva se interpola directo
  entre min y max: el default `linear` lo materializa el esquema
  (`species.schema.json`), no el código.
- `checkGameConfig(configs)` → `{ ok, errors }`: reglas semánticas que el
  esquema no expresa (min <= max, etapas desde 0 y ascendentes, curvas
  nombradas existentes, tablas de curvas con x en [0, 1], estrictamente
  ascendente, primer x 0 y último x 1, especie del jugador existente y con
  dieta del enum, dietas de cada tipo de comida del enum, campos positivos de
  comida, ids únicos entre puntos de agua y nodos, cada nodo apunta a un tipo
  de comida existente) y las de terreno/mapa (`map-rules.js`): claves de
  exactamente un carácter, speedMultiplier y cellSizeM positivos, filas
  rectangulares (mismo largo, al menos una fila), cada carácter del mapa
  existe, spawn/agua/comida dentro del mapa y sobre celda caminable y
  alcanzables desde el spawn por celdas caminables (adyacencia de 4 vecinos;
  ignora el tamaño del dino), y desplazamiento máximo por tick (speedRun.max ×
  el mayor multiplicador ÷ tickHz) menor que cellSizeM/2, y las de
  día/noche (`daynight-rules.js`): dayLengthSec > 0, al menos 2 keyframes, t
  estrictamente ascendente con el primero en 0 y el último menor que 1, alpha
  entre 0 y 1, name no vacío y color #rrggbb, y las de sentado
  (`sit-rules.js`): `sitting.healFractionPerSec` y
  `sitting.staminaRegenPerSec` >= 0, multiplicadores de la actividad `sit` >
  0 y `render.json -> sittingScale` en (0, 1], y las de red
  (`net-rules.js`): `snapshotHz` > 0 y <= `tickHz` de `sim.json`,
  `maxPlayers` entero en 1..64 (el tope del mundo de core), positivos en
  `maxInputsPerSec`, `maxMessageBytes`, `maxBufferedBytes`,
  `joinTimeoutSec`, `rateViolationLimit`, `maxInputQueue`,
  `maxPendingInputs` (>= `maxInputQueue`), `reconcileSmoothSec`,
  `reconcileSnapDistanceM`, `pingIntervalSec`, `pingExpireSec`,
  `interpolationDelaySec` (>= `1 / snapshotHz`), `snapshotBufferSec` (> `2 *
  interpolationDelaySec`), `clockSyncWindowSec`, `teleportDistanceM` (>
  `reconcileSnapDistanceM`) y `rateWindowSec`, y `simStallDefaultMs` >= 0
  (0 válido). Cada error trae `file`, `path` y `message`. Los campos ausentes
  de `net.json` se saltean (los defaults viven en el esquema).
- `createSpeciesRegistry()` → `{ idOf(name), nameOf(id) }`: ids estables por
  nombre; solo agrega, nunca reordena ni reutiliza.
- `ensureDinoComponents(world)` / `componentsOf(world)` / `spawnDino(world,
  id, options)` → componentes del dino en typed arrays (growth, health,
  stamina, hunger, thirst, speciesId, isDead, canRun, intentRun,
  intentInteract, isInteracting, máximos cacheados, nombre de especie) y
  spawn con barras llenas para el growth.

Los sistemas se ejecutan en el orden interacción → movimiento → metabolismo →
crecimiento (un tick de `data/sim.json` por paso; el reloj de día/noche avanza
al final del mismo paso, sin cambiar ese orden) y se llevan la config por
inyección de una función lectora: se consulta en cada tick, así el hot reload
surte efecto sin reiniciar el dino. Los sistemas resuelven la especie por
nombre (nunca por id ni por orden de claves).

## Qué NO hace este paquete

- No toca la pantalla, el audio ni el teclado.
- El reloj de día/noche no tiene efectos sobre el juego (visión, olor, IA ni
  stamina): es hora y tinte visual, sin más.
- No mide tiempos ni genera azar por su cuenta; todo entra por parámetro.
- No lee archivos: la config llega por inyección de funciones lectoras.
- No define reglas de juego ni números de juego (viven en `data/`).
