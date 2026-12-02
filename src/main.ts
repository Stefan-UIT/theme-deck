/* eslint-disable @typescript-eslint/no-explicit-any */
import './style.css';
import JSZip from 'jszip';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { browserGfx } from './engine/gfx-browser';
import { ThemeDeckSession, type DeckOptions, type PreparedPiece } from './engine/session';

const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const ui = {
  drop: $('drop'),
  input: $<HTMLInputElement>('file-input'),
  pdfRow: $('pdf-status'),
  xlsxRow: $('xlsx-status'),
  optionsCard: $('options-card'),
  downloadCard: $('download-card'),
  theme: $<HTMLSelectElement>('theme'),
  store: $<HTMLSelectElement>('store'),
  showQty: $<HTMLInputElement>('show-qty'),
  summary: $('summary'),
  preview: $('preview'),
  btnOne: $<HTMLButtonElement>('btn-one'),
  btnAll: $<HTMLButtonElement>('btn-all'),
  status: $('status'),
};

// ---------------------------------------------------------------- session (libraries load on first use)

let sessionPromise: Promise<ThemeDeckSession> | null = null;
function getSession(): Promise<ThemeDeckSession> {
  sessionPromise ??= (async () => {
    const [pdfjs, excel, pptx] = await Promise.all([import('pdfjs-dist'), import('exceljs'), import('pptxgenjs')]);
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const ExcelJS = (excel as any).default ?? excel;
    const PptxGenJS = (pptx as any).default ?? pptx;
    return new ThemeDeckSession({ pdfjs, ExcelJS, PptxGenJS }, browserGfx);
  })();
  return sessionPromise;
}

/** Run session work one job at a time (pdf.js pages are shared). */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}

// ---------------------------------------------------------------- small helpers

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function setStatus(text: string, kind: '' | 'ok' | 'error' = '') {
  ui.status.textContent = text;
  ui.status.className = `status ${kind}`;
}

function setFile(row: HTMLElement, state: 'waiting' | 'working' | 'ok' | 'error', name: string, detail: string) {
  row.className = `file ${state}`;
  row.querySelector('.name')!.textContent = name;
  row.querySelector('.state')!.textContent = detail;
}

let busy = false;
function setBusy(on: boolean) {
  busy = on;
  ui.btnOne.disabled = on || !ui.theme.value;
  ui.btnAll.disabled = on || !ui.theme.value;
}

function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const options = (): DeckOptions => ({ store: ui.store.value || null, showQty: ui.showQty.checked });

// ---------------------------------------------------------------- loading files

async function loadPdf(file: File) {
  setFile(ui.pdfRow, 'working', file.name, 'Reading…');
  try {
    const s = await getSession();
    const bytes = new Uint8Array(await file.arrayBuffer());
    await serial(() => s.loadPdf(bytes, (m) => setFile(ui.pdfRow, 'working', file.name, m)));
    setFile(ui.pdfRow, 'ok', file.name, `${s.cards.length} product cards on ${s.pages} pages`);
  } catch (e) {
    setFile(ui.pdfRow, 'error', file.name, errMsg(e));
  }
}

async function loadExcel(file: File) {
  setFile(ui.xlsxRow, 'working', file.name, 'Reading…');
  try {
    const s = await getSession();
    await serial(async () => s.loadExcel(await file.arrayBuffer()));
    const t = s.table!;
    setFile(ui.xlsxRow, 'ok', file.name, `${t.rows.length} SKUs · stores ${t.stores.join(', ') || 'none found'}`);
  } catch (e) {
    setFile(ui.xlsxRow, 'error', file.name, errMsg(e));
  }
}

async function handleFiles(files: Iterable<File>) {
  const list = [...files];
  const jobs: Promise<void>[] = [];
  for (const f of list) {
    const n = f.name.toLowerCase();
    if (n.endsWith('.pdf') || f.type === 'application/pdf') jobs.push(loadPdf(f));
    else if (n.endsWith('.xlsx') || n.endsWith('.xlsm')) jobs.push(loadExcel(f));
    else if (n.endsWith('.xls')) setStatus(`"${f.name}" is an old .xls file. Open it in Excel and save it as .xlsx first.`, 'error');
    else setStatus(`"${f.name}" is not a PDF or an Excel (.xlsx) file.`, 'error');
  }
  if (!jobs.length) return;
  setStatus('');
  await Promise.all(jobs);
  await afterLoad();
}

async function afterLoad() {
  const s = await getSession();
  const ready = s.ready;
  ui.optionsCard.dataset.disabled = String(!ready);
  ui.downloadCard.dataset.disabled = String(!ready);
  for (const el of [ui.theme, ui.store, ui.showQty]) el.disabled = !ready;
  if (!ready) {
    setBusy(false);
    return;
  }
  const keepTheme = ui.theme.value;
  const keepStore = ui.store.value;
  const themes = s.themes();
  ui.theme.replaceChildren(
    ...themes.map(
      (t) => new Option(`${t.key} — ${t.total} piece${t.total === 1 ? '' : 's'}${t.missing ? ` (${t.missing} not in the PDF)` : ''}`, t.key),
    ),
  );
  // Keep the current choice; otherwise start on the first theme that has pieces in the PDF.
  ui.theme.value = themes.some((t) => t.key === keepTheme) ? keepTheme : (themes.find((t) => t.found > 0) ?? themes[0])?.key ?? '';
  ui.store.replaceChildren(new Option('All stores', ''), ...s.stores().map((st) => new Option(st, st)));
  if ([...ui.store.options].some((o) => o.value === keepStore)) ui.store.value = keepStore;
  setBusy(false);
  await refreshPreview();
}

