/* eslint-disable @typescript-eslint/no-explicit-any */
/** Node versions of the browser pieces, for tests and command-line scripts. */
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import ExcelJS from 'exceljs';
import PptxGenJS from 'pptxgenjs';
import type { Gfx } from '../src/engine/gfx';

const require = createRequire(import.meta.url);

// @napi-rs/canvas picks Arial Bold for plain "Arial", so register each weight under its own
// family name and use those names (browsers handle normal/bold Arial correctly by themselves).
const FONT_FILES: Record<'regular' | 'bold', string[]> = {
  regular: ['/System/Library/Fonts/Supplemental/Arial.ttf', 'C:/Windows/Fonts/arial.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'],
  bold: ['/System/Library/Fonts/Supplemental/Arial Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'],
};
const family: Record<'regular' | 'bold', string> = { regular: 'sans-serif', bold: 'sans-serif' };
for (const w of ['regular', 'bold'] as const) {
  const file = FONT_FILES[w].find((f) => existsSync(f));
  if (file && GlobalFonts.registerFromPath(file, `Tile ${w}`)) family[w] = `Tile ${w}`;
}

export const nodeGfx: Gfx = {
  font: (w, px) => `${px}px "${family[w]}"`,
  createCanvas: (w, h) => createCanvas(w, h),
  decode: async (bytes) => loadImage(Buffer.from(bytes)),
  encode: async (canvas: any, mime, quality = 0.88) =>
    new Uint8Array(mime === 'image/png' ? await canvas.encode('png') : await canvas.encode('jpeg', Math.round(quality * 100))),
};

export async function openPdfNode(bytes: Uint8Array) {
  const standardFontDataUrl = require.resolve('pdfjs-dist/package.json').replace(/package\.json$/, 'standard_fonts/');
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), standardFontDataUrl, verbosity: 0 });
  const doc = await task.promise;
  return { doc, task, OPS: pdfjs.OPS as unknown as Record<string, number> };
}

export const nodeLibs = { pdfjs: pdfjs as any, ExcelJS: ExcelJS as any, PptxGenJS: PptxGenJS as any };
