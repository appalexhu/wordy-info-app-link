// Loads index.html in headless Chrome for every page mode and checks the store links and events.
// All external hosts are unreachable (host-resolver-rules) and the page runs on 127.0.0.1, so nothing reaches
// AppsFlyer, PostHog or Apple. Run: node --test tests/*.test.mjs   (SHOTS=<dir> also saves a full-size screenshot per mode)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';

const ROOT = new URL('../', import.meta.url).pathname;
const CHROME = process.env.CHROME || ['Google Chrome', 'Google Chrome for Testing', 'Chromium', 'Brave Browser']
  .map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`).find((p) => existsSync(p));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };
let server, port, chrome, profile, ws, seq = 0;
const pending = new Map(), listeners = new Set();

function send(method, params = {}, sessionId) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}

before(async () => {
  if (!CHROME || !existsSync(CHROME)) throw new Error('Chrome not found: set CHROME');
  server = createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const f = /^\/(i18n\.js|assets\/[a-z0-9-]+\.(png|svg))$/.test(p) ? join(ROOT, p) : join(ROOT, 'index.html'); // = _redirects
    res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' });
    res.end(readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  profile = mkdtempSync(join(tmpdir(), 'escape-chrome-'));
  chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--mute-audio', '--disable-extensions', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((res, rej) => {
    let buf = '';
    chrome.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\S+)/); if (m) res(m[1]); });
    chrome.on('exit', () => rej(new Error('Chrome exited: ' + buf.slice(-500))));
  });
  ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    else for (const l of listeners) l(m);
  });
});

after(async () => {
  try { ws && ws.close(); } catch {}
  if (chrome) { chrome.kill('SIGKILL'); await new Promise((r) => setTimeout(r, 300)); }
  server && server.close();
  profile && rmSync(profile, { recursive: true, force: true });
});

const IPHONE_TT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.0.0 BytedanceWebview/d8a21c6';

// Opens one page; returns console lines and a snapshot of the links after `wait` ms.
async function open(path, { ua, mobile = true, wait = 1500, shot } = {}) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const logs = [];
  const l = (m) => {
    if (m.sessionId === sessionId && m.method === 'Runtime.consoleAPICalled')
      logs.push(m.params.args.map((a) => a.value ?? (a.preview ? JSON.stringify(Object.fromEntries(a.preview.properties.map((p) => [p.name, p.value]))) : a.description)).join(' '));
  };
  listeners.add(l);
  await send('Runtime.enable', {}, sessionId);
  await send('Page.enable', {}, sessionId);
  if (mobile) await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }, sessionId);
  else await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false }, sessionId);
  if (ua) await send('Emulation.setUserAgentOverride', { userAgent: ua }, sessionId);
  // `wait` counts from the load event, not from navigate: on a busy machine a fixed sleep after navigate made the
  // auto-open / language checks flaky (the page had not run its script yet).
  let loaded;
  const onLoad = new Promise((r) => { loaded = r; });
  const ll = (m) => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') loaded(); };
  listeners.add(ll);
  await send('Page.navigate', { url: `http://127.0.0.1:${port}${path}` }, sessionId);
  await Promise.race([onLoad, new Promise((r) => setTimeout(r, 15000))]);
  listeners.delete(ll);
  await new Promise((r) => setTimeout(r, wait));
  const { result } = await send('Runtime.evaluate', { returnByValue: true, expression: `({
    mod: document.documentElement.dataset.mod, lang: document.documentElement.lang, dir: document.documentElement.dir,
    cta: document.getElementById('cta').href, ctaText: document.getElementById('ctaLbl').textContent,
    ios: document.querySelector('.store[data-store="ios"]').href, android: document.querySelector('.store[data-store="android"]').href,
    t1: document.getElementById('t1').textContent, title: document.title })` }, sessionId);
  if (shot) {
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    writeFileSync(shot, Buffer.from(data, 'base64'));
  }
  listeners.delete(l);
  await send('Target.closeTarget', { targetId });
  return { ...result.value, logs };
}
const shotPath = (name) => (process.env.SHOTS ? join(process.env.SHOTS, name + '.png') : undefined);
const qp = (u) => Object.fromEntries(new URL(u.replace(/^intent:/, 'https:').replace(/^itms-apps:/, 'https:')).searchParams);

