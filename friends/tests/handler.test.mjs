import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, mailboxOf, LIMITS } from '../lib/handler.mjs';
import { memoryStore } from '../lib/memory-store.mjs';
import { respond } from '../lib/respond.mjs';

const NOON = Date.UTC(2027, 0, 11, 11);
const HOUR = 3600_000;

async function setUp({ codes = 50, expires = '2027-06-20' } = {}) {
  const store = memoryStore();
  const letters = [];
  for (const [platform, letter] of [['ios', 'A'], ['android', 'G']]) {
    await store.put(`pool/${platform}`, { batch: 'b1', expires, codes: Array.from({ length: codes }, (_, i) => `${letter}CODE${i}`) });
  }
  const ask = (form = {}, more = {}) => handle({
    body: { name: 'Teszt Elek', email: 'elek@example.com', how: 'friend', friend: 'Minta Mari', platform: 'ios', ms: 9000, ...form },
    ip: '192.0.2.1', store, now: NOON, sendAlert: async letter => { letters.push(letter); }, ...more,
  });
  return { store, letters, ask };
}
const person = i => ({ name: `Vendég ${i}`, email: `vendeg${i}@example.com` });
const ipOf = i => ({ ip: `198.51.100.${i}` });

test('the form gives a code and the right store link at once', async () => {
  const { ask } = await setUp();
  const ios = await ask();
  assert.equal(ios.status, 200);
  assert.equal(ios.body.url, `https://apps.apple.com/redeem?ctx=offercodes&id=6670703228&code=${ios.body.code}`);
  assert.equal(ios.body.again, false);
  const android = await ask({ email: 'mari@example.com', platform: 'android' });
  assert.equal(android.body.url, `https://play.google.com/redeem?code=${android.body.code}`);
});

test('the same address gets the same code, whatever else is written', async () => {
  const { ask, store } = await setUp();
  const first = await ask({ email: 'Kis.Elek@gmail.com' });
  const second = await ask({ email: 'kiselek+masik@GMAIL.com', name: 'Más Valaki', platform: 'android' }, { ip: '203.0.113.9' });
  assert.equal(second.body.code, first.body.code);
  assert.equal(second.body.platform, 'ios');
  assert.equal(second.body.again, true);
  assert.equal((await store.keys('taken/')).length, 1);
  assert.equal(mailboxOf('A.b+c@Example.com'), 'a.b@example.com');
});

test('two taps at the same moment use one code', async () => {
  const { ask, store } = await setUp();
  const [a, b] = await Promise.all([ask(), ask()]);
  assert.equal(a.body.code, b.body.code);
  assert.equal((await store.keys('taken/')).length, 1);
  assert.equal((await store.keys('day/')).length, 1);
});

test('people asking at the same moment never share a code', async () => {
  const { ask } = await setUp();
  const answers = await Promise.all(Array.from({ length: 20 }, (_, i) => ask(person(i), ipOf(i))));
  assert.equal(new Set(answers.map(a => a.body.code)).size, 20);
});

test('one connection gets five new codes a day, but its old codes still show', async () => {
  const { ask } = await setUp();
  for (let i = 0; i < LIMITS.perIpPerDay; i++) assert.equal((await ask(person(i))).status, 200);
  assert.deepEqual(await ask(person(9)), { status: 429, body: { error: 'many' } });
  assert.equal((await ask(person(0))).status, 200);
  assert.equal((await ask(person(9), { now: NOON + 24 * HOUR })).status, 200);
});

test('IPv6 neighbours count as one connection', async () => {
  const { ask } = await setUp();
  for (let i = 0; i < 5; i++) await ask(person(i), { ip: `2001:db8:1:2::${i}` });
  assert.equal((await ask(person(9), { ip: '2001:db8:1:2:ffff::1' })).status, 429);
});

test('a script with many connections stops at the daily total, also when it fires all at once', async () => {
  const { ask, store } = await setUp({ codes: 500 });
  const answers = await Promise.all(Array.from({ length: 120 }, (_, i) => ask(person(i), ipOf(i))));
  assert.equal(answers.filter(a => a.status === 200).length, LIMITS.perDay);
  assert.equal((await store.keys('taken/')).length, LIMITS.perDay);
});

