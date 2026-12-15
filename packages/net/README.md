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
| S→C | `snapshot` | `snapshot` (el snapshot del host sin tocar) + `lastSeqs` (acuse: playerId → última seq procesada, 0 si ninguna) |
| S→C | `pong` | `n` (eco del ping) |
| S→C | `error` | `reason` |

Los campos extra se ignoran. `lastSeqs` se valida (objeto con enteros ≥ 0) y el
servidor lo mantiene por jugador; no mezcla jugadores.

## Límites

El tamaño máximo por mensaje (`maxMessageBytes`, data/net.json) se valida acá.
La tasa de mensajes por segundo y el cierre por reincidencia los aplica el
servidor, no el protocolo.

## Tests

`npm test` (requiere `npm ci` antes) corre `test/protocol.test.js`.
