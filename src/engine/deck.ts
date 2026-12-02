/* eslint-disable @typescript-eslint/no-explicit-any */
import JSZip from 'jszip';
import { TILE_ASPECT } from './tile';

export interface DeckTile {
  jpeg: Uint8Array;
  /** Shape name shown in PowerPoint's Selection Pane, e.g. "STYLENAME 002 BLACK TWEED". */
  name: string;
  altText: string;
}

export interface DeckInput {
  themeName: string;
  /** e.g. "COLLECTION 1 · 2030-1" */
  meta: string;
  totalPieces: number;
  store: string | null;
  found: DeckTile[];
  missing: DeckTile[];
  /** Model photos (JPEG) for the cover. */
  cover: Uint8Array[];
}

const W = 13.333;
const H = 7.5;
const MARGIN = 0.35;
const GAP = 0.16;
const HEADER = 0.8;
const INK = '191919';
const GREY = '6E6E6E';
const WARN = 'BE3C28';

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

/** Columns/rows that give the largest tiles for n tiles in the area. */
export function bestGrid(n: number, areaW: number, areaH: number, aspect = TILE_ASPECT) {
  let best = { cols: 1, rows: n, w: 0, h: 0 };
  for (let cols = 1; cols <= Math.max(1, n); cols++) {
    const rows = Math.ceil(n / cols);
    const h = Math.min((areaH - (rows - 1) * GAP) / rows, (areaW - (cols - 1) * GAP) / cols / aspect);
    if (h > best.h) best = { cols, rows, w: h * aspect, h };
  }
  return best;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function addText(slide: any, text: string, opts: Record<string, unknown>) {
  slide.addText(text, {
    fontFace: 'Arial',
    color: INK,
    margin: 0,
    valign: 'top',
    isTextBox: true,
    ...opts,
  });
}

function placeTiles(slide: any, tiles: DeckTile[], top: number) {
  const areaW = W - 2 * MARGIN;
  const areaH = H - top - MARGIN;
  const g = bestGrid(tiles.length, areaW, areaH);
  const x0 = MARGIN + (areaW - (g.cols * g.w + (g.cols - 1) * GAP)) / 2;
  tiles.forEach((t, i) => {
    const r = Math.floor(i / g.cols);
    const c = i % g.cols;
    slide.addImage({
      data: `image/jpeg;base64,${toBase64(t.jpeg)}`,
      x: x0 + c * (g.w + GAP),
      y: top + r * (g.h + GAP),
      w: g.w,
      h: g.h,
      altText: t.altText,
      objectName: t.name,
    });
  });
}

/** Build the .pptx: theme cover, every piece found in the PDF, then the pieces that are not in the PDF. */
export async function buildPptx(PptxGenJS: any, d: DeckInput): Promise<Uint8Array> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = d.themeName;
  pptx.theme = { headFontFace: 'Cambria', bodyFontFace: 'Arial' };

  // 1. Cover: theme name + a row of model photos.
  const s1 = pptx.addSlide();
  s1.background = { color: 'FFFFFF' };
  if (d.meta) addText(s1, d.meta.toUpperCase(), { x: 0.6, y: 0.6, w: 9, h: 0.3, fontSize: 12, color: GREY, charSpacing: 2 });
  const titleSize = Math.max(28, Math.min(48, Math.floor((48 * 30) / Math.max(30, d.themeName.length))));
  addText(s1, d.themeName, { x: 0.6, y: 0.95, w: W - 1.2, h: 1.0, fontSize: titleSize, fontFace: 'Cambria' });
  addText(s1, plural(d.totalPieces, 'piece') + (d.store ? ` · store ${d.store}` : ''), {
    x: 0.6, y: 1.95, w: 9, h: 0.35, fontSize: 14, color: GREY,
  });
  const cover = d.cover.slice(0, 5);
  if (cover.length) {
    const gap = 0.18;
    let cw = (W - 1.2 - (cover.length - 1) * gap) / cover.length;
    let ch = (cw * 4) / 3;
    if (ch > 4.2) {
      ch = 4.2;
      cw = (ch * 3) / 4;
    }
    let x = (W - (cover.length * cw + (cover.length - 1) * gap)) / 2;
    const y = H - 0.6 - ch;
    cover.forEach((jpeg, i) => {
      s1.addImage({ data: `image/jpeg;base64,${toBase64(jpeg)}`, x, y, w: cw, h: ch, altText: 'Model photo', objectName: `Cover photo ${i + 1}` });
      x += cw + gap;
    });
  }

  // 2. Every piece found in the PDF, one draggable picture each.
  if (d.found.length) {
    const s2 = pptx.addSlide();
    s2.background = { color: 'FFFFFF' };
    addText(s2, d.themeName, { x: MARGIN, y: 0.28, w: 7.5, h: 0.42, fontSize: 20, fontFace: 'Cambria' });
    addText(s2, `${plural(d.found.length, 'piece')} · drag to mix · duplicate this slide to try another mix`, {
      x: W - MARGIN - 5.6, y: 0.36, w: 5.6, h: 0.3, fontSize: 10, color: GREY, align: 'right',
    });
    placeTiles(s2, d.found, HEADER);
  }

  // 3. Pieces of the theme the PDF does not contain (picture from the Excel, flagged).
  if (d.missing.length) {
    const s3 = pptx.addSlide();
    s3.background = { color: 'FFFFFF' };
    addText(s3, `${d.themeName} · not in the PDF`, { x: MARGIN, y: 0.28, w: 7.5, h: 0.42, fontSize: 20, fontFace: 'Cambria' });
    addText(s3, `${plural(d.missing.length, 'piece')} · picture taken from the Excel, please check`, {
      x: W - MARGIN - 5.2, y: 0.36, w: 5.2, h: 0.3, fontSize: 10, color: WARN, align: 'right',
    });
    placeTiles(s3, d.missing, HEADER);
  }

  const out = await pptx.write({ outputType: 'uint8array' });
  return withoutFolderEntries(out instanceof Uint8Array ? out : new Uint8Array(out as ArrayBuffer));
}

/**
 * PptxGenJS writes folder entries into the zip. Office files with folder entries can fail
 * to open or co-edit from OneDrive/SharePoint, so repack the package with files only
 * ([Content_Types].xml first, as Office writes it; pictures stored without recompressing).
 */
async function withoutFolderEntries(bytes: Uint8Array): Promise<Uint8Array> {
  const src = await JSZip.loadAsync(bytes);
  const names = Object.keys(src.files).filter((n) => !src.files[n].dir);
  names.sort((a, b) => Number(b === '[Content_Types].xml') - Number(a === '[Content_Types].xml'));
  const out = new JSZip();
  for (const n of names) {
    const media = /\.(jpe?g|png|gif)$/i.test(n);
    out.file(n, await src.files[n].async('uint8array'), { createFolders: false, compression: media ? 'STORE' : 'DEFLATE' });
  }
  return out.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
