// @ts-check
/**
 * AudioBus: sonido posicional con Web Audio. Paneo equal-power (StereoPannerNode,
 * sin HRTF ni PannerNode) y atenuación por distancia según data/audio.json, con
 * las fórmulas puras de audio-math.js. Los tonos se sintetizan con osciladores.
 * El audio arranca recién con el primer gesto del usuario (unlock()).
 */

import { spatialize } from './audio-math.js';

/**
 * @typedef {import('../../core/src/types.js').AudioConfig} AudioConfig
 * @typedef {import('./audio-math.js').SpatialParams} SpatialParams
 */

/**
 * @typedef {Object} Voice
 * @property {string} eventId
 * @property {number} xM
 * @property {number} yM
 * @property {OscillatorNode} osc
 * @property {GainNode} gain
 * @property {StereoPannerNode} pan
 */

/**
 * @typedef {Object} AudioBusState
 * @property {AudioContext | null} ctx
 * @property {{ xM: number, yM: number }} listener
 * @property {Map<string, Voice>} voices
 * @property {Array<{ eventId: string, xM: number, yM: number }>} pending
 */

/**
 * @typedef {Object} AudioBus
 * @property {() => void} unlock Crea el AudioContext y arranca las voces pendientes.
 * @property {() => void} onFrame Crea el AudioContext si falta y arranca las voces pendientes (una vez por frame, desde el renderer).
 * @property {(pos: { xM: number, yM: number }) => void} setListener Mueve al oyente y reubica las voces.
 * @property {(eventId: string, pos: { xM: number, yM: number }) => { stop: () => void }} playAt Inicia la voz de un evento en una posición.
 * @property {() => void} refresh Reaplica la config vigente (tono, ganancia, posición fija).
 * @property {boolean} isUnlocked
 */

/**
 * @param {AudioConfig} config
 * @param {string} eventId
 * @returns {SpatialParams}
 */
function paramsOf(config, eventId) {
  const ev = config.events[eventId];
  return {
    refDistanceM: config.listener.refDistanceM,
    maxDistanceM: config.listener.maxDistanceM,
    audibleRadiusM: ev.audibleRadiusM,
    fadeStartRatio: ev.fadeStartRatio,
  };
}

/**
 * @param {AudioBusState} bus
 * @param {Voice} voice
 * @param {AudioConfig} config
 */
function applySpatial(bus, voice, config) {
  const ev = config.events[voice.eventId];
  const dx = voice.xM - bus.listener.xM;
  const dy = voice.yM - bus.listener.yM;
  const s = spatialize(dx, dy, paramsOf(config, voice.eventId));
  voice.gain.gain.value = ev.gain * s.gain;
  voice.pan.pan.value = s.pan;
}

/**
 * @param {AudioBusState} bus
 * @param {AudioConfig} config
 * @param {string} eventId
 * @param {number} xM
 * @param {number} yM
 */
function startVoice(bus, config, eventId, xM, yM) {
  const ctx = bus.ctx;
  if (!ctx) throw new Error('audio bloqueado: falta unlock()');
  const ev = config.events[eventId];
  if (!ev) throw new Error(`evento de audio desconocido: ${eventId}`);
  const osc = ctx.createOscillator();
  osc.frequency.value = ev.toneHz;
  const gain = ctx.createGain();
  const pan = ctx.createStereoPanner();
  osc.connect(gain).connect(pan).connect(ctx.destination);
  osc.start();
  const voice = { eventId, xM, yM, osc, gain, pan };
  bus.voices.set(eventId, voice);
  applySpatial(bus, voice, config);
}

/**
 * @param {AudioBusState} bus
 * @param {AudioConfig} config
 */
function unlockBus(bus, config) {
  const ctx = bus.ctx ?? (bus.ctx = new AudioContext());
  const flush = () => {
    for (const p of bus.pending.splice(0)) startVoice(bus, config, p.eventId, p.xM, p.yM);
  };
  // Las voces arrancan recién con el contexto corriendo (Chrome difiere el
  // arranque hasta el gesto); iniciar nodos suspendidos dispara el warning de
  // autoplay y no suena hasta el resume.
  if (ctx.state === 'running') flush();
  else void ctx.resume().then(flush);
}

/**
 * Bomba por frame (la llaman los visores WebGL y Canvas 2D): crea el
 * AudioContext si falta y arranca las voces pendientes cuando el contexto
 * ya corre (tras el gesto de unlock()).
 * @param {AudioBusState} bus
 * @param {AudioConfig} config
 */
function onFrameBus(bus, config) {
  if (!bus.ctx) {
    try {
      bus.ctx = new AudioContext();
    } catch {
      return; // sin Web Audio (DOM de mentira o navegador viejo): bus inerte
    }
  }
  const ctx = bus.ctx;
  if (ctx.state === 'running' && bus.pending.length > 0) {
    for (const p of bus.pending.splice(0)) startVoice(bus, config, p.eventId, p.xM, p.yM);
  }
}

/**
 * @param {AudioBusState} bus
 * @param {AudioConfig} config
 * @param {{ xM: number, yM: number }} pos
 */
function setListenerOn(bus, config, pos) {
  bus.listener.xM = pos.xM;
  bus.listener.yM = pos.yM;
  for (const voice of bus.voices.values()) applySpatial(bus, voice, config);
}

/**
 * @param {AudioBusState} bus
 * @param {AudioConfig} config
 */
function refreshVoices(bus, config) {
  for (const voice of bus.voices.values()) {
    const ev = config.events[voice.eventId];
    if (!ev) continue;
    voice.osc.frequency.value = ev.toneHz;
    if (Array.isArray(ev.posM)) {
      voice.xM = ev.posM[0];
      voice.yM = ev.posM[1];
    }
    applySpatial(bus, voice, config);
  }
}

/**
 * @param {AudioBusState} bus
 * @param {AudioConfig} config
 * @param {string} eventId
 * @param {{ xM: number, yM: number }} pos
 * @returns {{ stop: () => void }}
 */
function playAtEvent(bus, config, eventId, pos) {
  const entry = { eventId, xM: pos.xM, yM: pos.yM };
  if (bus.ctx && bus.ctx.state === 'running') startVoice(bus, config, eventId, entry.xM, entry.yM);
  else bus.pending.push(entry);
  return {
    stop() {
      const i = bus.pending.indexOf(entry);
      if (i >= 0) bus.pending.splice(i, 1);
      const voice = bus.voices.get(eventId);
      if (voice) {
        try { voice.osc.stop(); } catch { /* ya estaba detenida */ }
        bus.voices.delete(eventId);
      }
    },
  };
}

/**
 * @param {{ getAudioConfig: () => AudioConfig }} options
 * @returns {AudioBus}
 */
export function createAudioBus({ getAudioConfig }) {
  if (typeof getAudioConfig !== 'function') {
    throw new TypeError('createAudioBus: falta getAudioConfig() en las opciones');
  }
  /** @type {AudioBusState} */
  const bus = {
    ctx: null,
    listener: { xM: 0, yM: 0 },
    voices: new Map(),
    pending: [],
  };
  return {
    unlock: () => unlockBus(bus, getAudioConfig()),
    onFrame: () => onFrameBus(bus, getAudioConfig()),
    setListener: (pos) => setListenerOn(bus, getAudioConfig(), pos),
    playAt: (eventId, pos) => playAtEvent(bus, getAudioConfig(), eventId, pos),
    refresh: () => {
      if (bus.ctx) refreshVoices(bus, getAudioConfig());
    },
    get isUnlocked() {
      return bus.ctx !== null;
    },
  };
}
