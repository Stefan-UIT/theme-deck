import { describe, expect, it } from 'vitest';
import { bestGrid } from '../src/engine/deck';
import { categoryIndex, isSketch, matchPieces, sortPieces, summarizeThemes, themeKey, themeOrder } from '../src/engine/match';
import { cardsFromLayout, type PageImage, type Span } from '../src/engine/pdf';
import { deckFileName } from '../src/engine/session';
import type { Card, SkuRow } from '../src/engine/types';

const row = (over: Partial<SkuRow>): SkuRow => ({
  row: 3,
  sku: '1',
  styleDbg: '',
  styleName: 'STYLE',
  colourCode: '001',
  colourDesc: 'BLACK',
  classDesc: 'Jacket',
  collection: 'COLLECTION 1',
  season: '2030 - 1',
  themeRaw: '1 THE THEME',
  theme: 'THE THEME',
  qty: {},
  excelImage: null,
  ...over,
});

const photo = (w = 1350, h = 1800) => ({ page: 1, objId: 'img', rect: { x0: 0, y0: 0, x1: 87, y1: 116 }, width: w, height: h });

const card = (over: Partial<Card>): Card => ({
  page: 1,
  styleDbg: '1234567890123',
  styleName: 'STYLE',
  cls: '04 Jacket',
  look: 'Look 1',
  photo: photo(),
  colours: [{ code: '001', desc: 'BLACK TWEED', swatch: null }],
  ...over,
});

describe('themes', () => {
  it('drops the number prefix, which is not consistent in the Excel', () => {
    expect(themeKey('2 SPRING STORY')).toBe('SPRING STORY');
    expect(themeKey('3 SPRING STORY')).toBe('SPRING STORY');
    expect(themeKey(' 1  the summer  party ')).toBe('THE SUMMER PARTY');
    expect(themeOrder('5 WINTER LIGHTS')).toBe(5);
    expect(themeOrder('NO NUMBER')).toBe(999);
  });

  it('summarizes found / missing per theme in number order', () => {
    const pieces = [
      { sku: row({ themeRaw: '2 B', theme: 'B' }), card: null, colour: null },
      { sku: row({ themeRaw: '1 A', theme: 'A' }), card: card({}), colour: null },
      { sku: row({ themeRaw: '1 A', theme: 'A' }), card: null, colour: null },
    ];
    expect(summarizeThemes(pieces)).toEqual([
      { key: 'A', order: 1, total: 2, found: 1, missing: 1 },
      { key: 'B', order: 2, total: 1, found: 0, missing: 1 },
    ]);
  });
});

describe('matching', () => {
  it('matches on style name + colour code, never on the colour description', () => {
    const [p] = matchPieces([row({ colourDesc: 'BLACK' })], [card({})]);
    expect(p.card?.styleName).toBe('STYLE');
    expect(p.colour?.desc).toBe('BLACK TWEED');
  });

  it('does not match another colour of the same style', () => {
    const [p] = matchPieces([row({ colourCode: '002' })], [card({})]);
    expect(p.card).toBeNull();
  });

  it('falls back to Style DBG when the style name differs', () => {
    const [p] = matchPieces([row({ styleName: 'OTHER', styleDbg: '1234567890123' })], [card({})]);
    expect(p.card).not.toBeNull();
  });

  it('prefers a model photo over a line drawing', () => {
    const drawing = card({ page: 1, photo: photo(217, 300) });
    const model = card({ page: 5 });
    expect(isSketch(drawing)).toBe(true);
    expect(isSketch(model)).toBe(false);
    const [p] = matchPieces([row({})], [drawing, model]);
    expect(p.card?.page).toBe(5);
  });

  it('orders pieces outerwear, tops, dresses, bottoms, accessories', () => {
    expect(['Jacket', 'Sweater/Tank/Top', 'Dress', 'Knitted skirt', 'Hat-Cap'].map(categoryIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(categoryIndex('Quilted jacket')).toBe(0);
    expect(categoryIndex('Knitted-jersey scarf')).toBe(4);
    expect(categoryIndex('Sweatshirt')).toBe(1);
    const sorted = sortPieces(
      ['Long trouser', 'Handbag', 'Shirt', 'Cardigan'].map((c, i) => ({ sku: row({ classDesc: c, styleName: `S${i}` }), card: null, colour: null })),
    );
    expect(sorted.map((p) => p.sku.classDesc)).toEqual(['Cardigan', 'Shirt', 'Long trouser', 'Handbag']);
  });
});

describe('PDF card layout', () => {
  // A card as the supplier PDF draws it: header line, class, colour row, photo, swatch.
  const r = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });
  const spans: Span[] = [
    { t: '1234567890123', r: r(50.8, 64.1, 94.2, 72.4), size: 6 },
    { t: 'STYLEONE', r: r(112.5, 64.1, 152.5, 72.4), size: 6 },
    { t: 'Art. XX00001', r: r(162, 64.1, 199.7, 72.4), size: 6 },
    { t: '04 Jacket', r: r(137, 74.3, 158.4, 81.1), size: 5 },
    { t: '002', r: r(137, 104.1, 147, 112.4), size: 6 },
    { t: 'BLACK TWEED', r: r(157, 104.1, 202.7, 112.4), size: 6 },
    { t: 'Look 1', r: r(22.7, 70, 36.5, 100), size: 10 },
  ];
  const imgs: PageImage[] = [
    { objId: 'swatch', r: r(155, 114, 216.8, 134), w: 479, h: 155 },
    { objId: 'photo', r: r(44, 105, 131, 221), w: 1350, h: 1800 },
  ];

  it('reads style, class, look, colour, swatch and photo', () => {
    const [c] = cardsFromLayout(1, spans, imgs);
    expect(c.styleName).toBe('STYLEONE');
    expect(c.styleDbg).toBe('1234567890123');
    expect(c.cls).toBe('04 Jacket');
    expect(c.look).toBe('Look 1');
    expect(c.photo?.objId).toBe('photo');
    expect(c.colours).toEqual([{ code: '002', desc: 'BLACK TWEED', swatch: expect.objectContaining({ objId: 'swatch' }) }]);
  });

  it('ignores text from the next card on the same row', () => {
    const next = spans.map((s) => ({ ...s, r: { ...s.r, x0: s.r.x0 + 190, x1: s.r.x1 + 190 } }));
    const cards = cardsFromLayout(1, [...spans, ...next.filter((s) => s.t !== 'Look 1')], imgs);
    expect(cards).toHaveLength(2);
    expect(cards[0].colours).toHaveLength(1);
  });
});

describe('unreadable files', () => {
  it('explains an Excel file that cannot be opened', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const { readSkus } = await import('../src/engine/excel');
    await expect(readSkus(ExcelJS, new TextEncoder().encode('not an excel file'))).rejects.toThrow(/can't be opened as an Excel workbook/);
  });
});

describe('deck layout', () => {
  it('picks the grid with the biggest tiles', () => {
    const g = bestGrid(21, 12.63, 6.35);
    expect(g.cols * g.rows).toBeGreaterThanOrEqual(21);
    expect(g.cols).toBe(6);
    expect(bestGrid(6, 12.63, 6.35).cols).toBe(3);
  });

  it('makes safe file names', () => {
    expect(deckFileName('THE SUMMER PARTY', null)).toBe('THE SUMMER PARTY.pptx');
    expect(deckFileName('A/B: C', '1001')).toBe('A B C - 1001.pptx');
  });
});
