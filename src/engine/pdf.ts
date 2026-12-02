/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Card, Colour, PdfImageRef, Rect } from './types';

type Mat = [number, number, number, number, number, number];

/** Matrix that applies `m2` first, then `m1` (same convention as pdf.js Util.transform). */
const mul = (m1: ArrayLike<number>, m2: ArrayLike<number>): Mat => [
  m1[0] * m2[0] + m1[2] * m2[1],
  m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3],
  m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
  m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
];

const apply = (m: ArrayLike<number>, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

function bbox(points: Array<[number, number] | number[]>): Rect {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const contains = (box: Rect, r: Rect) => r.x0 >= box.x0 && r.y0 >= box.y0 && r.x1 <= box.x1 && r.y1 <= box.y1;
const near = (a: number, b: number, tol = 0.05) => Math.abs(a - b) < tol;

export interface Span {
  t: string;
  r: Rect;
  size: number;
}

export interface PageImage {
  objId: string;
  r: Rect;
  w: number;
  h: number;
}

/** Text spans and placed images of one page, in displayed coordinates (page rotation applied). */
export async function readPageLayout(page: any, OPS: Record<string, number>): Promise<{ spans: Span[]; imgs: PageImage[] }> {
  return { spans: await readPageText(page), imgs: await readPageImages(page, OPS) };
}

async function readPageText(page: any): Promise<Span[]> {
  const vp = page.getViewport({ scale: 1 });
  const toVp = (x: number, y: number) => vp.convertToViewportPoint(x, y) as [number, number];
  const spans: Span[] = [];
  const tc = await page.getTextContent();
  for (const it of tc.items as any[]) {
    if (typeof it.str !== 'string') continue;
    const t = it.str.trim();
    if (!t) continue;
    const [a, b, c, d, e, f] = it.transform as number[];
    const size = Math.hypot(a, b);
    if (!size) continue;
    const up = Math.hypot(c, d) || 1;
    const [ux, uy, vx, vy] = [a / size, b / size, c / up, d / up];
    const w = it.width ?? 0;
    const asc = size * 0.95;
    const desc = size * 0.25;
    const corners = [
      [-desc, 0],
      [-desc, w],
      [asc, 0],
      [asc, w],
    ].map(([u, along]) => toVp(e + ux * along + vx * u, f + uy * along + vy * u));
    spans.push({ t, r: bbox(corners), size: Math.round(size * 10) / 10 });
  }
  return spans;
}

/**
 * Where every image is drawn on the page, by following the transformation matrix through
 * the operator list. Note: pdf.js gives images new object ids each time a page's operator
 * list is rebuilt, so images are identified by position (see `samePlace`), not by id.
 */
export async function readPageImages(page: any, OPS: Record<string, number>): Promise<PageImage[]> {
  const vp = page.getViewport({ scale: 1 });
  const toVp = (x: number, y: number) => vp.convertToViewportPoint(x, y) as [number, number];
  const imgs: PageImage[] = [];
  const add = (objId: string, w: number, h: number, m: ArrayLike<number>) => {
    const corners = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ].map(([x, y]) => toVp(...apply(m, x, y)));
    imgs.push({ objId, r: bbox(corners), w, h });
  };
  const ops = await page.getOperatorList();
  let ctm: Mat = [1, 0, 0, 1, 0, 0];
  const stack: Mat[] = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      if (args?.[0] && args[0].length === 6) ctm = mul(ctm, args[0]);
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.paintImageXObject) add(args[0], args[1], args[2], ctm);
    else if (fn === OPS.paintImageXObjectRepeat) {
      const [objId, sx, sy, pos] = args;
      for (let k = 0; k + 1 < pos.length; k += 2) add(objId, 0, 0, mul(ctm, [sx, 0, 0, sy, pos[k], pos[k + 1]]));
    }
  }
  return imgs;
}

/** Same image placement (to within half a point). */
export const samePlace = (a: Rect, b: Rect) =>
  Math.abs(a.x0 - b.x0) < 0.5 && Math.abs(a.y0 - b.y0) < 0.5 && Math.abs(a.x1 - b.x1) < 0.5 && Math.abs(a.y1 - b.y1) < 0.5;

