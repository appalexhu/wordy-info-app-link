import { handle } from './handler.mjs';

/** Turns a web request into a call of `handle` and back. Shared by the live function and the preview. */
export async function respond(request, deps) {
  const reply = (status, body) => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  if (request.method !== 'POST') return reply(405, { error: 'retry' });
  const from = request.headers.get('sec-fetch-site');
  if (from && from !== 'same-origin') return reply(403, { error: 'retry' });
  try {
    const text = await request.text();
    const body = text.length <= 2000 ? JSON.parse(text) : null;
    if (!body || typeof body !== 'object') return reply(400, { error: 'retry' });
    const { status, body: answer } = await handle({ ...deps, body });
    return reply(status, answer);
  } catch (error) {
    // A JSON error quotes the body, which holds a name and an address: it is not logged
    if (error instanceof SyntaxError) return reply(400, { error: 'retry' });
    console.error('friends page:', error.message);
    return reply(500, { error: 'server' });
  }
}
