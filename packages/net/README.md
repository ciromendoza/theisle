# packages/net — protocolo

Módulo puro del protocolo de red de ISLE-LITE: parsea y valida los mensajes
JSON de cliente↔servidor sin DOM, sin sockets y sin relojes. El servidor
(Node + ws) y el cliente (WebSocket del navegador) comparten este módulo.

## API

- `parseMessage(raw, { maxMessageBytes })` → `{ ok: true, msg }` o
  `{ ok: false, reason }`. **Nunca lanza** por datos malos: JSON inválido, tipos
  incorrectos, tipos de mensaje desconocidos, binario o mensajes que superan el
  tamaño máximo vuelven como rechazo con motivo estable.
- `utf8Bytes(text)` → tamaño en bytes UTF-8 (para los límites y el overlay).
- `CLIENT_MESSAGES` / `SERVER_MESSAGES` → los tipos conocidos de cada dirección.

## Mensajes (PROTOCOL_VERSION = 1, M5b1)

| Dir | Mensaje | Campos |
|-----|---------|--------|
| C→S | `join` | `protocolVersion` (entero, `PROTOCOL_VERSION` de este módulo), `species` (opcional, se valida contra species.json) |
| C→S | `input` | `seq` (entero ≥ 0), `x`, `y` (números finitos), `run`, `interact`, `sitToggle`, `bite` (booleanos estrictos) |
| C→S | `ping` | `n` (entero; el cliente manda 1 por segundo y mide el RTT con el `pong`) |
| S→C | `welcome` | `protocolVersion`, `playerId`, `configHash`, `tickHz`, `snapshotHz` |
| S→C | `snapshot` | `snapshot` (el snapshot del host sin tocar) + `lastSeqs` (acuse: playerId → última seq CONSUMIDA, 0 si ninguna) + `queueDepths` (opcional: playerId → profundidad de la cola del servidor) |
| S→C | `pong` | `n` (eco del ping) |
| S→C | `error` | `reason` |

Los campos extra se ignoran. `lastSeqs` y `queueDepths` se validan (objetos con
enteros ≥ 0) y el servidor los mantiene por jugador; no mezcla jugadores.

## Cola de entradas y acuse

El servidor encola cada `input` por jugador y consume **UNA entrada por paso
de simulación** (no por llamada de avance), en orden de seq. Con la cola
vacía repite la última intención sin eventos (`sitToggle` y `bite` no se
repiten).
Política de descarte: la cola se acota por `maxInputQueue` (net.json) y al
llenarse se descartan las **más viejas**; las seq repetidas o menores o
iguales que la última consumida se ignoran. El acuse (`lastSeqs`) es la última
seq **consumida** y `queueDepths` la profundidad de cada cola; ambos se leen
al terminar el último paso de cada avance y el snapshot se serializa después:
posición y acuse viajan consistentes.

## Transport y simulador de red

- `Transport` (`transport.js`): interfaz de solo texto (`send`, `onMessage`,
  `onClose`, `close`) + `createWebSocketTransport({ socket })` que envuelve un
  WebSocket (nativo del navegador o el paquete ws de Node) y buferiza los
  envíos hasta la apertura.
- `wrapSimTransport` (`sim-transport.js`): decorador de simulación en AMBOS
  sentidos, con RNG sembrado (el de `core`, uno por dirección), reloj y
  scheduler inyectados. **Modo `ordered` (DEFAULT)**: entrega en orden de
  envío, sin pérdidas ni reordenamientos — **ws sobre TCP no pierde ni
  reordena** — y la "pérdida" (`lossProb`) se modela como una pausa de
  `stallSec` que retrasa ese mensaje y todos los siguientes (head-of-line
  blocking de TCP). **Modo `unreliable`** (`?unreliable=1`): descarta
  (`lossProb`) y puede reordenar (el jitter; más `reorderRatio`, default 0):
  es un **estrés conservador** para probar la reconciliación. En el navegador
  se activa con `?lag=<ms>&jitter=<ms>&loss=<fracción>&stall=<ms>` (default de
  stall: 200 ms) solo con `?server=`; sin esos parámetros no se crea el
  decorador.

## Límites

El tamaño máximo por mensaje (`maxMessageBytes`, data/net.json) se valida acá.
La tasa de mensajes por segundo y el cierre por reincidencia los aplica el
servidor, no el protocolo.

## Interpolación de snapshots (M7d)

- `clock-sync.js` → estimador de offset reloj cliente−servidor: `observe(tick,
  clientTimeSec, serverTimeSec)` registra llegadas y `offsetSec()` devuelve el
  **mínimo** de (llegada − servidor) dentro de la ventana
  `clockSyncWindowSec` (net.json); `count()` y `reset()` (el reinicio SOLO
  ocurre por un welcome nuevo). Los ticks duplicados o menores o iguales al
  último procesado se IGNORAN sin efecto: ningún reinicio por heurística.
- `snapshot-buffer.js` → buffer de snapshots indexado por tiempo de servidor
  (`serverTimeSec = tick / tickHz`). `push(tick, serverTimeSec, snapshot)` →
  boolean (false para duplicados o reordenados: tick <= último procesado);
  `sample(renderTimeSec)` → `{ players, underrun, latest, count }`:
  interpolación lineal exacta de `pos` y `growth` entre los dos snapshots que
  rodean el render, el resto de los campos en escalón (snapshot <= render),
  antes del primer snapshot se usa el primero, superado el último se mantiene
  la última posición y cuenta underrun (sin extrapolar), un hueco se
  interpola entre los que lo rodean, un jugador aparece desde su primera
  muestra y desaparece cuando el paso de referencia ya no lo contiene, y un
  salto mayor que `teleportDistanceM` se dibuja sin interpolar. La poda por
  `snapshotBufferSec` conserva siempre al menos dos muestras; `reset()` es el
  reinicio explícito (welcome nuevo).

## Tests

`npm test` (requiere `npm ci` antes) corre `test/protocol.test.js`,
`test/clock-sync.test.js` y `test/snapshot-buffer.test.js` (incluidos los seis
casos de borde del buffer, cada uno con su test).
