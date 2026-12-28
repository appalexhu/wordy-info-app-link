const $ = id => document.getElementById(id);
const form = $('form');
const opened = performance.now();
const ua = navigator.userAgent;
const isPhone = { ios: /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android: /Android/.test(ua) };
const device = isPhone.ios ? 'ios' : isPhone.android ? 'android' : '';

const asked = new URLSearchParams(location.search).get('lang');
let lang = TEXTS[asked] ? asked : (navigator.languages ?? [navigator.language]).some(l => l.startsWith('hu')) ? 'hu' : 'en';
let result = null;
let shownErrors = {};
let shownNotice = '';
let sending = false;

const ERROR_TEXT = { name: 'errName', email: 'errEmail', how: 'errHow', friend: 'errFriend', platform: 'errPlatform' };

function render() {
  const t = TEXTS[lang];
  document.documentElement.lang = lang;
  document.title = t.pageTitle;
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = t[node.dataset.t];
  $('lang').textContent = t.other;
  $('lang').lang = lang === 'hu' ? 'en' : 'hu';
  document.querySelector('.brand').href = t.home;

  for (const [field, key] of Object.entries(ERROR_TEXT)) {
    const wrong = Boolean(shownErrors[field]);
    $(`${field}-error`).textContent = wrong ? t[key] : '';
    for (const input of form.querySelectorAll(`[name=${field}]`)) input.setAttribute('aria-invalid', wrong);
  }
  $('notice').hidden = !shownNotice;
  $('notice').textContent = shownNotice ? t[shownNotice] : '';
  $('send').disabled = sending;
  $('send').firstElementChild.textContent = sending ? t.sending : t.send;
  $('friend-row').hidden = form.elements.how.value !== 'friend';

  const done = Boolean(result);
  $('panel').dataset.view = done ? 'done' : 'form';
  form.hidden = done;
  $('result').hidden = !done;
  if (!done) return;

  const { platform, code, url, again, wanted } = result;
  document.querySelector('.intro h1').textContent = t.doneTitle;
  document.querySelector('.intro p').textContent = t.doneLead;
  const phone = platform === 'ios' ? 'iPhone' : 'Android';
  $('again').hidden = !again;
  $('again').textContent = wanted === platform ? t.again : t.againOther.replace('{phone}', phone);
  // The code has to be redeemed on the phone: a computer shows a picture to scan instead of the button
  const onComputer = !device;
  $('steps').replaceChildren(...t.steps[platform].map(([head, text], i) => {
    const item = document.createElement('li');
    const strong = document.createElement('strong');
    strong.textContent = head;
    const p = document.createElement('p');
    p.textContent = onComputer && i === 0 ? t.scanStep : text;
    item.append(strong, p);
    return item;
  }));
  $('redeem').textContent = t.redeem[platform];
  $('redeem').href = url;
  $('code').textContent = code;
  $('manual').textContent = t.manual[platform];
  $('contact').href = t.contactUrl;
  $('qr').hidden = !onComputer;
  $('redeem').hidden = onComputer;
  if (onComputer) drawQr(url);
}

async function drawQr(url) {
  if (!window.qrcode) {
    await new Promise((ready, failed) => {
      const script = document.createElement('script');
      script.src = '/assets/qrcode.js';
      script.onload = ready;
      script.onerror = failed;
      document.head.append(script);
    }).catch(() => { $('qr').hidden = true; $('redeem').hidden = false; });
    if (!window.qrcode) return;
  }
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  $('qr-code').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

function localErrors(data) {
  const wrong = {};
  if (data.name.trim().length < 2) wrong.name = true;
  if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]{2,}$/.test(data.email.trim())) wrong.email = true;
  if (!data.how) wrong.how = true;
  if (data.how === 'friend' && data.friend.trim().length < 2) wrong.friend = true;
  if (!data.platform) wrong.platform = true;
  return wrong;
}

function showErrors(wrong) {
  shownErrors = wrong;
  render();
  const first = Object.keys(ERROR_TEXT).find(field => wrong[field]);
  if (first) form.querySelector(`[name=${first}]`).focus();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (sending) return;
  const value = name => form.elements[name].value;
  const data = { name: value('name'), email: value('email'), how: value('how'), friend: value('friend'), platform: value('platform'), nickname: value('nickname') };
  shownNotice = '';
  const wrong = localErrors(data);
  if (Object.keys(wrong).length) return showErrors(wrong);
  shownErrors = {};
  sending = true;
  render();
  try {
    const answer = await fetch('/api/code', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ ...data, ms: Math.round(performance.now() - opened) }),
    });
    const body = await answer.json().catch(() => ({}));
    if (answer.ok) {
      result = { ...body, wanted: data.platform };
      sessionStorage.setItem('friends-result', JSON.stringify(result));
    } else if (body.error === 'fields') {
      shownErrors = Object.fromEntries(body.fields.map(field => [field, true]));
    } else {
      shownNotice = answer.status === 429 ? 'many' : body.error === 'empty' ? 'empty' : 'server';
    }
  } catch {
    shownNotice = navigator.onLine ? 'server' : 'offline';
  }
  sending = false;
  render();
  if (result) {
    scrollTo({ top: 0 });
    $('result').focus({ preventScroll: true });
    $('koala').src = '/assets/koala-gift.webp';
  }
});

form.addEventListener('input', event => {
  const { name } = event.target;
  if (name === 'how') {
    render();
    if (event.target.value === 'friend') $('friend').focus();
  }
  if (shownErrors[name]) { delete shownErrors[name]; render(); }
});

$('lang').addEventListener('click', () => { lang = lang === 'hu' ? 'en' : 'hu'; render(); });

$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(result.code); } catch {
    // Some in-app browsers have no clipboard: the code gets selected instead
    getSelection().selectAllChildren($('code'));
    return;
  }
  $('copy').textContent = TEXTS[lang].copied;
  setTimeout(() => { $('copy').textContent = TEXTS[lang].copy; }, 2000);
});

if (device) form.elements.platform.value = device;
// Back from the store the browser may load the page again: the code must still be there
try { result = JSON.parse(sessionStorage.getItem('friends-result')); } catch { result = null; }
if (result) $('koala').src = '/assets/koala-gift.webp';
render();
