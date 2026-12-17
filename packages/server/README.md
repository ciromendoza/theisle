# packages/server — servidor WebSocket del host

Ejecuta el host de juego (`createGameHost`) para N jugadores sobre WebSocket
(paquete `ws`, `perMessageDeflate: false`). Node puro: SÍ usa relojes reales
(`performance.now` en main.js; el `clock` es inyectable para tests).

## Arranque

```bash
npm ci          # una vez (instala ws)
npm run server  # ws://127.0.0.1:8081 (data/net.json; env HOST/PORT sobreescriben)
```

Carga `data/` con el cargador de sim (fs) y corre `tick()` a `sim.tickHz`. El
buque del bucle: `host.advance(elapsed)` con el tiempo real; el loop de paso
fijo del host limita cada iteración a `maxStepsPerFrame` pasos — si el proceso
se bloquea, **el tiempo excedente se descarta** (sin ráfaga al reanudar). Los
snapshots se difunden a `net.snapshotHz`, serializando una vez por envío.

## Sesiones

- Conectar no crea jugador: hay `joinTimeoutSec` segundos para enviar
  `{"t":"join"}` (con `protocolVersion` = `PROTOCOL_VERSION` de `net` y
  `species` opcional validado contra species.json; la versión distinta o
  ausente recibe `{"t":"error","reason":"protocolVersion"}` y cierre). Antes
  del join, todo mensaje se ignora.
- Lleno (`maxPlayers`) → `{"t":"error"}` y cierre. El join devuelve
  `{"t":"welcome"}` con `protocolVersion`, `playerId`, `configHash` (FNV-1a de las configs),
  `tickHz` y `snapshotHz`.
- Cada `{"t":"input"}` ENCOLA la entrada de ESE jugador (`input-queue.js`):
  se consume **UNA por paso de simulación** (gancho `beforeStep` del host), en
  orden de seq; con la cola vacía repite la última intención sin eventos
  (`sitToggle` no se repite). La cola se acota por `maxInputQueue` (al
  llenarse se descartan las más viejas) y las seq repetidas o viejas se
  ignoran. El acuse `lastSeqs` es la última seq CONSUMIDA y `queueDepths` la
  profundidad de cada cola; ambos viajan en el snapshot, serializado después
  del último paso (posición y acuse consistentes).
- `{"t":"ping"}` → `{"t":"pong"}` con el mismo `n` (el cliente mide el RTT).

## Robustez (números en data/net.json)

| Regla | Comportamiento |
|-------|----------------|
| `maxMessageBytes` | mensajes más grandes o inválidos se ignoran sin caer |
| `maxInputsPerSec` | ventana de 1 s; los excedentes se descartan (los ping cuentan) |
| `rateViolationLimit` | ventanas consecutivas con exceso antes de cerrar |
| `maxBufferedBytes` | si `ws.bufferedAmount` lo supera, se saltea el envío de ese cliente |
| `joinTimeoutSec` | sin join a tiempo, se cierra la conexión |

JSON malformado, tipos raros o frames binarios nunca tumban el servidor. El
log (conexiones, joins, desconexiones, cierres, errores) no lleva contenido de
mensajes. Cierre limpio con SIGINT/SIGTERM.

## Tests

`test/server.test.js` e `test/server-robust.test.js` usan el paquete `ws` como
cliente sobre `127.0.0.1` con puerto efímero y un reloj inyectado (requiere
`npm ci` previo). `test/remote-interpolation.test.js` (M7d) sube un servidor
real sobre `127.0.0.1` con dos clientes y la simulación de red (150 ms +
jitter + pausas, o unreliable con descartes y reordenamiento) y mide la vista
interpolada de A observando a B a velocidad constante, todo con relojes
virtuales bombeados por el loop del test (sin tiempo real).
