// The whole server part of the friends page: one POST, one answer with the code.
// It knows nothing about the hosting: the store, the mail and the clock come from outside (see
// netlify/functions/code.mjs for the live ones, preview.mjs for the made-up ones).
import { createHash, randomBytes } from 'node:crypto';

export const LIMITS = {
  perIpPerDay: 5,        // new codes for one internet connection (a family fits in)
  perDay: 30,            // new codes for everybody together: a script cannot empty the pool
  alertAbove: 5,         // more new codes than this in 24 hours: one letter to the owner
  minFillMs: 1500,       // nobody fills in the form faster
};
const DAY = 24 * 60 * 60 * 1000;
const APP_ID = '6670703228';

export const redeemUrl = (platform, code) => platform === 'ios'
  ? `https://apps.apple.com/redeem?ctx=offercodes&id=${APP_ID}&code=${encodeURIComponent(code)}`
  : `https://play.google.com/redeem?code=${encodeURIComponent(code)}`;

const sha = text => createHash('sha256').update(text).digest('hex').slice(0, 32);
const clean = value => (typeof value === 'string' ? value : '').normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim();
const dayOf = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Budapest' }).format(ms);

/** The same mailbox counts once: capitals and the "+anything" part make no new address. */
export function mailboxOf(email) {
  const [user, host] = email.toLowerCase().split('@');
  const plain = user.replace(/\+.*$/, '');
  return host === 'gmail.com' || host === 'googlemail.com' ? `${plain.replaceAll('.', '')}@gmail.com` : `${plain}@${host}`;
}

/** An IPv6 connection owns a whole /64, so that part is the address. */
const networkOf = ip => (ip.includes(':') && !ip.includes('.') ? ip.split(':').slice(0, 4).join(':') : ip);

export function check(body) {
  const form = {
    name: clean(body.name), email: clean(body.email), how: body.how === 'friend' ? 'friend' : body.how === 'me' ? 'me' : '',
    friend: clean(body.friend), platform: ['ios', 'android'].includes(body.platform) ? body.platform : '',
  };
  const wrong = [];
  if (form.name.length < 2 || form.name.length > 60) wrong.push('name');
  if (form.email.length > 120 || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]{2,}$/.test(form.email)) wrong.push('email');
  if (!form.how) wrong.push('how');
  if (form.how === 'friend' && (form.friend.length < 2 || form.friend.length > 60)) wrong.push('friend');
  if (form.how !== 'friend') form.friend = '';
  if (!form.platform) wrong.push('platform');
  return { form, wrong };
}

/** Takes the first free number below `limit`. Two requests at the same moment never get the same one. */
async function takeSlot(store, prefix, limit) {
  const used = new Set(await store.keys(prefix));
  for (let i = 0; i < limit; i++) {
    const key = `${prefix}${String(i).padStart(5, '0')}`;
    if (!used.has(key) && await store.put(key, 1, { ifNew: true })) return { key, i };
  }
  return null;
}

async function saltOf(store) {
  await store.put('salt', randomBytes(16).toString('hex'), { ifNew: true });
  return (await store.get('salt')).value;
}

/** At most one letter in 24 hours. A letter that could not be sent does not count. */
async function alertOwner({ store, sendAlert, now }, reason, extra) {
  const last = await store.get('alert/last');
  if (last && now - last.value.at < DAY) return;
  if (!await store.put('alert/last', { at: now }, last ? { ifMatch: last.etag } : { ifNew: true })) return;
  try {
    const keys = (await store.keys('grant/')).filter(key => now - Number(key.split('/')[1].split('-')[0]) < DAY).sort();
    const people = [];
    for (const key of keys) people.push((await store.get(key)).value);
    await sendAlert(alertText(reason, people, extra));
  } catch (error) {
    await store.del('alert/last');
    console.error('alert not sent:', error.message);
  }
}

const PHONE = { ios: 'iPhone', android: 'Android' };
const line = p => `- ${p.name}, ${PHONE[p.platform]}, ${p.how === 'friend' ? `közös barát: ${p.friend}` : 'azt írta, ismer téged'}, ` +
  new Intl.DateTimeFormat('hu-HU', { timeZone: 'Europe/Budapest', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(p.at);

export function alertText(reason, people, extra) {
  if (reason === 'empty') {
    return {
      subject: `Wordy barátoknak: elfogyott vagy lejárt a kód (${PHONE[extra.platform]})`,
      text: `${extra.name} (${extra.email}) most kért volna kódot, de nem kapott, mert nincs több érvényes.\n\nÚj adag kód kell.`,
    };
  }
  return {
    subject: `Wordy barátoknak: ${people.length} új kód 24 óra alatt`,
    text: `Az utolsó 24 órában ${people.length} ember kért örökös hozzáférést:\n\n${people.map(line).join('\n')}\n\nHa ez sok, szólj, és leállítjuk az oldalt. A következő 24 órában nem jön újabb levél.`,
  };
}

/** @returns {{status: number, body: object}} */
export async function handle({ body, ip, store, sendAlert, now = Date.now(), limits = LIMITS, later = promise => promise }) {
  // A person never sees the hidden field and needs longer than this.
  if (clean(body.nickname) || !(Number(body.ms) >= limits.minFillMs)) return { status: 400, body: { error: 'retry' } };

  const { form, wrong } = check(body);
  if (wrong.length) return { status: 400, body: { error: 'fields', fields: wrong } };

  const today = dayOf(now);
  const valid = entry => !entry.expires || today < entry.expires;
  const answer = (entry, again) => ({
    status: 200, body: { platform: entry.platform, code: entry.code, url: redeemUrl(entry.platform, entry.code), again },
  });

  const mailKey = `mail/${sha(mailboxOf(form.email))}`;
  const known = await store.get(mailKey);
  if (known && valid(known.value)) return answer(known.value, true);

  const taken = [];
  const giveBack = () => Promise.all(taken.map(key => store.del(key)));

  const ipSlot = await takeSlot(store, `ip/${today}/${sha(await saltOf(store) + networkOf(ip))}/`, limits.perIpPerDay);
  if (!ipSlot) return { status: 429, body: { error: 'many' } };
  taken.push(ipSlot.key);

  const daySlot = await takeSlot(store, `day/${today}/`, limits.perDay);
  if (!daySlot) { await giveBack(); return { status: 429, body: { error: 'many' } }; }
  taken.push(daySlot.key);

  const pool = (await store.get(`pool/${form.platform}`))?.value;
  const codeSlot = pool && valid(pool) ? await takeSlot(store, `taken/${form.platform}/${pool.batch}/`, pool.codes.length) : null;
  if (!codeSlot) {
    await giveBack();
    await later(alertOwner({ store, sendAlert, now }, 'empty', form));
    return { status: 503, body: { error: 'empty' } };
  }
  taken.push(codeSlot.key);

  const entry = { ...form, code: pool.codes[codeSlot.i], expires: pool.expires, at: now };
  if (!await store.put(mailKey, entry, known ? { ifMatch: known.etag } : { ifNew: true })) {
    // The button was tapped twice: the other request was first, its code counts.
    await giveBack();
    return answer((await store.get(mailKey)).value, true);
  }
  const { name, how, friend, platform } = form;
  await store.put(`grant/${now}-${randomBytes(4).toString('hex')}`, { name, how, friend, platform, at: now });

  const recent = (await store.keys('grant/')).filter(key => now - Number(key.split('/')[1].split('-')[0]) < DAY).length;
  if (recent > limits.alertAbove) await later(alertOwner({ store, sendAlert, now }, 'busy'));
  return answer(entry, false);
}