test('bot trap: a filled hidden field or a form sent at once gets nothing', async () => {
  const { ask, store } = await setUp();
  for (const form of [{ nickname: 'x' }, { ms: 200 }, { ms: undefined }]) assert.equal((await ask(form)).body.error, 'retry');
  assert.equal((await store.keys('')).length, 2);
});

test('wrong fields are named', async () => {
  const { ask } = await setUp();
  assert.deepEqual((await ask({ name: ' ', email: 'nem cím', friend: '', platform: 'nokia' })).body.fields, ['name', 'email', 'friend', 'platform']);
  assert.deepEqual((await ask({ how: undefined })).body.fields, ['how']);
  assert.equal((await ask({ how: 'me', friend: '' })).status, 200);
});

test('the owner gets one letter a day, at the sixth code, with names and senders', async () => {
  const { ask, letters } = await setUp();
  for (let i = 0; i < 5; i++) await ask(person(i), ipOf(i));
  assert.equal(letters.length, 0);
  for (let i = 5; i < 12; i++) await ask(person(i), ipOf(i));
  assert.equal(letters.length, 1);
  assert.match(letters[0].subject, /6 új kód/);
  assert.match(letters[0].text, /Vendég 0, iPhone, közös barát: Minta Mari/);
  assert.doesNotMatch(letters[0].text, /ACODE/);
  for (let i = 12; i < 24; i++) await ask(person(i), { ...ipOf(i), now: NOON + 25 * HOUR });
  assert.equal(letters.length, 2);
});

test('a quiet week sends no letter', async () => {
  const { ask, letters } = await setUp();
  for (let i = 0; i < 14; i++) await ask(person(i), { ...ipOf(i), now: NOON + i * 12 * HOUR });
  assert.equal(letters.length, 0);
});

test('a letter that fails neither stops the visitor nor counts as sent', async () => {
  const { ask, letters } = await setUp();
  const broken = { sendAlert: async () => { throw new Error('down'); } };
  for (let i = 0; i < 6; i++) assert.equal((await ask(person(i), { ...ipOf(i), ...broken })).status, 200);
  await ask(person(6), ipOf(6));
  assert.equal(letters.length, 1);
});

test('an empty or expired pool says so, tells the owner once and keeps nobody’s turn', async () => {
  for (const pool of [{ codes: 0 }, { expires: '2027-01-11' }]) {
    const { ask, letters, store } = await setUp(pool);
    assert.equal((await ask()).status, 503);
    await ask(person(1));
    assert.equal(letters.length, 1);
    assert.match(letters[0].text, /Teszt Elek \(elek@example\.com\)/);
    assert.equal((await store.keys('day/')).length + (await store.keys('ip/')).length, 0);
  }
});

test('whose code has expired gets a new one from the next batch', async () => {
  const { ask, store } = await setUp();
  const old = await ask();
  await store.put('pool/ios', { batch: 'b2', expires: '2027-12-20', codes: ['NEXT0'] });
  const next = await ask({}, { now: Date.UTC(2027, 6, 1) });
  assert.notEqual(next.body.code, old.body.code);
  assert.equal(next.body.code, 'NEXT0');
});

test('web requests: only POST, only from the page itself, only small JSON, never cached', async () => {
  const { store } = await setUp();
  const send = (init, headers = {}) => respond(new Request('http://x/api/code', { ...init, headers }), { ip: '192.0.2.1', store, sendAlert() {} });
  assert.equal((await send({ method: 'GET' })).status, 405);
  assert.equal((await send({ method: 'POST', body: '{}' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await send({ method: 'POST', body: 'x' })).status, 400);
  assert.equal((await send({ method: 'POST', body: JSON.stringify({ name: 'x'.repeat(3000) }) })).status, 400);
  const good = await send({ method: 'POST', body: '{}' });
  assert.equal(good.headers.get('cache-control'), 'no-store');
});
