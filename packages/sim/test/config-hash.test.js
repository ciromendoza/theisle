// @ts-check
/**
 * Hash de configuración: FNV-1a con sus vectores conocidos, JSON canónico con
 * claves ordenadas, estabilidad ante el orden de claves y sensibilidad a
 * cambios de valor.
 */
import test from 'node:test';
import assert from 'node:assert';
import { canonicalJson, fnv1a32, configHash } from '../src/config-hash.js';
import { fnv1a32OfBytes } from '../src/fnv1a.js';

test('fnv1a32 usa los vectores conocidos del algoritmo', () => {
  assert.strictEqual(fnv1a32OfBytes(new Uint8Array(0)), 0x811c9dc5, 'vacío');
  assert.strictEqual(fnv1a32OfBytes(new Uint8Array([0x61])), 0xe40c292c, 'byte "a"');
  assert.strictEqual(fnv1a32('a'), 'e40c292c', 'texto "a"');
  assert.match(fnv1a32('isle-lite'), /^[0-9a-f]{8}$/, 'hex de 8 caracteres');
});

test('canonicalJson ordena claves recursivamente y conserva el orden de los arrays', () => {
  assert.strictEqual(
    canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } }),
    '{"a":{"c":[3,{"e":2,"f":1}],"d":2},"b":1}',
  );
  assert.strictEqual(canonicalJson([2, 1]), '[2,1]', 'los arrays no se ordenan');
  assert.strictEqual(canonicalJson(undefined), 'null');
});

test('configHash es estable e independiente del orden de las claves', () => {
  const a = configHash({ sim: { tickHz: 20, maxStepsPerFrame: 5 }, net: { port: 8081 } });
  const b = configHash({ net: { port: 8081 }, sim: { maxStepsPerFrame: 5, tickHz: 20 } });
  assert.strictEqual(a, b, 'mismo contenido, distinto orden de claves');
  assert.match(a, /^[0-9a-f]{8}$/);
  assert.strictEqual(a, configHash({ sim: { tickHz: 20, maxStepsPerFrame: 5 }, net: { port: 8081 } }), 'estable');
});

test('configHash cambia si cambia un valor (o una clave)', () => {
  const base = configHash({ sim: { tickHz: 20 } });
  assert.notStrictEqual(base, configHash({ sim: { tickHz: 21 } }), 'valor distinto');
  assert.notStrictEqual(base, configHash({ sim: { tickHz: 20, extra: 0 } }), 'clave agregada');
  assert.notStrictEqual(base, configHash({ net: { tickHz: 20 } }), 'clave renombrada');
});
