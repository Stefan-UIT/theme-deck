/** Rectangle in page points, top-left origin, as the page is displayed (rotation applied). */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface ImageBytes {
  bytes: Uint8Array;
  mime: string;
}

/** One row of the Excel "SKUs" sheet: one style in one colour. */
export interface SkuRow {
  row: number;
  sku: string;
  styleDbg: string;
  styleName: string;
  colourCode: string;
  colourDesc: string;
  classDesc: string;
  collection: string;
  season: string;
  /** Theme exactly as typed in the Excel, e.g. "1 THE SUMMER PARTY". */
  themeRaw: string;
  /** Theme without its number prefix, e.g. "THE SUMMER PARTY". */
  theme: string;
  /** Quantity per store column (header text -> value). */
  qty: Record<string, number | null>;
  /** Picture pasted in the Excel "Picture" column (unreliable; only used when the PDF has none). */
  excelImage: ImageBytes | null;
}

export interface SkuTable {
  rows: SkuRow[];
  stores: string[];
  sheetName: string;
}

/** An image drawn on a PDF page. */
export interface PdfImageRef {
  page: number;
  objId: string;
  rect: Rect;
  /** Native pixel size of the embedded image. */
  width: number;
  height: number;
}

export interface Colour {
  code: string;
  desc: string | null;
  swatch: PdfImageRef | null;
}

/** One product card of the "Reference for image" PDF. */
export interface Card {
  page: number;
  styleDbg: string;
  styleName: string;
  cls: string | null;
  look: string | null;
  photo: PdfImageRef | null;
  colours: Colour[];
}

/** An Excel row and, when found, the PDF card and colour it matched. */
export interface Piece {
  sku: SkuRow;
  card: Card | null;
  colour: Colour | null;
}
