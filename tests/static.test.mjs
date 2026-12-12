// Offline checks of i18n.js and the head-script link parser in index.html. Run: node --test tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const ctx = { window: {} };
vm.runInNewContext(readFileSync(new URL('i18n.js', root), 'utf8'), ctx);
const T = ctx.window.__T;
const EN = T.en;
// Keys a language may leave out: `apps` falls back to English app names; Hungarian uses `appsHu` instead of `inApp`.
const OPTIONAL = { apps: true, inApp: true, appsHu: true };

test('31 languages, every one has the English keys with the same types', () => {
  assert.equal(Object.keys(T).length, 31);
  for (const [lang, L] of Object.entries(T)) {
    for (const k of Object.keys(EN)) {
      if (lang !== 'en' && OPTIONAL[k] && !(k in L)) continue;
      assert.ok(k in L, `${lang} lacks ${k}`);
      assert.equal(Array.isArray(L[k]), Array.isArray(EN[k]), `${lang}.${k} type`);
      assert.equal(typeof L[k], typeof EN[k], `${lang}.${k} type`);
    }
    for (const k of Object.keys(L)) assert.ok(k in EN || k === 'appsHu', `${lang} has unknown key ${k}`);
    if (lang === 'hu') assert.ok(L.appsHu && L.inAppX, 'hu needs appsHu + inAppX');
    else if (lang !== 'en') assert.ok(L.inApp, `${lang} lacks inApp`);
  }
});

test('placeholders survive translation', () => {
  for (const [lang, L] of Object.entries(T)) {
    for (const [k, v] of Object.entries(EN)) {
      if (typeof v !== 'string' || typeof L[k] !== 'string') continue;
      for (const ph of v.match(/\{[a-zA-Z]+\}/g) || []) assert.ok(L[k].includes(ph), `${lang}.${k} lacks ${ph}`);
    }
    for (const [k, v] of Object.entries(L)) if (typeof v === 'string') assert.ok(v.trim(), `${lang}.${k} is empty`);
  }
});

test('every data-i / data-i-label key in index.html exists in English', () => {
  const keys = new Set([...html.matchAll(/data-i(?:-label)?="([a-zA-Z0-9]+)"/g)].map((m) => m[1]));
  assert.ok(keys.size > 20);
  for (const k of keys) assert.equal(typeof EN[k], 'string', `en.${k}`);
});

// ---- head script: in-app browser + source parsing ----
const head = html.match(/<script>\n(\/\* In-app browser[\s\S]*?)<\/script>/)[1];
function parse(path, ua = 'Mozilla/5.0') {
  const u = new URL(path, 'https://get.wordy.info');
  const w = {};
  vm.runInNewContext(head, { window: w, location: { pathname: u.pathname, search: u.search }, navigator: { userAgent: ua } });
  return { ...w.__w };
}

test('handle from the path, platform from ?p=', () => {
  assert.deepEqual(parse('/'), { app: '', handle: '', plat: '' });
  assert.deepEqual(parse('/Boroka'), { app: '', handle: 'boroka', plat: '' });
  assert.deepEqual(parse('/boroka?p=ig'), { app: '', handle: 'boroka', plat: 'instagram' });
  assert.deepEqual(parse('/wordy.app/'), { app: '', handle: 'wordy.app', plat: '' });
  assert.deepEqual(parse('/tt/napi.angol..'), { app: '', handle: 'napi.angol', plat: '' });
  assert.equal(parse('/index.html').handle, '');
  assert.equal(parse('/assets').handle, '');
  assert.equal(parse('/a/b').handle, '');
});

test('old link parameters keep working', () => {
  assert.equal(parse('/?c=SpeakEasyMatyasTT').handle, 'speakeasymatyastt');
  assert.equal(parse('/?campaign=gaby').handle, 'gaby');
  assert.deepEqual(parse('/?p=ig&i=boroka'), { app: '', handle: 'boroka', plat: 'instagram' });
  assert.deepEqual(parse('/?platform=yt&influencer=x%20y'), { app: '', handle: 'xy', plat: 'youtube' });
  assert.equal(parse('/?pid=Social_tiktok').plat, 'tiktok');
  assert.equal(parse('/?af_channel=facebook').plat, 'facebook');
  assert.equal(parse('/?c=%E0%A4%A').handle, 'e0a4a');
  assert.equal(parse('/?c=' + 'a'.repeat(60)).handle.length, 40);
});

test('in-app browser detection', () => {
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
  assert.equal(parse('/', ios + ' musical_ly_37.0.0 BytedanceWebview/d8a21c6').app, 'tiktok');
  assert.equal(parse('/', ios + ' Instagram 350.0.0').app, 'instagram');
  assert.equal(parse('/', ios + ' Barcelona 350.0.0 Instagram').app, 'threads');
  assert.equal(parse('/', ios + ' [FBAN/MessengerForiOS;FBAV/480.0]').app, 'messenger');
  assert.equal(parse('/', ios + ' [FBAN/FBIOS;FBAV/480.0]').app, 'facebook');
  assert.equal(parse('/', 'Mozilla/5.0 (Linux; Android 14; wv) Chrome/131.0 trill_370103').app, 'tiktok');
  assert.equal(parse('/', ios + ' Version/18.0 Mobile/15E148 Safari/604.1').app, '');
});
