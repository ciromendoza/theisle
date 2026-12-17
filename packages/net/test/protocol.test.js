// @ts-check
/**
 * Protocolo v0: cada mensaje válido pasa, cada inválido se rechaza con motivo
 * estable, el tamaño máximo se mide en bytes UTF-8 y parseMessage NUNCA lanza
 * por datos malos (tampoco con entradas que no son texto).
 */
import test from 'node:test';
import assert from 'node:assert';
import { parseMessage, utf8Bytes, CLIENT_MESSAGES, SERVER_MESSAGES } from '../src/protocol.js';

/** Mensajes válidos de referencia (ambas direcciones). */
const VALID = [
  ['join sin especie', { t: 'join', protocolVersion: 1 }],
  ['join con especie', { t: 'join', protocolVersion: 1, species: 'carnivoro_a' }],
  ['input completo', { t: 'input', seq: 0, x: -0.5, y: 1, run: true, interact: false, sitToggle: false, bite: false }],
  ['input con seq 5', { t: 'input', seq: 5, x: 0, y: 0, run: false, interact: true, sitToggle: true, bite: true }],
  ['ping', { t: 'ping', n: 7 }],
  ['welcome', { t: 'welcome', protocolVersion: 1, playerId: 'jugador-1', configHash: 'a1b2c3d4', tickHz: 20, snapshotHz: 10 }],
  ['snapshot con acuses', { t: 'snapshot', snapshot: { tick: 3, players: [] }, lastSeqs: { 'jugador-1': 5, 'jugador-2': 0 } }],
  ['snapshot sin jugadores', { t: 'snapshot', snapshot: {}, lastSeqs: {} }],
  ['pong', { t: 'pong', n: 7 }],
  ['error', { t: 'error', reason: 'servidor lleno' }],
];

test('cada mensaje válido del protocolo parsea sin errores', () => {
  for (const [name, msg] of VALID) {
    const result = parseMessage(JSON.stringify(msg));
    assert.ok(result.ok, `${name} debería parsear`);
  }
});

test('los campos extra se ignoran y el mensaje sigue válido', () => {
  const result = parseMessage(JSON.stringify({ t: 'ping', n: 1, extra: 'x', otro: { a: 1 } }));
  assert.ok(result.ok);
});

