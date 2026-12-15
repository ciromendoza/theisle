// @ts-check
/**
 * Carga de configuración sin navegador (config-load): con una función de
 * lectura inyectada carga data/, aplica esquema (con defaults) y reglas
 * semánticas, y desempaqueta para los sistemas. Rechaza con archivo y ruta
 * CADA caso que rechaza config-runtime (mismos fixtures) y lanza
 * ConfigError; además el parseo y el desempaquetado por separado.
 */
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  loadGameConfigs,
  gameConfigsFrom,
  parseConfigText,
  CONFIG_FILES,
  GAME_CONFIG_FILES,
} from '../src/index.js';
import { validBodies } from './config-fixtures.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/**
 * Lectura doble a partir de bodies por nombre de archivo: un string se
 * devuelve tal cual; un objeto se serializa. Esquemas mínimos salvo que el
 * caso traiga `${name}.schema`.
 * @param {Record<string, any>} bodies
 */
function readFrom(bodies) {
  return (/** @type {string} */ relPath) => {
    const base = relPath.replace(/^.*\//, '');
    const name = base.replace(/\.schema\.json$/, '').replace(/\.json$/, '');
    if (relPath.includes('/schema/')) return bodies[`${name}.schema`] ?? '{"type":"object"}';
    const body = bodies[name];
    return typeof body === 'string' ? body : JSON.stringify(body ?? { version: 1 });
  };
}

/**
 * Espera que la carga falle con un mensaje de archivo y ruta.
 * @param {Record<string, any>} bodies
 * @param {RegExp} pattern
 */
function assertRejects(bodies, pattern) {
  assert.throws(
    () => loadGameConfigs({ readFile: readFrom(bodies) }),
    (error) => {
      assert.match(error.message, pattern);
      assert.strictEqual(error.name, 'ConfigError');
      return true;
    },
  );
}

test('la carga válida desempaqueta las configs para los sistemas', () => {
  const { configs, raws } = loadGameConfigs({ readFile: readFrom(validBodies()) });
  assert.strictEqual(configs.entity.species, 'carnivoro_a');
  assert.strictEqual(configs.species.carnivoro_a.growth.timeToAdultSec, 60);
  assert.strictEqual(configs.curves.curves.linear.length, 2);
  assert.strictEqual(configs.metabolism.stamina.runResumeRatio, 0.25);
  assert.strictEqual(configs.foods.fern.amount, 6);
  assert.strictEqual(configs.world.waterPoints[0].id, 'water_a');
  assert.strictEqual(raws.atlas.version, 1);
  assert.ok(CONFIG_FILES.includes('render') && GAME_CONFIG_FILES.includes('render'));
});

test('JSON con sintaxis inválida se rechaza con archivo y ruta', () => {
  const bodies = validBodies();
  bodies.species = '{"version": 1,';
  assertRejects(bodies, /species\.json: JSON con sintaxis invalida/);
});

test('un error de esquema se rechaza con archivo y ruta', () => {
  const bodies = validBodies();
  bodies['entity.schema'] = '{"type":"object","required":["version"],"additionalProperties":false}';
  bodies.entity = {};
  assertRejects(bodies, /entity\.json -> version: falta la propiedad requerida/);
});

test('species.json con min > max se rechaza con archivo y ruta', () => {
  const bodies = validBodies();
  bodies.species.species.carnivoro_a.stats.health = { min: 5, max: 3 };
  assertRejects(bodies, /species\.json -> carnivoro_a\.stats\.health/);
});

test('curves.json con x fuera de orden se rechaza con archivo y ruta', () => {
  const bodies = validBodies();
  bodies.curves = { version: 1, curves: { linear: [[0.5, 0], [1, 1]] } };
  assertRejects(bodies, /curves\.json -> curves\.linear\[0\]\[0\]/);
});

test('la dieta del jugador fuera del enum se rechaza con archivo y ruta', () => {
  const bodies = validBodies();
  bodies.species.species.carnivoro_a.diet = 'omnivoro';
  assertRejects(bodies, /species\.json -> carnivoro_a\.diet/);
});

test('una foodNode con comida inexistente se rechaza con archivo y ruta', () => {
  const bodies = validBodies();
  bodies.world.foodNodes[0].food = 'no_existe';
  assertRejects(bodies, /world\.json -> foodNodes\[0\]\.food/);
});

test('un id repetido en waterPoints se rechaza con archivo y ruta', () => {
  const bodies = validBodies();
  bodies.world.waterPoints.push({ id: 'water_a', posM: [0, 0], interactRadiusM: 2, color: '#38bdf8' });
  assertRejects(bodies, /world\.json -> waterPoints\[1\]\.id/);
});

test('una dieta inválida en foods se rechaza con archivo y ruta', () => {
  const bodies = validBodies();
  bodies.foods.foods.fern.diets = ['omnivoro'];
  assertRejects(bodies, /foods\.json -> foods\.fern\.diets\[0\]/);
});

test('un spawn.posM con longitud distinta de 2 se rechaza con archivo y ruta', () => {
  const bodies = validBodies();
  bodies.world.spawn = { posM: [1, 2, 3] };
  bodies['world.schema'] = readFileSync(path.join(ROOT, 'data/schema/world.schema.json'), 'utf8');
  assertRejects(bodies, /world\.json -> spawn\.posM/);
});

test('una comida encerrada por roca se rechaza con archivo y ruta', () => {
  const bodies = validBodies();
  bodies.map.rows = [
    '########',
    '#....#.#',
    '#...#.##',
    '#....#.#',
    '#......#',
    '#......#',
    '#......#',
    '########',
  ];
  assertRejects(bodies, /world\.json -> foodNodes\[0\]\.posM/);
});

test('parseConfigText separa el valor de los errores de sintaxis', () => {
  assert.deepStrictEqual(parseConfigText('{"a": 1}'), { ok: true, value: { a: 1 } });
  const bad = parseConfigText('{');
  assert.strictEqual(bad.ok, false);
  assert.match(bad.errors[0].message, /JSON con sintaxis invalida/);
});

test('gameConfigsFrom tolera archivos ausentes y desempaqueta los mapas', () => {
  const cfgs = gameConfigsFrom((name) => (name === 'species' ? { species: { a: 1 } } : undefined));
  assert.deepStrictEqual(cfgs.species, { a: 1 });
  assert.strictEqual(cfgs.entity, undefined);
  assert.strictEqual(cfgs.foods, undefined);
});
