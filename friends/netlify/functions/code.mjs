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

/**
 * The letter to the owner goes through a form of this same site: the hosting mails every new entry of that form
 * to the address set there, so no mail key is needed. The form's name is random (see deploy.sh) and is a setting
 * of the site: who does not know it cannot write to the owner.
 */
async function sendAlert({ subject, text }) {
  const { ALERT_FORM, URL: site } = process.env;
  if (!ALERT_FORM || !site) throw new Error('ALERT_FORM is not set');
  const answer = await fetch(`${site}/`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ 'form-name': ALERT_FORM, subject, message: text }).toString(),
  });
  if (!answer.ok) throw new Error(`the alert form answered ${answer.status}`);
}

export default (request, context) => respond(request, {
  ip: context.ip, store: liveStore(), sendAlert, later: promise => { context.waitUntil(promise); },
});

export const config = {
  path: '/api/code',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