test('iOS in TikTok (real UA, no test mode): App Store link with Apple campaign, no navigation', async () => {
  const r = await open('/boroka?p=tt&lang=en', { ua: IPHONE_TT, shot: shotPath('ios-app-en') });
  assert.equal(r.mod, 'ios-app');
  const q = qp(r.cta);
  assert.ok(r.cta.startsWith('https://apps.apple.com/app/id6670703228?'));
  assert.deepEqual([q.pt, q.ct, q.mt], ['127250705', 'boroka_tiktok', '8']);
  assert.ok(r.logs.some((s) => s.startsWith('[event] escape_view')), r.logs.join('\n'));
  assert.ok(!r.logs.some((s) => s.includes('would open')), 'must not try to open anything before a tap');
});

test('iOS in Instagram: auto-open after load, AppsFlyer click with af_sub4=auto_inapp', async () => {
  const r = await open('/?mod=ios-app&app=instagram&lang=hu', { wait: 1200 });
  const click = r.logs.find((s) => s.startsWith('[af click]'));
  assert.ok(click, r.logs.join('\n'));
  const q = qp(click.split(' ')[2]);
  assert.deepEqual([q.pid, q.c, q.af_channel, q.af_sub2, q.af_sub3, q.af_sub4, q.redirect], ['owned_social', 'bio', 'instagram', 'instagram', 'ios-app', 'auto_inapp', 'false']);
  assert.ok(r.logs.some((s) => s.includes('would open: auto (instagram)')));
  assert.equal(r.lang, 'hu');
});

test('Android in TikTok: Play intent with the AppsFlyer referrer', async () => {
  const r = await open('/adri?p=tt&mod=android-app&lang=en', { shot: shotPath('android-app-en') });
  assert.equal(r.mod, 'android-app');
  assert.ok(r.cta.startsWith('intent://details?id=com.appalex.learnlanguages&referrer='));
  assert.ok(r.cta.includes('#Intent;scheme=market;package=com.android.vending;'));
  const ref = new URLSearchParams(decodeURIComponent(r.cta.match(/referrer=([^#&]*)/)[1]));
  assert.deepEqual([ref.get('pid'), ref.get('c'), ref.get('af_sub1'), ref.get('af_sub4'), ref.get('deep_link_value')], ['ugc', 'adri', 'adri', 'intent', 'ref_adri']);
});

test('iOS Safari: redirect through the OneLink (test mode only logs it)', async () => {
  const r = await open('/?c=speakeasymatyastt&mod=ios&lang=de', { wait: 1800, shot: shotPath('ios-safari-de') });
  const q = qp(r.cta);
  assert.ok(r.cta.startsWith('https://app.wordy.info/0206?'));
  assert.deepEqual([q.pid, q.c, q.af_channel, q.af_sub4, q.deep_link_value], ['influencer', 'speakeasymatyas', 'tiktok', 'auto_redirect', 'ref_speakeasymatyas']);
  assert.ok(r.logs.some((s) => s.includes('would open: OneLink')), r.logs.join('\n'));
  assert.equal(r.lang, 'de');
});

test('Android Chrome: OneLink button', async () => {
  const r = await open('/gaby?mod=android&lang=es');
  assert.ok(r.cta.startsWith('https://app.wordy.info/0206?'));
  assert.equal(qp(r.cta).af_sub3, 'android');
});

test('desktop: both store buttons carry the source', async () => {
  const r = await open('/boroka?p=ig&mod=desktop&lang=en', { mobile: false, shot: shotPath('desktop-en') });
  assert.equal(r.mod, 'desktop');
  assert.equal(qp(r.ios).ct, 'boroka_instagram');
  const ref = new URLSearchParams(qp(r.android).referrer);
  assert.deepEqual([ref.get('pid'), ref.get('c'), ref.get('af_channel'), ref.get('af_sub4')], ['influencer', 'boroka', 'instagram', 'play']);
});

test('every language renders its own texts, RTL for ar/he', async () => {
  const vm = await import('node:vm');
  const ctx = { window: {} };
  vm.runInNewContext(readFileSync(join(ROOT, 'i18n.js'), 'utf8'), ctx);
  for (const lang of Object.keys(ctx.window.__T)) {
    const shot = lang === 'ar' ? shotPath('ios-app-ar') : undefined; // the sheet slides in ~1 s after load
    const r = await open(`/?mod=ios-app&lang=${lang}`, { wait: shot ? 1500 : 400, shot });
    assert.equal(r.lang, lang);
    assert.equal(r.t1, ctx.window.__T[lang].tIosApp[0], lang);
    assert.equal(r.ctaText, ctx.window.__T[lang].ctaIosApp, lang);
    assert.equal(r.dir, lang === 'ar' || lang === 'he' ? 'rtl' : '', lang);
  }
});
