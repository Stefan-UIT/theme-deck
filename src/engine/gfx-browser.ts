/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Gfx } from './gfx';

export const browserGfx: Gfx = {
  createCanvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  },
  async decode(bytes, mime) {
    return createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
  },
  async encode(canvas: any, mime, quality = 0.88) {
    const blob: Blob =
      'convertToBlob' in canvas
        ? await canvas.convertToBlob({ type: mime, quality })
        : await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob((b: Blob | null) => (b ? resolve(b) : reject(new Error('Could not export the picture.'))), mime, quality),
          );
    return new Uint8Array(await blob.arrayBuffer());
  },
  release(img: any) {
    img?.close?.();
  },
};
