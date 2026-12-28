import { getStore } from '@netlify/blobs';
import { respond } from '../../lib/respond.mjs';

function liveStore() {
  const blobs = getStore({ name: 'friends-access', consistency: 'strong' });
  return {
    async get(key) {
      const hit = await blobs.getWithMetadata(key, { type: 'json' });
      return hit ? { value: hit.data, etag: hit.etag } : null;
    },
    async put(key, value, { ifNew, ifMatch } = {}) {
      const { modified } = await blobs.setJSON(key, value, ifNew ? { onlyIfNew: true } : ifMatch ? { onlyIfMatch: ifMatch } : {});
      return modified;
    },
    del: key => blobs.delete(key),
    async keys(prefix) { return (await blobs.list({ prefix })).blobs.map(blob => blob.key); },
  };
}

/** The letter to the owner. Address, sender and key are settings of the site, never in the code. */
async function sendAlert({ subject, text }) {
  const { ALERT_TO, ALERT_FROM, RESEND_API_KEY } = process.env;
  if (!ALERT_TO || !ALERT_FROM || !RESEND_API_KEY) throw new Error('ALERT_TO, ALERT_FROM or RESEND_API_KEY is not set');
  const answer = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: ALERT_FROM, to: [ALERT_TO], subject, text }),
  });
  if (!answer.ok) throw new Error(`the mail service answered ${answer.status}`);
}

export default (request, context) => respond(request, {
  ip: context.ip, store: liveStore(), sendAlert, later: promise => { context.waitUntil(promise); },
});

export const config = {
  path: '/api/code',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
