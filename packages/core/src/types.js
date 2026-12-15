// @ts-check
/**
 * ISLE-LITE — tipos compartidos de core (solo JSDoc; este archivo no ejecuta nada).
 * Se referencian desde cualquier paquete con import() de tipos, por ejemplo
 * `@typedef {import('./types.js').World} World`.
 */

/**
 * Configuración de la entidad controlable (data/entity.json).
 * @typedef {Object} EntityConfig
 * @property {number} version Versión del formato.
 * @property {string} species Clave de la especie en species.json.
 * @property {number} [startGrowth] Growth inicial (0 = cria, 1 = adulto; default 0).
 */

/**
 * Configuración del oyente de audio (data/audio.json → listener).
 * @typedef {Object} AudioListenerConfig
 * @property {string} pan Modelo de paneo (solo "equal_power").
 * @property {string} rolloff Curva de atenuación (solo "inverse").
 * @property {number} refDistanceM Distancia de referencia en metros.
 * @property {number} maxDistanceM Distancia máxima de la curva en metros.
 */

/**
 * Evento de audio (data/audio.json → events.<id>). Las posiciones van en metros.
 * @typedef {Object} AudioEventConfig
 * @property {number} gain Ganancia base del evento (0 a 1).
 * @property {number} audibleRadiusM Radio audible en metros; más allá hay silencio.
 * @property {number} fadeStartRatio Fracción (0 a 1) del radio donde empieza el fundido lineal.
 * @property {boolean} loop Si la voz persiste en el tiempo.
 * @property {number[]} posM Posición fija [x, y] en metros.
 * @property {number} toneHz Frecuencia del tono sintetizado.
 */

/**
 * Configuración de audio completa (data/audio.json).
 * @typedef {Object} AudioConfig
 * @property {number} version
 * @property {AudioListenerConfig} listener
 * @property {Record<string, AudioEventConfig>} events
 */

/**
 * Configuración de simulación (data/sim.json).
 * @typedef {Object} SimConfig
 * @property {number} version
 * @property {number} tickHz Pasos de simulación por segundo.
 * @property {number} maxStepsPerFrame Tope de pasos por frame.
 */

/**
 * Configuración de render (data/render.json).
 * @typedef {Object} RenderConfig
 * @property {number} version
 * @property {number} pixelsPerMeter Escala de dibujo.
 * @property {string} backgroundColor Color de fondo.
 * @property {string} beaconColor Color del beacon.
 * @property {number} beaconRadiusM Radio visual del beacon en metros.
 */

/**
 * Cámara del frame. La posición va en metros y el origen en el centro del canvas.
 * @typedef {Object} Camera
 * @property {number} xM
 * @property {number} yM
 * @property {number} pixelsPerMeter
 * @property {string} backgroundColor
 */

/**
 * Rectángulo centrado, en metros.
 * @typedef {Object} RectItem
 * @property {number} xM
 * @property {number} yM
 * @property {number} wM
 * @property {number} hM
 * @property {string} color
 */

/**
 * Círculo, en metros.
 * @typedef {Object} CircleItem
 * @property {number} xM
 * @property {number} yM
 * @property {number} rM
 * @property {string} color
 */

/**
 * Interfaz Renderer: contrato entre la escena y la implementación de dibujo.
 * @typedef {Object} Renderer
 * @property {(camera: Camera) => void} begin Prepara el frame y coloca la cámara.
 * @property {(batch: RectItem[]) => void} drawRects Dibuja un lote de rectángulos.
 * @property {(batch: CircleItem[]) => void} drawCircles Dibuja un lote de círculos.
 * @property {() => void} end Presenta el frame.
 */

/**
 * Mundo ECS mínimo (lo crea createWorld en world.js).
 * Los componentes guardan 2 floats por entidad en el índice id * 2.
 * @typedef {Object} World
 * @property {number} capacity Cantidad máxima de entidades.
 * @property {{ pos: Float32Array, posPrev: Float32Array, intent: Float32Array }} components Componentes en arreglos tipados.
 * @property {Uint8Array} alive 1 si la entidad existe, 0 si está libre.
 * @property {() => number} createEntity Reserva una entidad y devuelve su id.
 * @property {(id: number) => boolean} destroyEntity Libera una entidad; false si no existía.
 */

/**
 * Error de validación de esquema.
 * @typedef {Object} SchemaError
 * @property {string} path Ruta del campo, p. ej. "events.beacon.gain" o "posM[1]".
 * @property {string} message Motivo del error.
 * @property {string} [file] Archivo propio del error (opcional; si falta se usa el del store).
 */

/**
 * Resultado de validar un valor contra un esquema.
 * @typedef {Object} ValidationResult
 * @property {boolean} ok
 * @property {SchemaError[]} errors
 * @property {any} value Valor con los defaults del esquema aplicados.
 */
