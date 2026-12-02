/**
 * Build decks from the command line with the same engine as the web page.
 *   npm run deck -- --pdf ref.pdf --xlsx skus.xlsx --list
 *   npm run deck -- --pdf ref.pdf --xlsx skus.xlsx --theme "MY THEME" [--store 1001] [--no-qty] [--out deck.pptx]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { ThemeDeckSession } from '../src/engine/session';
import { themeKey } from '../src/engine/match';
import { nodeGfx, nodeLibs } from './node-env';

const { values: a } = parseArgs({
  options: {
    pdf: { type: 'string' },
    xlsx: { type: 'string' },
    theme: { type: 'string' },
    store: { type: 'string' },
    out: { type: 'string' },
    list: { type: 'boolean' },
    'no-qty': { type: 'boolean' },
  },
});
if (!a.pdf || !a.xlsx) {
  console.error('Usage: npm run deck -- --pdf ref.pdf --xlsx skus.xlsx (--list | --theme NAME [--store CODE] [--no-qty] [--out file.pptx])');
  process.exit(1);
}

const s = new ThemeDeckSession(nodeLibs, nodeGfx);
await s.loadPdf(new Uint8Array(readFileSync(a.pdf)));
await s.loadExcel(new Uint8Array(readFileSync(a.xlsx)));
console.log(`PDF: ${s.cards.length} cards on ${s.pages} pages · Excel: ${s.table!.rows.length} rows · stores: ${s.stores().join(', ')}`);

if (a.list || !a.theme) {
  for (const t of s.themes()) console.log(`  ${t.key.padEnd(28)} ${String(t.found).padStart(3)} in PDF  ${String(t.missing).padStart(3)} not in PDF`);
} else {
  const theme = themeKey(a.theme);
  const t0 = performance.now();
  const r = await s.buildDeck(theme, { store: a.store ?? null, showQty: !a['no-qty'] });
  const out = a.out ?? r.fileName;
  writeFileSync(out, r.bytes);
  console.log(`${out}: ${s.summary(r.prepared)} (${((performance.now() - t0) / 1000).toFixed(1)} s, ${(r.bytes.length / 1e6).toFixed(1)} MB)`);
}
await s.closePdf();