/** Mensajes inválidos: [nombre, valor crudo, motivo esperado]. */
const INVALID = [
  ['JSON invalido', '{"t":"ping"', 'JSON invalido'],
  ['no es un objeto (array)', '[1,2]', 'no es un objeto'],
  ['no es un objeto (escalar)', '5', 'no es un objeto'],
  ['no es un objeto (null)', 'null', 'no es un objeto'],
  ['tipo desconocido', '{"t":"baile"}', 'tipo desconocido: "baile"'],
  ['sin tipo', '{"n":1}', 'tipo desconocido: undefined'],
  ['tipo no textual', '{"t":7}', 'tipo desconocido: 7'],
  ['join.species no textual', '{"t":"join","species":7}', 'campo invalido: join.species'],
  ['input.seq negativo', '{"t":"input","seq":-1,"x":0,"y":0,"run":false,"interact":false,"sitToggle":false}', 'campo invalido: input.seq'],
  ['input.seq no entero', '{"t":"input","seq":1.5,"x":0,"y":0,"run":false,"interact":false,"sitToggle":false}', 'campo invalido: input.seq'],
  ['input.seq ausente', '{"t":"input","x":0,"y":0,"run":false,"interact":false,"sitToggle":false}', 'campo invalido: input.seq'],
  ['input.x textual', '{"t":"input","seq":0,"x":"5","y":0,"run":false,"interact":false,"sitToggle":false}', 'campo invalido: input.x'],
  ['input.x no finito', '{"t":"input","seq":0,"x":1e999,"y":0,"run":false,"interact":false,"sitToggle":false}', 'campo invalido: input.x'],
  ['input.y ausente', '{"t":"input","seq":0,"x":0,"run":false,"interact":false,"sitToggle":false}', 'campo invalido: input.y'],
  ['input.run no booleano', '{"t":"input","seq":0,"x":0,"y":0,"run":1,"interact":false,"sitToggle":false}', 'campo invalido: input.run'],
  ['input.sitToggle ausente', '{"t":"input","seq":0,"x":0,"y":0,"run":false,"interact":false}', 'campo invalido: input.sitToggle'],
  ['input.bite ausente', '{"t":"input","seq":0,"x":0,"y":0,"run":false,"interact":false,"sitToggle":false}', 'campo invalido: input.bite'],
  ['input.bite no booleano', '{"t":"input","seq":0,"x":0,"y":0,"run":false,"interact":false,"sitToggle":false,"bite":1}', 'campo invalido: input.bite'],
  ['ping.n no entero', '{"t":"ping","n":"7"}', 'campo invalido: ping.n'],
  ['ping.n ausente', '{"t":"ping"}', 'campo invalido: ping.n'],
  ['welcome.playerId vacío', '{"t":"welcome","playerId":"","configHash":"a","tickHz":1,"snapshotHz":1}', 'campo invalido: welcome.playerId'],
  ['welcome.configHash no textual', '{"t":"welcome","playerId":"p","configHash":7,"tickHz":1,"snapshotHz":1}', 'campo invalido: welcome.configHash'],
  ['welcome.tickHz negativo', '{"t":"welcome","playerId":"p","configHash":"a","tickHz":0,"snapshotHz":1}', 'campo invalido: welcome.tickHz'],
  ['welcome.snapshotHz ausente', '{"t":"welcome","playerId":"p","configHash":"a","tickHz":1}', 'campo invalido: welcome.snapshotHz'],
  ['welcome.protocolVersion ausente', '{"t":"welcome","playerId":"p","configHash":"a","tickHz":1,"snapshotHz":1}', 'campo invalido: welcome.protocolVersion'],
  ['welcome.protocolVersion no entero', '{"t":"welcome","protocolVersion":"1","playerId":"p","configHash":"a","tickHz":1,"snapshotHz":1}', 'campo invalido: welcome.protocolVersion'],
  ['snapshot.snapshot no objeto', '{"t":"snapshot","snapshot":[],"lastSeqs":{}}', 'campo invalido: snapshot.snapshot'],
  ['snapshot.lastSeqs no objeto', '{"t":"snapshot","snapshot":{},"lastSeqs":[]}', 'campo invalido: snapshot.lastSeqs'],
  ['snapshot.lastSeqs con negativo', '{"t":"snapshot","snapshot":{},"lastSeqs":{"jugador-1":-1}}', 'campo invalido: snapshot.lastSeqs'],
  ['snapshot.lastSeqs con no entero', '{"t":"snapshot","snapshot":{},"lastSeqs":{"jugador-1":"5"}}', 'campo invalido: snapshot.lastSeqs'],
  ['pong.n no entero', '{"t":"pong","n":1.5}', 'campo invalido: pong.n'],
  ['error.reason no textual', '{"t":"error","reason":7}', 'campo invalido: error.reason'],
];

test('cada mensaje inválido se rechaza con motivo estable, sin lanzar', () => {
  for (const [name, raw, reason] of INVALID) {
    const result = parseMessage(raw);
    assert.ok(!result.ok, `${name} debería rechazarse`);
    assert.strictEqual(result.reason, reason, name);
  }
});

test('el tamaño máximo se mide en bytes UTF-8', () => {
  const raw = '{"t":"join","species":"áéíóú"}';
  assert.strictEqual(utf8Bytes(raw), raw.length + 5, 'cada acento pesa 2 bytes');
  const big = `{"t":"ping","n":1,"pad":"${'a'.repeat(2000)}"}`;
  assert.deepStrictEqual(parseMessage(big, { maxMessageBytes: 1024 }), {
    ok: false, reason: 'supera maxMessageBytes',
  });
  assert.ok(parseMessage(big, { maxMessageBytes: 100000 }).ok, 'sin límite pasa');
  const atLimit = '{"t":"ping","n":1}';
  assert.ok(parseMessage(atLimit, { maxMessageBytes: utf8Bytes(atLimit) }).ok, 'exacto en el límite pasa');
});

test('parseMessage nunca lanza con entradas que no son texto', () => {
  const garbage = [undefined, null, 42, {}, [], true, Symbol('x'), () => {}];
  for (const value of garbage) {
    const result = parseMessage(/** @type {any} */ (value));
    assert.strictEqual(result.ok, false);
  }
});

test('los tipos conocidos cubren ambas direcciones', () => {
  assert.deepStrictEqual(CLIENT_MESSAGES, ['join', 'input', 'ping']);
  assert.deepStrictEqual(SERVER_MESSAGES, ['welcome', 'snapshot', 'pong', 'error']);
  for (const t of [...CLIENT_MESSAGES, ...SERVER_MESSAGES]) {
    assert.ok(VALID.some(([, msg]) => /** @type {any} */ (msg).t === t), `falta un válido para ${t}`);
  }
});
