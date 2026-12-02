/* eslint-disable @typescript-eslint/no-explicit-any */
import { fontOf, sizeOf, type Gfx } from './gfx';

/**
 * One picture per piece: model photo on the left, colour block on the right
 * (same reading order as the PDF card, so photos stack directly when building outfits).
 */
export const TILE_H = 1200;
export const PHOTO_W = 900;
export const INFO_W = 620;
const PAD = 40;
export const TILE_W = PHOTO_W + PAD + INFO_W + PAD;
export const TILE_ASPECT = TILE_W / TILE_H;

const INK = '#191919';
const MUTED = '#787878';
const RULE = '#d7d7d7';
export const WARN = '#be3c28';

export interface TileContent {
  photo: any | null;
  swatch: any | null;
  code: string;
  colour: string;
  style: string;
  cls: string;
  qtyLines: string[];
  /** Red band over the photo, e.g. for pictures taken from the Excel. */
  flag?: string;
}

function wrap(ctx: any, text: string, maxW: number, maxLines: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const trial = cur ? `${cur} ${word}` : word;
    if (!cur || ctx.measureText(trial).width <= maxW) cur = trial;
    else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, maxLines);
}

/** Largest font size (<= size) at which every line fits maxW. */
function fitFont(gfx: Gfx, ctx: any, lines: string[], weight: 'regular' | 'bold', size: number, maxW: number, min = 54): number {
  let s = size;
  for (; s > min; s -= 2) {
    ctx.font = fontOf(gfx, weight, s);
    if (lines.every((l) => ctx.measureText(l).width <= maxW)) break;
  }
  ctx.font = fontOf(gfx, weight, s);
  return s;
}

export async function renderTile(gfx: Gfx, t: TileContent): Promise<Uint8Array> {
  const canvas = gfx.createCanvas(TILE_W, TILE_H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, TILE_W, TILE_H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (t.photo) {
    const { w, h } = sizeOf(t.photo);
    const s = Math.min(PHOTO_W / w, TILE_H / h);
    const dw = w * s;
    const dh = h * s;
    ctx.drawImage(t.photo, (PHOTO_W - dw) / 2, (TILE_H - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(0, 0, PHOTO_W, TILE_H);
    ctx.fillStyle = MUTED;
    ctx.font = fontOf(gfx, 'regular', 70);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('No picture', PHOTO_W / 2, TILE_H / 2);
    ctx.textAlign = 'left';
  }

  ctx.textBaseline = 'top';
  const x = PHOTO_W + PAD;
  let y = 28;
  ctx.fillStyle = INK;
  ctx.font = fontOf(gfx, 'bold', 88);
  ctx.fillText(t.code, x, y);
  y += 108;

  ctx.font = fontOf(gfx, 'regular', 84);
  let lines = wrap(ctx, t.colour, INFO_W, 2);
  const cs = fitFont(gfx, ctx, lines, 'regular', 84, INFO_W);
  for (const ln of lines) {
    ctx.fillText(ln, x, y);
    y += Math.round(cs * 1.14);
  }
  y += 18;

  if (t.swatch) {
    const { w, h } = sizeOf(t.swatch);
    const sh = Math.round((INFO_W * h) / w);
    ctx.drawImage(t.swatch, x, y, INFO_W, sh);
    y += sh + 44;
  } else {
    y += 24;
  }

  lines = [t.style];
  const ss = fitFont(gfx, ctx, lines, 'bold', 88, INFO_W);
  ctx.fillText(t.style, x, y);
  y += Math.round(ss * 1.16);

  ctx.fillStyle = MUTED;
  ctx.font = fontOf(gfx, 'regular', 70);
  for (const ln of wrap(ctx, t.cls, INFO_W, 2)) {
    ctx.fillText(ln, x, y);
    y += 82;
  }

  ctx.font = fontOf(gfx, 'regular', 70);
  let yb = TILE_H - 28 - 82 * t.qtyLines.length;
  for (const ln of t.qtyLines) {
    ctx.fillText(ln, x, yb);
    yb += 82;
  }

  if (t.flag) {
    ctx.font = fontOf(gfx, 'bold', 58);
    const fl = wrap(ctx, t.flag, PHOTO_W - 60, 2);
    const bh = 34 + 70 * fl.length;
    ctx.fillStyle = WARN;
    ctx.fillRect(0, TILE_H - bh, PHOTO_W, bh);
    ctx.fillStyle = '#ffffff';
    fl.forEach((ln, i) => ctx.fillText(ln, 30, TILE_H - bh + 18 + 70 * i));
  }

  ctx.strokeStyle = RULE;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, TILE_W - 4, TILE_H - 4);
  return gfx.encode(canvas, 'image/jpeg', 0.88);
}
