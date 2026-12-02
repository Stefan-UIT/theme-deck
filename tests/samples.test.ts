/**
 * End-to-end checks against real files. Real files are never committed (the repository is
 * public), so these tests run only when SAMPLES_DIR points at a folder with them:
 *   SAMPLES_DIR=/path/to/folder SAMPLE_PDF=reference.pdf SAMPLE_XLSX=skus.xlsx npm test
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { ThemeDeckSession } from '../src/engine/session';

const dir = process.env.SAMPLES_DIR ?? '';
const pdf = join(dir, process.env.SAMPLE_PDF ?? 'reference.pdf');
const xlsx = join(dir, process.env.SAMPLE_XLSX ?? 'skus.xlsx');
const haveSamples = !!dir && existsSync(pdf) && existsSync(xlsx);

describe.skipIf(!haveSamples)('sample files', () => {
  let session: ThemeDeckSession;
  beforeAll(async () => {
    // Loaded here so CI (no sample files) never needs the native canvas or pdf.js in Node.
    const { nodeGfx, nodeLibs } = await import('../scripts/node-env');
    session = new ThemeDeckSession(nodeLibs, nodeGfx);
  });

  it('reads the product cards and the SKU table', async () => {
    await session.loadPdf(new Uint8Array(readFileSync(pdf)));
    await session.loadExcel(new Uint8Array(readFileSync(xlsx)));
    expect(session.cards.length).toBeGreaterThan(0);
    expect(session.table!.rows.length).toBeGreaterThan(0);
    expect(session.stores().length).toBeGreaterThan(0);
    for (const c of session.cards) {
      expect(c.styleName).not.toBe('');
      for (const k of c.colours) expect(k.code).toMatch(/^\d{3}$/);
    }
    console.info(`${session.cards.length} cards, ${session.table!.rows.length} SKUs, stores: ${session.stores().join(', ')}`);
  });

  it('matches every found piece on style + colour code', () => {
    const found = session.pieces.filter((p) => p.card);
    expect(found.length).toBeGreaterThan(0);
    for (const p of found) {
      expect(p.colour!.code).toBe(p.sku.colourCode);
      expect(p.card!.styleName === p.sku.styleName || p.card!.styleDbg === p.sku.styleDbg).toBe(true);
    }
    for (const t of session.themes()) console.info(`${t.key}: ${t.found} in the PDF, ${t.missing} not`);
  });

  it('reads every store quantity as a whole number or empty', () => {
    for (const r of session.table!.rows) {
      for (const v of Object.values(r.qty)) expect(v === null || Number.isInteger(v)).toBe(true);
    }
  });

  it('builds a clean deck for the theme with the most pieces in the PDF', async () => {
    const theme = [...session.themes()].sort((a, b) => b.found - a.found)[0];
    const r = await session.buildDeck(theme.key, { store: null, showQty: true });
    const zip = await JSZip.loadAsync(r.bytes);
    const names = Object.keys(zip.files);
    expect(names[0]).toBe('[Content_Types].xml');
    expect(names.some((n) => n.endsWith('/'))).toBe(false);
    const pics = async (n: string) => ((await zip.file(n)!.async('string')).match(/<p:pic>/g) ?? []).length;
    expect(await pics('ppt/slides/slide2.xml')).toBe(theme.found);
    if (theme.missing) expect(await pics('ppt/slides/slide3.xml')).toBe(theme.missing);
    await session.closePdf();
  });
});
