import type { Card, Colour, Piece, SkuRow } from './types';

/** "1 THE SUMMER PARTY" -> "THE SUMMER PARTY". The number prefix is not consistent in the Excel. */
export function themeKey(raw: string): string {
  return raw.replace(/^\s*\d+\s*/, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

/** The number prefix of a theme, used only to order the theme list. */
export function themeOrder(raw: string): number {
  const m = raw.match(/^\s*(\d+)/);
  return m ? Number(m[1]) : 999;
}

/** Model photos are 3:4 and large; flat technical drawings are small or narrow. */
export function isSketch(card: Card): boolean {
  const p = card.photo;
  if (!p) return true;
  return p.height < 900 || Math.abs(p.width / p.height - 0.75) > 0.05;
}

/**
 * Match every Excel row to a PDF card by (Style Name, Colour code).
 * Colour descriptions are NOT used: they differ between the two files for about a
 * third of the rows ("BLACK" in the Excel, "BLACK TWEED" in the PDF).
 * Falls back to (Style DBG, Colour code). When a colour is on several cards, a real
 * model photo wins over a line drawing, then the earliest page.
 */
export function matchPieces(rows: SkuRow[], cards: Card[]): Piece[] {
  const byName = new Map<string, Array<[Card, Colour]>>();
  const byDbg = new Map<string, Array<[Card, Colour]>>();
  const push = (m: Map<string, Array<[Card, Colour]>>, k: string, v: [Card, Colour]) => {
    const list = m.get(k);
    if (list) list.push(v);
    else m.set(k, [v]);
  };
  for (const c of cards) {
    for (const k of c.colours) {
      push(byName, `${c.styleName}|${k.code}`, [c, k]);
      if (c.styleDbg) push(byDbg, `${c.styleDbg}|${k.code}`, [c, k]);
    }
  }
  return rows.map((r) => {
    const hits = [...(byName.get(`${r.styleName}|${r.colourCode}`) ?? byDbg.get(`${r.styleDbg}|${r.colourCode}`) ?? [])];
    hits.sort((a, b) => Number(isSketch(a[0])) - Number(isSketch(b[0])) || a[0].page - b[0].page);
    const best = hits[0];
    return { sku: r, card: best ? best[0] : null, colour: best ? best[1] : null };
  });
}

export const CATEGORIES = ['Outerwear', 'Tops', 'Dresses', 'Bottoms', 'Accessories'] as const;

const CATEGORY_KEYWORDS: string[][] = [
  ['jacket', 'coat', 'blazer', 'cardigan', 'gilet', 'cape', 'poncho', 'parka'],
  ['shirt', 'sweater', 'top', 'blouse', 'body', 'polo', 'tank'],
  ['dress', 'jumpsuit'],
  ['skirt', 'trouser', 'pant', 'short', 'jean', 'denim', 'legging'],
];

/** Palette order: outerwear, tops, dresses, bottoms, then accessories and anything else. */
export function categoryIndex(classDesc: string): number {
  const c = classDesc.toLowerCase();
  if (c.includes('scarf') || c.includes('stole')) return CATEGORY_KEYWORDS.length;
  const i = CATEGORY_KEYWORDS.findIndex((keys) => keys.some((k) => c.includes(k)));
  return i < 0 ? CATEGORY_KEYWORDS.length : i;
}

export function sortPieces(pieces: Piece[]): Piece[] {
  return [...pieces].sort(
    (a, b) =>
      categoryIndex(a.sku.classDesc) - categoryIndex(b.sku.classDesc) ||
      a.sku.styleName.localeCompare(b.sku.styleName) ||
      a.sku.colourCode.localeCompare(b.sku.colourCode),
  );
}

export interface ThemeSummary {
  key: string;
  order: number;
  total: number;
  found: number;
  missing: number;
}

export function summarizeThemes(pieces: Piece[]): ThemeSummary[] {
  const by = new Map<string, ThemeSummary>();
  for (const p of pieces) {
    if (!p.sku.theme) continue;
    const s = by.get(p.sku.theme) ?? { key: p.sku.theme, order: 999, total: 0, found: 0, missing: 0 };
    s.order = Math.min(s.order, themeOrder(p.sku.themeRaw));
    s.total += 1;
    if (p.card) s.found += 1;
    else s.missing += 1;
    by.set(p.sku.theme, s);
  }
  return [...by.values()].sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
}
