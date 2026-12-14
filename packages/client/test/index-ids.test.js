// @ts-check
/**
 * Los ids que el código del cliente busca en el DOM deben existir en
 * index.html. Lee el HTML como texto y contrasta cada getElementById y cada
 * querySelector/querySelectorAll con # contra los id= declarados: este error
 * de boot ("faltan #game o #overlay") se detecta con npm test.
 */
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

test('cada id referenciado por el cliente existe en index.html', () => {
  const html = readFileSync(path.join(here, '..', '..', '..', 'index.html'), 'utf8');
  /** @type {Set<string>} */
  const declared = new Set();
  for (const m of html.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) declared.add(m[1]);

  const srcDir = path.join(here, '..', 'src');
  /** @type {Array<{ file: string, id: string, via: string }>} */
  const refs = [];
  /** @type {string[]} */
  const missing = [];
  for (const file of readdirSync(srcDir).filter((f) => f.endsWith('.js'))) {
    const code = readFileSync(path.join(srcDir, file), 'utf8');
    for (const m of code.matchAll(/getElementById\(\s*["']([^"']+)["']\s*\)/g)) {
      refs.push({ file, id: m[1], via: 'getElementById' });
    }
    for (const m of code.matchAll(/querySelector(?:All)?\(\s*["']([^"']+)["']\s*\)/g)) {
      for (const id of m[1].matchAll(/#([A-Za-z0-9_-]+)/g)) {
        refs.push({ file, id: id[1], via: 'querySelector' });
      }
    }
  }
  for (const ref of refs) {
    if (!declared.has(ref.id)) missing.push(`${ref.file}: #${ref.id} (${ref.via})`);
  }
  assert.ok(refs.length > 0, 'el escaneo no encontró referencias a ids en el cliente');
  assert.deepStrictEqual(
    missing,
    [],
    `ids referenciados sin declarar en index.html:\n${missing.join('\n')}`,
  );
});
