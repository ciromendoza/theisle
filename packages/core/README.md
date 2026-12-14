# ISLE-LITE — packages/core

Núcleo sin dependencias: ECS, RNG sembrable, validador de esquemas y
ConfigStore. No importa nada externo y no usa relojes ni azar del entorno.
Los tipos compartidos viven en `src/types.js` (solo JSDoc).

## API pública (`src/index.js`)

- `createWorld({ capacity })` → mundo ECS mínimo: entidades como enteros,
  componentes en typed arrays (`pos`, `posPrev`, `intent`; 2 floats por
  entidad en el índice `id * 2`), `createEntity()`, `destroyEntity(id)`.
  Los sistemas son funciones `(world, dt) => void` y viven en `sim`.
- `createRng(seed)` → `{ next(), nextInt(maxExclusive) }`. PRNG xorshift32:
  misma semilla, misma secuencia.
- `validateSchema(value, schema)` → `{ ok, errors, value }`, con los defaults
  del esquema aplicados en `value`. Cada error es `{ path, message }` con
  rutas como `speedMps`, `events.beacon.gain` o `posM[1]`.
- `formatErrors(fileName, errors)` → texto con archivo, ruta y motivo.
- `ConfigStore` (y `ConfigError`) → ver más abajo.

## Subconjunto de JSON Schema

Soportado: `type` (`object`, `array`, `string`, `number`, `integer`,
`boolean`), `required`, `properties`, `additionalProperties: false`, `items`,
`minItems`, `maxItems`, `enum`, `minimum`, `maximum`, `default` (se aplican al
validar; los valores por defecto viven en el esquema, nunca en el código).

NO soportado: `$ref`, `$defs`, `oneOf`, `anyOf`, `allOf`, `not`, `if/then/else`,
`pattern`, `format`, `const`, `multipleOf`, `uniqueItems`, `type` como lista y
`additionalProperties` como esquema.

Las claves de esquema desconocidas para el validador (p. ej. `title`,
`description`, `$schema`) se ignoran en la validación.
Así los archivos siguen siendo JSON Schema válido: VS Code aplica todo lo que
entiende (mapeo en `.vscode/settings.json`) y el validador propio solo su
subconjunto. Los esquemas de `data/schema/` usan esta táctica para las claves
decorativas; la longitud de `posM` la validan el validador propio y VS Code con
`minItems`/`maxItems`.

## ConfigStore

Un almacén por archivo JSON. No lee archivos: se le inyectan `read()` y el
esquema (así core sigue sin depender de ningún entorno).

- `get(path)` → valor en una ruta con puntos (`""` devuelve la config completa).
- `onChange(path, cb)` → `cb(nuevo, anterior)` cuando ese valor cambia tras una
  recarga exitosa; `path: ""` observa la config completa.
- `onError(cb)` → aviso cuando una recarga inválida conserva la última válida.
- `load()` → lee, parsea, valida y aplica. Primera carga inválida: lanza
  `ConfigError` (el juego no arranca). Recarga inválida: devuelve `false`,
  conserva la última config válida, expone `lastError` y avisa a `onError`.

## Qué NO hace este paquete

- No lee archivos ni hace peticiones: el lector se inyecta.
- No define reglas de juego ni números de juego (todo eso vive en `data/`).
- No mide tiempos ni genera azar del entorno.
- No toca la pantalla, el audio ni el teclado.
