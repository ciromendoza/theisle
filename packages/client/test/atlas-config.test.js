// @ts-check
/**
 * Atlas procedural: el fondo, los colores de prueba y el gutter salen de la
 * config (data/atlas.json), no de constantes del código, y el esquema tiene
 * como default los valores históricos del generador.
 */
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validateSchema } from '../../core/src/index.js';
import { createProceduralAtlas } from '../src/procedural-atlas.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

test('createProceduralAtlas pinta con el fondo, los colores y el gutter de la config', () => {
  /** @type {Array<{ style: string, rect: number[] }>} */
  const calls = [];
  let style = '';
  const ctx = {
    set fillStyle(/** @type {string} */ v) { style = v; },
    get fillStyle() { return style; },
    /** @param {number} x @param {number} y @param {number} w @param {number} h */
    fillRect: (x, y, w, h) => calls.push({ style, rect: [x, y, w, h] }),
  };
  /** @type {any} */
  const g = globalThis;
  const saved = g.document;
  g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try {
    const atlas = createProceduralAtlas({
      size: 64,
      background: '#102030',
      probeColors: ['#aa0000', '#00aa00'],
      gutterPx: 3,
      sprites: {
        white: { x: 0, y: 0, w: 4, h: 4 },
        a: { x: 10, y: 10, w: 8, h: 8 },
        b: { x: 30, y: 10, w: 8, h: 8 },
      },
    });
    assert.strictEqual(atlas.size, 64);
    assert.deepStrictEqual(calls[0], { style: '#102030', rect: [0, 0, 64, 64] }, 'el fondo sale de la config');
    assert.deepStrictEqual(
      calls.slice(1).map((c) => c.style),
      ['#aa0000', '#aa0000', '#00aa00', '#00aa00'],
      'colores de prueba por orden de clave, sin white',
    );
    assert.deepStrictEqual(calls[1].rect, [7, 7, 14, 14], 'bloque inflado gutterPx = 3');
    assert.deepStrictEqual(calls[2].rect, [10, 10, 8, 8], 'y el sprite encima');
  } finally {
    g.document = saved;
  }
});

test('el esquema del atlas defaultea los valores históricos del generador', () => {
  const schema = JSON.parse(readFileSync(path.join(root, 'data/schema/atlas.schema.json'), 'utf8'));
  const data = JSON.parse(readFileSync(path.join(root, 'data/atlas.json'), 'utf8'));
  const result = validateSchema(data, schema);
  assert.ok(result.ok);
  const partial = { version: 1, source: 'procedural', size: 64, sprites: data.sprites };
  const filled = validateSchema(partial, schema);
  assert.ok(filled.ok);
  assert.strictEqual(filled.value.background, '#ffffff');
  assert.deepStrictEqual(filled.value.probeColors, ['#e0574f', '#4f81e0', '#57b95c']);
  assert.strictEqual(filled.value.gutterPx, 2);
});
