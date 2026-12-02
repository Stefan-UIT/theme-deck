/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The few canvas operations the engine needs. The browser uses OffscreenCanvas;
 * tests and the command-line script use @napi-rs/canvas.
 */
export interface Gfx {
  createCanvas(width: number, height: number): any;
  /** Decode encoded image bytes (JPEG/PNG/...) into something `drawImage` accepts. */
  decode(bytes: Uint8Array, mime: string): Promise<any>;
  encode(canvas: any, mime: 'image/jpeg' | 'image/png', quality?: number): Promise<Uint8Array>;
  /** Free a decoded image early (ImageBitmap.close in the browser). */
  release?(image: any): void;
  /** CSS font for canvas text. Defaults to Arial. */
  font?(weight: 'regular' | 'bold', px: number): string;
}

export const fontOf = (gfx: Gfx, weight: 'regular' | 'bold', px: number) =>
  gfx.font?.(weight, px) ?? `${weight === 'bold' ? 'bold ' : ''}${px}px Arial, Helvetica, sans-serif`;

/**
 * Width/height of anything drawable: canvas, ImageBitmap, node Image, and VideoFrame
 * (pdf.js decodes JPEGs with WebCodecs in browsers that support it and hands back a
 * VideoFrame, which has displayWidth/displayHeight instead of width/height).
 */
export function sizeOf(img: any): { w: number; h: number } {
  return {
    w: img.width ?? img.displayWidth ?? img.codedWidth ?? img.naturalWidth,
    h: img.height ?? img.displayHeight ?? img.codedHeight ?? img.naturalHeight,
  };
}

/** pdf.js image object -> RGBA pixels (used when pdf.js hands over raw data instead of an ImageBitmap). */
function toRgba(obj: { width: number; height: number; data: Uint8Array | Uint8ClampedArray; kind?: number }): Uint8ClampedArray {
  const { width: w, height: h, data, kind } = obj;
  const n = w * h;
  if (kind === 3 || data.length === n * 4) return new Uint8ClampedArray(data.buffer, data.byteOffset, n * 4);
  const out = new Uint8ClampedArray(n * 4);
  if (kind === 2 || data.length === n * 3) {
    for (let i = 0, j = 0, o = 0; i < n; i++, j += 3, o += 4) {
      out[o] = data[j];
      out[o + 1] = data[j + 1];
      out[o + 2] = data[j + 2];
      out[o + 3] = 255;
    }
    return out;
  }
  // GRAYSCALE_1BPP: one bit per pixel, rows padded to whole bytes, 1 = white.
  const rowBytes = (w + 7) >> 3;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = (data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
      const o = (y * w + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = 255;
    }
  }
  return out;
}

/** Turn a pdf.js image object into something drawable. Must be drawn before the page is cleaned up. */
export function pdfImageToDrawable(gfx: Gfx, obj: any): any {
  if (!obj) return null;
  if (obj.bitmap) return obj.bitmap;
  if (obj.data && obj.width && obj.height) {
    const c = gfx.createCanvas(obj.width, obj.height);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(obj.width, obj.height);
    img.data.set(toRgba(obj));
    ctx.putImageData(img, 0, 0);
    return c;
  }
  return null;
}

/** Draw `img` scaled down (never up) to fit max size, and encode it. */
export async function downscaleEncode(
  gfx: Gfx,
  img: any,
  maxW: number,
  maxH: number,
  mime: 'image/jpeg' | 'image/png' = 'image/jpeg',
  quality = 0.9,
): Promise<Uint8Array> {
  const { w, h } = sizeOf(img);
  const s = Math.min(1, maxW / w, maxH / h);
  const c = gfx.createCanvas(Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s)));
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return gfx.encode(c, mime, quality);
}