// ---------------------------------------------------------------- preview

let urls: string[] = [];
let previewRun = 0;

function renderPreview(prepared: PreparedPiece[]) {
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls = [];
  ui.preview.replaceChildren(
    ...prepared.map((x) => {
      const fig = document.createElement('figure');
      fig.className = 'piece';
      const img = document.createElement('img');
      const url = URL.createObjectURL(new Blob([x.tile as BlobPart], { type: 'image/jpeg' }));
      urls.push(url);
      img.src = url;
      img.alt = x.name;
      img.title = x.pdfColour ? `${x.name} (Excel colour: ${x.piece.sku.colourDesc})` : x.name;
      fig.append(img);
      const badge =
        x.status === 'excel' ? ['Excel picture', ''] : x.status === 'none' ? ['No picture', ''] : x.status === 'drawing' ? ['Line drawing', 'info'] : null;
      if (badge) {
        const b = document.createElement('span');
        b.className = `badge ${badge[1]}`;
        b.textContent = badge[0];
        fig.append(b);
      }
      return fig;
    }),
  );
}

async function refreshPreview() {
  const s = await getSession();
  if (!s.ready || !ui.theme.value) return;
  const run = ++previewRun;
  const theme = ui.theme.value;
  const opts = options();
  setBusy(true);
  setStatus('Preparing pictures…');
  try {
    const prepared = await serial(() =>
      s.prepare(theme, opts, (m) => {
        if (run === previewRun) setStatus(`${m}…`);
      }),
    );
    if (run !== previewRun) return;
    renderPreview(prepared);
    ui.summary.textContent = prepared.length
      ? s.summary(prepared)
      : `No pieces of ${theme} have stock in store ${opts.store}.`;
    setStatus('');
  } catch (e) {
    if (run === previewRun) {
      renderPreview([]);
      ui.summary.textContent = '';
      setStatus(errMsg(e), 'error');
    }
  } finally {
    if (run === previewRun) setBusy(false);
  }
}

// ---------------------------------------------------------------- downloads

async function downloadOne() {
  const s = await getSession();
  setBusy(true);
  try {
    const r = await serial(() => s.buildDeck(ui.theme.value, options(), (m) => setStatus(`${m}…`)));
    saveFile(new Blob([r.bytes as BlobPart], { type: PPTX_MIME }), r.fileName);
    setStatus(`Downloaded "${r.fileName}".`, 'ok');
  } catch (e) {
    setStatus(errMsg(e), 'error');
  } finally {
    setBusy(false);
  }
}

async function downloadAll() {
  const s = await getSession();
  setBusy(true);
  try {
    const zip = new JSZip();
    const skipped: string[] = [];
    const themes = s.themes();
    let i = 0;
    for (const t of themes) {
      i += 1;
      try {
        const r = await serial(() => s.buildDeck(t.key, options(), (m) => setStatus(`Theme ${i} of ${themes.length}: ${m}…`)));
        zip.file(r.fileName, r.bytes, { compression: 'STORE' });
      } catch {
        skipped.push(t.key);
      }
    }
    if (skipped.length === themes.length) throw new Error('No theme has pieces for this selection.');
    const store = options().store;
    const name = `Theme decks${store ? ` - ${store}` : ''}.zip`;
    saveFile(await zip.generateAsync({ type: 'blob' }), name);
    setStatus(`Downloaded "${name}"${skipped.length ? `. Skipped (no pieces): ${skipped.join(', ')}` : ''}.`, 'ok');
  } catch (e) {
    setStatus(errMsg(e), 'error');
  } finally {
    setBusy(false);
  }
}

// ---------------------------------------------------------------- events

ui.input.addEventListener('change', () => {
  if (ui.input.files?.length) void handleFiles(ui.input.files);
  ui.input.value = '';
});
for (const type of ['dragenter', 'dragover'] as const) {
  ui.drop.addEventListener(type, (e) => {
    e.preventDefault();
    ui.drop.classList.add('over');
  });
}
for (const type of ['dragleave', 'drop'] as const) {
  ui.drop.addEventListener(type, () => ui.drop.classList.remove('over'));
}
ui.drop.addEventListener('drop', (e) => {
  e.preventDefault();
  e.stopPropagation(); // the window handler below would load the files a second time
  if (e.dataTransfer?.files.length) void handleFiles(e.dataTransfer.files);
});
// Dropping a file anywhere else on the page should not open it in the browser.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  if (e.dataTransfer?.files.length) void handleFiles(e.dataTransfer.files);
});

ui.theme.addEventListener('change', () => void refreshPreview());
ui.store.addEventListener('change', () => void refreshPreview());
ui.showQty.addEventListener('change', () => void refreshPreview());
ui.btnOne.addEventListener('click', () => !busy && void downloadOne());
ui.btnAll.addEventListener('click', () => !busy && void downloadAll());

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => undefined);
}

// Test hook for local development only.
if (import.meta.env.DEV) (window as any).__themeDeck = { getSession, handleFiles };
