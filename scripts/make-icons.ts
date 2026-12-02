/** Render public/icon-192.png and public/icon-512.png from the same drawing as favicon.svg. */
import { writeFileSync } from 'node:fs';
import { createCanvas, Path2D } from '@napi-rs/canvas';

for (const size of [192, 512]) {
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, size, size); // full bleed, so it also works as a maskable icon
  const s = size / 64;
  // keep the hanger inside the maskable safe zone (inner 80%)
  ctx.translate(size * 0.1, size * 0.1);
  ctx.scale(s * 0.8, s * 0.8);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D('M32 24v-2.5c0-1.2.7-2 1.8-2.6a4.5 4.5 0 1 0-6.3-4.1'));
  ctx.stroke(new Path2D('M32 24 11.5 39.2c-2 1.5-1 4.8 1.6 4.8h37.8c2.6 0 3.6-3.3 1.6-4.8z'));
  writeFileSync(`public/icon-${size}.png`, c.toBuffer('image/png'));
  console.log(`public/icon-${size}.png`);
}
