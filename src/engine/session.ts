/* eslint-disable @typescript-eslint/no-explicit-any */
import { buildPptx, type DeckTile } from './deck';
import { readSkus } from './excel';
import { downscaleEncode, pdfImageToDrawable, type Gfx } from './gfx';
import { isSketch, matchPieces, sortPieces, summarizeThemes, type ThemeSummary } from './match';
import { getImageObject, imageKey, parsePdf, readPageImages, samePlace } from './pdf';
import { renderTile, TILE_H, PHOTO_W, INFO_W } from './tile';
import type { Card, ImageBytes, PdfImageRef, Piece, SkuTable } from './types';

export interface Libs {
  pdfjs: any;
  ExcelJS: any;
  PptxGenJS: any;
}

export interface DeckOptions {
  store: string | null;
  showQty: boolean;
}

export interface PreparedPiece {
  piece: Piece;
  tile: Uint8Array;
  name: string;
  status: 'photo' | 'drawing' | 'excel' | 'none';
  /** PDF colour name when it differs from the Excel one. */
  pdfColour: string | null;
}

export type Progress = (message: string, done?: number, total?: number) => void;

const keyOf = imageKey;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function deckFileName(theme: string, store: string | null): string {
  const safe = theme.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${safe}${store ? ` - ${store}` : ''}.pptx`;
}

/** Holds the two parsed files and turns any theme into a deck. All work happens locally. */
export class ThemeDeckSession {
  private doc: any = null;
  cards: Card[] = [];
  pages = 0;
  table: SkuTable | null = null;
  pieces: Piece[] = [];
  /** Downscaled photos/swatches cut from the PDF, keyed by page + position. */
  private images = new Map<string, ImageBytes>();
  private tiles = new Map<string, Uint8Array>();

  constructor(
    private libs: Libs,
    private gfx: Gfx,
  ) {}

  async loadPdf(bytes: Uint8Array, onProgress?: Progress): Promise<void> {
    await this.closePdf();
    const task = this.libs.pdfjs.getDocument({ data: bytes, verbosity: 0 });
    let doc: any;
    try {
      doc = await task.promise;
    } catch (e: any) {
      throw new Error(
        e?.name === 'PasswordException' ? 'This PDF is password-protected. Use the PDF without a password.' : "This file can't be opened as a PDF.",
      );
    }
    doc.__task = task;
    const cards = await parsePdf(doc, this.libs.pdfjs.OPS, (p, n) => onProgress?.(`Reading PDF page ${p} of ${n}`, p, n));
    if (!cards.length) {
      await task.destroy();
      throw new Error("No product cards found. Is this the supplier's \"Reference for image\" PDF?");
    }
    this.doc = doc;
    this.pages = doc.numPages;
    this.cards = cards;
    this.rematch();
  }

  async loadExcel(bytes: ArrayBuffer | Uint8Array): Promise<void> {
    this.table = await readSkus(this.libs.ExcelJS, bytes);
    this.tiles.clear();
    this.rematch();
  }

  get ready(): boolean {
    return !!this.doc && !!this.table;
  }

  async closePdf(): Promise<void> {
    if (this.doc) await this.doc.__task?.destroy?.();
    this.doc = null;
    this.cards = [];
    this.images.clear();
    this.tiles.clear();
    this.rematch();
  }

  private rematch() {
    this.pieces = this.table && this.cards.length ? matchPieces(this.table.rows, this.cards) : [];
  }

  themes(): ThemeSummary[] {
    return summarizeThemes(this.pieces);
  }

  stores(): string[] {
    return this.table?.stores ?? [];
  }

  piecesFor(theme: string, store: string | null): Piece[] {
    return sortPieces(this.pieces.filter((p) => p.sku.theme === theme && (!store || (p.sku.qty[store] ?? 0) > 0)));
  }

  /** Cut the photos and swatches these pieces need out of the PDF (page by page, to keep memory low). */
  private async ensureImages(pieces: Piece[], onProgress?: Progress) {
    const need = new Map<number, Map<string, PdfImageRef>>();
    for (const p of pieces) {
      for (const r of [p.card?.photo, p.colour?.swatch]) {
        if (!r || this.images.has(keyOf(r))) continue;
        if (!need.has(r.page)) need.set(r.page, new Map());
        need.get(r.page)!.set(keyOf(r), r);
      }
    }
    const pages = [...need.keys()].sort((a, b) => a - b);
    let done = 0;
    for (const pageNo of pages) {
      onProgress?.(`Cutting pictures from PDF page ${pageNo}`, done, pages.length);
      const page = await this.doc.getPage(pageNo);
      // Rebuilding the operator list makes pdf.js deliver the page's images (under new ids).
      const live = await readPageImages(page, this.libs.pdfjs.OPS);
      for (const r of need.get(pageNo)!.values()) {
        const now = live.find((im) => samePlace(im.r, r.rect));
        if (!now) continue;
        const obj = await getImageObject(page, now.objId);
        const img = pdfImageToDrawable(this.gfx, obj);
        if (!img) continue;
        const isPhoto = r.rect.y1 - r.rect.y0 > 80;
        const bytes = isPhoto
          ? await downscaleEncode(this.gfx, img, PHOTO_W, TILE_H, 'image/jpeg', 0.9)
          : await downscaleEncode(this.gfx, img, INFO_W, INFO_W, 'image/jpeg', 0.92);
        this.images.set(keyOf(r), { bytes, mime: 'image/jpeg' });
      }
      page.cleanup();
      done += 1;
    }
  }

  private async decode(img: ImageBytes | null | undefined): Promise<any | null> {
    if (!img) return null;
    try {
      return await this.gfx.decode(img.bytes, img.mime);
    } catch {
      return null;
    }
  }

  /** Make the picture for every piece of a theme. */
  async prepare(theme: string, opts: DeckOptions, onProgress?: Progress): Promise<PreparedPiece[]> {
    if (!this.ready) throw new Error('Add both files first.');
    const pieces = this.piecesFor(theme, opts.store);
    await this.ensureImages(pieces.filter((p) => p.card), onProgress);
    const stores = opts.store ? [opts.store] : this.stores();
    const out: PreparedPiece[] = [];
    let i = 0;
    for (const p of pieces) {
      i += 1;
      onProgress?.(`Making pictures ${i} of ${pieces.length}`, i, pieces.length);
      const r = p.sku;
      const colour = p.colour?.desc || r.colourDesc;
      const qtyParts = opts.showQty ? stores.map((s) => `${s}: ${r.qty[s] ?? '-'}`) : [];
      const qtyLines: string[] = [];
      for (let k = 0; k < qtyParts.length; k += 2) qtyLines.push(qtyParts.slice(k, k + 2).join(' · '));
      const status: PreparedPiece['status'] = p.card ? (isSketch(p.card) ? 'drawing' : 'photo') : r.excelImage ? 'excel' : 'none';
      const key = [r.sku, opts.store ?? '*', opts.showQty ? 1 : 0].join('|');
      let tile = this.tiles.get(key);
      if (!tile) {
        const photo = p.card?.photo ? await this.decode(this.images.get(keyOf(p.card.photo))) : await this.decode(r.excelImage);
        const swatch = p.colour?.swatch ? await this.decode(this.images.get(keyOf(p.colour.swatch))) : null;
        tile = await renderTile(this.gfx, {
          photo,
          swatch,
          code: r.colourCode,
          colour,
          style: r.styleName,
          cls: r.classDesc,
          qtyLines,
          flag: p.card ? undefined : r.excelImage ? 'Excel picture - check' : 'Not in the PDF',
        });
        this.gfx.release?.(photo);
        this.gfx.release?.(swatch);
        this.tiles.set(key, tile);
      }
      out.push({
        piece: p,
        tile,
        name: `${r.styleName} ${r.colourCode} ${colour}`,
        status,
        pdfColour: p.colour?.desc && p.colour.desc !== r.colourDesc ? p.colour.desc : null,
      });
    }
    return out;
  }

  /** Build the PowerPoint for one theme. */
  async buildDeck(theme: string, opts: DeckOptions, onProgress?: Progress): Promise<{ bytes: Uint8Array; fileName: string; prepared: PreparedPiece[] }> {
    const prepared = await this.prepare(theme, opts, onProgress);
    if (!prepared.length) throw new Error(opts.store ? `No pieces of ${theme} have stock in store ${opts.store}.` : `No pieces in ${theme}.`);
    onProgress?.('Writing the PowerPoint');
    const toTile = (x: PreparedPiece): DeckTile => ({
      jpeg: x.tile,
      name: x.name,
      altText: `${x.name} - ${x.piece.sku.classDesc} - SKU ${x.piece.sku.sku}`,
    });
    const cover: Uint8Array[] = [];
    const seen = new Set<string>();
    for (const x of prepared) {
      const c = x.piece.card;
      if (!c?.photo || isSketch(c) || seen.has(c.styleName)) continue;
      const img = this.images.get(keyOf(c.photo));
      if (!img) continue;
      seen.add(c.styleName);
      cover.push(img.bytes);
    }
    const first = prepared[0].piece.sku;
    const bytes = await buildPptx(this.libs.PptxGenJS, {
      themeName: theme,
      meta: [first.collection, first.season.replace(/\s+/g, '')].filter(Boolean).join(' · '),
      totalPieces: prepared.length,
      store: opts.store,
      found: prepared.filter((x) => x.piece.card).map(toTile),
      missing: prepared.filter((x) => !x.piece.card).map(toTile),
      cover,
    });
    return { bytes, fileName: deckFileName(theme, opts.store), prepared };
  }

  summary(prepared: PreparedPiece[]): string {
    const found = prepared.filter((x) => x.piece.card).length;
    const drawings = prepared.filter((x) => x.status === 'drawing').length;
    const parts = [plural(prepared.length, 'piece'), `${found} from the PDF`];
    if (prepared.length - found) parts.push(`${prepared.length - found} not in the PDF`);
    if (drawings) parts.push(plural(drawings, 'line drawing'));
    return parts.join(' · ');
  }
}
