# Theme Deck

Turns the supplier **"Reference for image" PDF** and the **SKU Excel** into a PowerPoint for one
theme, where every piece is a picture staff can drag around to build outfits.

Everything runs in the browser. The PDF and the Excel are read on the staff member's own
computer and are **never uploaded**, so the site can be hosted for free as static files
(GitHub Pages).

## For staff

1. Open the link and drop the PDF and the Excel on the page (or click to choose them).
2. Pick the theme, and a store if the deck is for one store (only pieces with stock there).
3. Click **Download PowerPoint**, or **Download all themes (.zip)** for one deck per theme.

The deck has:

| Slide | Content |
|---|---|
| 1 | Theme name, collection, number of pieces, a row of model photos |
| 2 | Every piece found in the PDF: model photo + colour code and name + fabric swatch + style + stock per store, one picture per piece |
| 3 | Pieces of the theme that are **not in the PDF** (usually accessories), using the picture from the Excel, marked "Excel picture - check" |

In PowerPoint, drag pieces to build outfits and duplicate the slide to try another mix. Each picture
is named after the piece (Home > Arrange > Selection Pane), e.g. `STYLENAME 002 BLACK TWEED`.

## How pieces are matched

- Excel `Style Name` + `Colour code` = PDF style name + colour code (fallback: `Style DBG` + code).
  Colour **descriptions** are not used: they differ for about a third of the rows
  ("BLACK" in the Excel, "BLACK TWEED" in the PDF).
- The number in front of a theme is ignored ("2 SPRING STORY" and "3 SPRING STORY"
  are the same theme).
- Stock columns are the columns to the right of `Theme` that are not known data columns
  (one per store). Empty columns are left out.

Known limits of the source files:

- The PDF has **one model photo per style**, not per colour, so a colour can show the model in
  another colour. The swatch next to it is always the right one.
- A few styles only have a **line drawing** in the PDF (shown with a "Line drawing" badge).
- Accessories and pieces from other collections are often not in the PDF. They fall back to
  the Excel picture, which is small and not always right, hence slide 3.

## Publish on GitHub Pages (free)

1. Create a **public** repository on GitHub (Pages is free for public repositories; a private
   repository needs a paid plan, and the site is public either way).
2. Push this folder to its `main` branch.
3. In the repository: **Settings > Pages > Build and deployment > Source: GitHub Actions**.
4. Every push to `main` runs the tests, builds, and publishes to
   `https://<account>.github.io/<repository>/`. Send that link to staff; in Edge or Chrome they can
   also use **Install** in the address bar to get a desktop icon.

**Never commit real PDFs, Excels or decks**: they contain prices and quantities and the repository
is public. `.gitignore` already excludes `*.pdf`, `*.xlsx`, `*.pptx` and `samples/`.

## Develop

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests
npm run build        # static site in dist/
```

Tests against real files (kept outside the repository):

```bash
SAMPLES_DIR=/path/to/folder SAMPLE_PDF=reference.pdf SAMPLE_XLSX=skus.xlsx npm test
```

Command-line tools that use the same engine as the page:

```bash
npm run deck -- --pdf ref.pdf --xlsx skus.xlsx --list
npm run deck -- --pdf ref.pdf --xlsx skus.xlsx --theme "MY THEME" --store 1001 --out deck.pptx
npm run inspect -- ref.pdf    # list every product card the parser finds (use this if a new PDF stops matching)
```

### Layout

```
src/main.ts               page logic (file drop, theme/store choice, preview, downloads)
src/engine/excel.ts       reads the SKU sheet (ExcelJS)
src/engine/pdf.ts         finds the product cards, photos and swatches in the PDF (pdf.js)
src/engine/match.ts       matching, theme names, piece order
src/engine/tile.ts        draws one picture per piece (canvas)
src/engine/deck.ts        writes the PowerPoint (PptxGenJS)
src/engine/session.ts     ties it together, caches pictures between themes
scripts/                  command-line tools and their Node setup
```

The PDF parser expects the supplier's JasperReports layout: cards on a 190 × 252 pt grid, each
starting with `<13-digit Style DBG> <STYLE NAME> Art. …`, with colour rows `<3-digit code> <NAME>`
and the swatch right below. If the supplier changes that layout, `npm run inspect` shows what the
parser still finds, and `cardsFromLayout` in `src/engine/pdf.ts` is the place to adjust.
