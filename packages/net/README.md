# packages/net — protocolo v0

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

## Mensajes v0

| Dir | Mensaje | Campos |
|-----|---------|--------|
| C→S | `join` | `species` (opcional, se valida contra species.json) |
| C→S | `input` | `seq` (entero ≥ 0), `x`, `y` (números finitos), `run`, `interact`, `sitToggle` (booleanos) |
| C→S | `ping` | `n` (entero; el cliente manda 1 por segundo y mide el RTT con el `pong`) |
| S→C | `welcome` | `playerId`, `configHash`, `tickHz`, `snapshotHz` |
| S→C | `snapshot` | `snapshot` (el snapshot del host sin tocar) + `lastSeqs` (acuse: playerId → última seq CONSUMIDA, 0 si ninguna) + `queueDepths` (opcional: playerId → profundidad de la cola del servidor) |
| S→C | `pong` | `n` (eco del ping) |
| S→C | `error` | `reason` |

Los campos extra se ignoran. `lastSeqs` y `queueDepths` se validan (objetos con
enteros ≥ 0) y el servidor los mantiene por jugador; no mezcla jugadores.

## Cola de entradas y acuse

El servidor encola cada `input` por jugador y consume **UNA entrada por paso
de simulación** (no por llamada de avance), en orden de seq. Con la cola
vacía repite la última intención sin eventos (`sitToggle` no se repite).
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

## Tests

`npm test` (requiere `npm ci` antes) corre `test/protocol.test.js`.