/** Stable key of an image across pdf.js passes: page + position. */
export const imageKey = (r: PdfImageRef) => `${r.page}:${r.rect.x0.toFixed(1)}:${r.rect.y0.toFixed(1)}`;

const ref = (page: number, im: PageImage): PdfImageRef => ({ page, objId: im.objId, rect: im.r, width: im.w, height: im.h });

/**
 * Find the product cards on a page. The supplier PDF (JasperReports) lays cards out on a
 * fixed grid of 190 x 252 pt. Each card starts with a header line:
 *   <13-digit Style DBG> <STYLE NAME> <Art. ...>
 * then the model photo on the left, and one row per colour on the right:
 *   <3-digit colour code> <COLOUR NAME> with the fabric swatch right below.
 */
export function cardsFromLayout(pageNo: number, spans: Span[], imgs: PageImage[]): Card[] {
  const looks = spans.filter((s) => /^Look \d+$/.test(s.t));
  const cards: Card[] = [];
  for (const h of spans) {
    if (!/^\d{13}$/.test(h.t) || !near(h.size, 6)) continue;
    const hx = h.r.x0;
    const hy = h.r.y0;
    const box: Rect = { x0: hx - 12, y0: hy - 4, x1: hx + 176, y1: hy + 248 };
    const sameLine = spans
      .filter((s) => Math.abs(s.r.y0 - hy) < 2 && s.r.x0 > h.r.x1 && s.r.x0 < hx + 176)
      .sort((a, b) => a.r.x0 - b.r.x0);
    const styleName = (sameLine[0]?.t ?? '').toUpperCase();
    const cls = spans.find((s) => near(s.size, 5) && contains(box, s.r) && s.r.y0 < hy + 15)?.t ?? null;
    const colours: Colour[] = spans
      .filter((s) => /^\d{3}$/.test(s.t) && near(s.size, 6) && contains(box, s.r))
      .sort((a, b) => a.r.y0 - b.r.y0)
      .map((code) => {
        const desc = spans
          .filter((d) => near(d.size, 6) && Math.abs(d.r.y0 - code.r.y0) < 2 && d.r.x0 > code.r.x1 && d.r.x0 < code.r.x1 + 30)
          .sort((a, b) => a.r.x0 - b.r.x0)[0];
        const sw = imgs.find(
          (im) => contains(box, im.r) && Math.abs(im.r.y0 - code.r.y1) < 8 && im.r.x0 > code.r.x1 && im.r.x1 - im.r.x0 < 80,
        );
        return { code: code.t, desc: desc?.t ?? null, swatch: sw ? ref(pageNo, sw) : null };
      });
    const photos = imgs
      .filter((im) => contains(box, im.r) && im.r.y1 - im.r.y0 > 80)
      .sort((a, b) => a.r.y0 - b.r.y0 || a.r.x0 - b.r.x0);
    const look =
      looks
        .filter((l) => l.r.x0 < hx && l.r.y0 >= hy - 5 && l.r.y0 < hy + 248)
        .sort((a, b) => hx - a.r.x0 - (hx - b.r.x0))[0]?.t ?? null;
    cards.push({
      page: pageNo,
      styleDbg: h.t,
      styleName,
      cls,
      look,
      photo: photos[0] ? ref(pageNo, photos[0]) : null,
      colours,
    });
  }
  return cards;
}

export async function parsePdf(
  doc: any,
  OPS: Record<string, number>,
  onPage?: (page: number, pages: number) => void,
): Promise<Card[]> {
  const cards: Card[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { spans, imgs } = await readPageLayout(page, OPS);
    cards.push(...cardsFromLayout(p, spans, imgs));
    page.cleanup();
    onPage?.(p, doc.numPages);
  }
  return cards;
}

/** Resolve a pdf.js image object (page-level or document-level cache). */
export function getImageObject(page: any, objId: string, timeoutMs = 8000): Promise<any | null> {
  const store = objId.startsWith('g_') ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    const done = (v: any) => {
      clearTimeout(timer);
      resolve(v ?? null);
    };
    try {
      store.get(objId, done, () => done(null));
    } catch {
      done(null);
    }
  });
}
