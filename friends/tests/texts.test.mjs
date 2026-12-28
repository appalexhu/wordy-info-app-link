import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const read = name => readFile(new URL(`../site/${name}`, import.meta.url), 'utf8');
const TEXTS = vm.runInNewContext(`${await read('texts.js')};TEXTS`);
const paths = (value, at = '') => typeof value === 'string' ? [at] : Object.entries(value).flatMap(([key, v]) => paths(v, `${at}.${key}`));

test('both languages have the same texts, and every text the page asks for exists', async () => {
  assert.deepEqual(paths(TEXTS.hu), paths(TEXTS.en));
  for (const [, key] of (await read('index.html')).matchAll(/data-t="(\w+)"/g)) assert.equal(typeof TEXTS.hu[key], 'string', key);
});
