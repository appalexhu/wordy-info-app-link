// Turns a downloaded code list into the file that is put into the store. Prints only how many codes it found.
//   node make-pool.mjs <list.csv|list.json> <batch name> <expiry date set in the store, YYYY-MM-DD> <output.json>
import { readFile, writeFile } from 'node:fs/promises';

const [input, batch, expires, output] = process.argv.slice(2);
if (!output || !/^[\w-]+$/.test(batch) || !/^\d{4}-\d{2}-\d{2}$/.test(expires)) {
  console.error('node make-pool.mjs <list.csv|list.json> <batch name> <YYYY-MM-DD> <output.json>');
  process.exit(1);
}
const text = await readFile(input, 'utf8');
const list = input.endsWith('.json') ? JSON.parse(text).codes : text.split(/\r?\n/).map(row => row.split(/[,;\t]/)[0].replaceAll('"', '').trim());
const codes = [...new Set(list.filter(code => /^[A-Z0-9]{10,40}$/.test(code)))];
if (!codes.length) { console.error('No code found in the list.'); process.exit(1); }
await writeFile(output, JSON.stringify({ batch, expires, codes }), { mode: 0o600 });
console.log(`${codes.length} codes written, handed out until the day before ${expires}.`);
