# K-1 Review Desk (PWA)

Static web app. Coworkers add the K-1 PDFs (or the delivery zip) and the PE template workbook; the review runs in their browser. Nothing is uploaded.

## Files

| File | Purpose |
|---|---|
| `index.html` | The app and PWA shell (built) |
| `manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `icon.svg` | Install metadata |
| `sw.js` | Caches the shell and the three CDN libraries for offline use after first load |
| `core.js` | Parsing and review checks (source) |
| `app.src.html` | UI source |
| `build.py` | `python build.py` rebuilds `index.html` and `artifact.html` from `core.js` and `app.src.html` |
| `artifact.html` | Same app as a fragment for the Claude Artifact tool (no service worker) |

## Host it

Serve the folder over HTTPS (an internal web server, SharePoint site pages, Azure Static Web Apps, or GitHub Pages). Service workers and install prompts do not work from `file://` or plain HTTP. Open the URL in Edge or Chrome and use Install app (address bar) or Add to Home Screen.

The app loads pdf.js, SheetJS and JSZip from cdnjs. If your network blocks cdnjs, download those three files, put them in this folder and change the `<script src>` URLs and the `LIBS` list in `sw.js`.

## What it reads

- K-1 PDFs from the KPMG AMP layout: face boxes by position, Item J, Item L, UBTI and statement text, K-3 pages.
- Workbook sheets: `A100 - Sch K1 Data`, `KP_Capital Activity 2025`, `2024 K-01100`, `2024 K-02991`, `BookTax`, `2024 BookTax`, `PBC_Expense Analysis`, `Allocation Values`.

A different PDF layout or sheet layout can leave fields blank. The Extracted data tab shows what was read.

## Update the app

Edit `core.js` or `app.src.html`, run `python build.py`, bump `CACHE` in `sw.js`, redeploy.
