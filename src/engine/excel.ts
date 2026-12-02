import { themeKey } from './match';
import type { ImageBytes, SkuRow, SkuTable } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type ExcelJSLib = any;

const norm = (s: unknown) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Header names the reader understands (lower case). The first match wins. */
const ALIASES = {
  sku: ['sku'],
  picture: ['picture'],
  styleDbg: ['style dbg'],
  colourCode: ['colour code', 'color code'],
  colourDesc: ['color description', 'colour description'],
  styleName: ['style name'],
  classDesc: ['class description'],
  season: ['year & season', 'year and season'],
  collection: ['collection description'],
  theme: ['theme'],
} as const;

type ColKey = keyof typeof ALIASES;

/** Known data columns; any other header to the right of "Theme" is a store quantity column. */
const DATA_HEADERS = new Set([
  'sku', 'picture', 'link folder', 'link ảnh', 'link anh', 'style dbg', 'style', 'colour code', 'color code',
  'color description', 'colour description', 'style name', 'class description', 'made in', 'year & season',
  'collection description', 'theme', 'composition', 'giá web italy', 'giá web us', 'giá rrp',
]);

/** Plain value of an ExcelJS cell (formula results, rich text, hyperlinks). */
function cellValue(v: any): any {
  if (v == null) return null;
  if (typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return cellValue(v.result);
    if ('richText' in v) return v.richText.map((t: any) => t.text).join('');
    if ('text' in v) return v.text;
    if ('error' in v) return null;
  }
  return v;
}

const text = (v: any) => String(cellValue(v) ?? '').trim();

/** ExcelJS drops a formula's cached result when it is 0, e.g. IFERROR(VLOOKUP(...),) for "not found". */
const isFormulaWithoutResult = (v: any) =>
  v != null && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v) && v.result === undefined;

interface Header {
  row: number;
  cols: Record<ColKey, number>;
  storeCols: Array<{ name: string; col: number }>;
}

function findHeader(ws: any): Header | null {
  const last = Math.min(10, ws.rowCount);
  for (let r = 1; r <= last; r++) {
    const headers: string[] = [];
    ws.getRow(r).eachCell({ includeEmpty: true }, (cell: any, col: number) => {
      headers[col] = text(cell.value);
    });
    const find = (key: ColKey) => {
      for (const alias of ALIASES[key]) {
        const i = headers.findIndex((h) => norm(h) === alias);
        if (i > 0) return i;
      }
      return -1;
    };
    const cols = Object.fromEntries((Object.keys(ALIASES) as ColKey[]).map((k) => [k, find(k)])) as Record<ColKey, number>;
    if (cols.sku > 0 && cols.styleName > 0 && cols.colourCode > 0 && cols.theme > 0) {
      const storeCols: Header['storeCols'] = [];
      headers.forEach((h, col) => {
        if (col > cols.theme && h && !DATA_HEADERS.has(norm(h))) storeCols.push({ name: h, col });
      });
      return { row: r, cols, storeCols };
    }
  }
  return null;
}

function mimeOf(ext: string): string {
  const e = ext.toLowerCase();
  if (e === 'jpg' || e === 'jpeg') return 'image/jpeg';
  if (e === 'png' || e === 'gif' || e === 'webp' || e === 'bmp') return `image/${e}`;
  return '';
}

/** Pictures anchored in the "Picture" column, keyed by sheet row number. */
function picturesByRow(wb: any, ws: any, pictureCol: number): Map<number, ImageBytes> {
  const out = new Map<number, ImageBytes>();
  for (const im of ws.getImages?.() ?? []) {
    const tl = im.range?.tl;
    if (!tl) continue;
    const row0 = tl.nativeRow ?? Math.floor(tl.row);
    const col0 = tl.nativeCol ?? Math.floor(tl.col);
    if (pictureCol > 0 && col0 !== pictureCol - 1) continue;
    const row = row0 + 1;
    if (out.has(row)) continue;
    const media = wb.getImage(Number(im.imageId));
    const mime = mimeOf(String(media?.extension ?? ''));
    if (!media?.buffer || !mime) continue;
    out.set(row, { bytes: new Uint8Array(media.buffer), mime });
  }
  return out;
}

/** Read the SKU sheet ("SKUs", or the first sheet with the right header row). */
export async function readSkus(ExcelJS: ExcelJSLib, data: ArrayBuffer | Uint8Array): Promise<SkuTable> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data);
  } catch {
    throw new Error("This file can't be opened as an Excel workbook. Open it in Excel, save it as .xlsx, and try again.");
  }
  const preferred = wb.getWorksheet('SKUs');
  const sheets = preferred ? [preferred, ...wb.worksheets.filter((w: any) => w !== preferred)] : wb.worksheets;
  let ws: any = null;
  let header: Header | null = null;
  for (const s of sheets) {
    header = findHeader(s);
    if (header) {
      ws = s;
      break;
    }
  }
  if (!ws || !header) {
    throw new Error("This Excel has no SKU table. It needs a header row with 'SKU', 'Style Name', 'Colour code' and 'Theme'.");
  }
  const { cols, storeCols } = header;
  const pictures = picturesByRow(wb, ws, cols.picture);
  const rows: SkuRow[] = [];
  for (let r = header.row + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (c: number) => (c > 0 ? cellValue(row.getCell(c).value) : null);
    const sku = get(cols.sku);
    const name = get(cols.styleName);
    if (sku == null || String(sku).trim() === '' || name == null || String(name).trim() === '') continue;
    const code = get(cols.colourCode);
    const colourCode =
      typeof code === 'number' ? String(Math.trunc(code)).padStart(3, '0') : String(code ?? '').trim().padStart(3, '0');
    const qty: Record<string, number | null> = {};
    for (const s of storeCols) {
      const raw = row.getCell(s.col).value;
      const q = cellValue(raw);
      qty[s.name] = typeof q === 'number' ? Math.trunc(q) : isFormulaWithoutResult(raw) ? 0 : null;
    }
    const themeRaw = String(get(cols.theme) ?? '').trim();
    const str = (c: number) => String(get(c) ?? '').trim();
    rows.push({
      row: r,
      sku: String(sku).trim(),
      styleDbg: str(cols.styleDbg),
      styleName: String(name).trim().toUpperCase(),
      colourCode,
      colourDesc: str(cols.colourDesc),
      classDesc: str(cols.classDesc),
      collection: str(cols.collection),
      season: str(cols.season),
      themeRaw,
      theme: themeKey(themeRaw),
      qty,
      excelImage: pictures.get(r) ?? null,
    });
  }
  const stores = storeCols.map((s) => s.name).filter((s) => rows.some((r) => r.qty[s] != null));
  return { rows, stores, sheetName: ws.name };
}
