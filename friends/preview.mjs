// The page on this computer, with made-up codes. Nothing leaves the machine: no store, no mail, no database.
//   node preview.mjs [port]           open http://127.0.0.1:4180
//   ?state=many|empty|server          shows that answer without filling anything up
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIMITS } from './lib/handler.mjs';
import { memoryStore } from './lib/memory-store.mjs';
import { respond } from './lib/respond.mjs';

const SITE = fileURLToPath(new URL('./site', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

export async function startPreview(port = 4180, log = console.log) {
  const store = memoryStore();
  const fake = (start, length) => ({ batch: 'preview', expires: null, codes: Array.from({ length: 500 }, (_, i) => start + String(i + 1).padStart(length - start.length, '0')) });
  await store.put('pool/ios', fake('PROBAIPHONE', 18));
  await store.put('pool/android', fake('PROBAANDROID', 23));
  const sendAlert = async ({ subject, text }) => log(`\n--- this letter would go to the owner (nothing is sent) ---\n${subject}\n\n${text}\n---`);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/api/code') {
      const state = new URL(req.headers.referer ?? 'http://x/').searchParams.get('state');
      const forced = { many: 429, empty: 503, server: 500 }[state];
      let answer;
      if (forced) answer = new Response(JSON.stringify({ error: state }), { status: forced });
      else {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const request = new Request(url, { method: req.method, headers: req.headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined });
        answer = await respond(request, { ip: req.socket.remoteAddress ?? '', store, sendAlert, limits: { ...LIMITS, perIpPerDay: LIMITS.perDay } });
      }
      res.writeHead(answer.status, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(await answer.text());
    }
    try {
      const file = join(SITE, normalize(url.pathname === '/' ? '/index.html' : url.pathname));
      if (!file.startsWith(SITE)) throw new Error('outside');
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(data);
    } catch { res.writeHead(404); res.end('404'); }
  });
  await new Promise(done => server.listen(port, '127.0.0.1', done));
  return { server, store, url: `http://127.0.0.1:${server.address().port}/` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await startPreview(Number(process.argv[2] ?? 4180));
  console.log(`Friends page: ${url}   (Ctrl+C stops it)`);
}
