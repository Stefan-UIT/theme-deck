/**
 * Print the product cards the parser finds in a supplier PDF.
 * Usage: npm run inspect -- path/to/reference.pdf [--json out.json]
 * Useful when a new season's PDF looks different and matching stops working.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parsePdf } from '../src/engine/pdf';
import { isSketch } from '../src/engine/match';
import { openPdfNode } from './node-env';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run inspect -- reference.pdf [--json out.json]');
  process.exit(1);
}
const jsonAt = process.argv.indexOf('--json');
const { doc, task, OPS } = await openPdfNode(readFileSync(file));
const cards = await parsePdf(doc, OPS);
for (const c of cards) {
  const photo = c.photo ? `${c.photo.width}x${c.photo.height}${isSketch(c) ? ' drawing' : ''}` : 'NO PHOTO';
  const colours = c.colours.map((k) => `${k.code} ${k.desc ?? '?'}${k.swatch ? '' : ' [no swatch]'}`).join(', ');
  console.log(`p${String(c.page).padStart(2)} ${(c.look ?? '').padEnd(7)} ${c.styleDbg} ${c.styleName.padEnd(12)} ${(c.cls ?? '').padEnd(22)} ${photo.padEnd(18)} ${colours}`);
}
console.log(`${cards.length} cards on ${doc.numPages} pages`);
if (jsonAt > 0) writeFileSync(process.argv[jsonAt + 1], JSON.stringify(cards, null, 1));
await task.destroy();
