# Spreads

**Spreads** is a local-first infinite whiteboard built for studying textbooks, lecture slides, and PDFs spatially.

Reading long PDFs in a linear vertical viewer makes it hard to see how chapters connect or find room to work through problems by hand. **Spreads** treats your screen like an open drafting desk: drop in a PDF, break it into titled chapter sheets with built-in handwriting margins beside every page, and annotate freely with a drawing tablet stylus, diagramming shapes, sticky notes, and arrows.

Everything is stored locally in your browser (IndexedDB) with zero account setup required, offline support, and full `.spreads.json` backup/restore—architected cleanly behind a repository layer ready for future cloud sync (e.g., Supabase).

---

## Features

### Home Studio & Live Desk Previews
- **Featured Desk Spotlight:** Pick up right where you left off with a live miniature canvas preview of your most recent desk and its chapter index.
- **Visual Desk Library:** Browse, search, filter (*All*, *With books*, *Blank & notes*), rename, back up, and delete study desks with auto-fitted miniature previews of chapters, PDF pages, strokes, shapes, and notes.
- **Drop-to-Start:** Drag and drop any `.pdf` directly onto the Home Page to create a new desk named after the book and immediately split its chapters.

### Smart PDF Breakdown & Chapter Sheets
- **Automatic Bookmarks & Contents Scanning:** Extracts embedded PDF bookmarks automatically, or scans early pages for a **Contents / Table of Contents / Daftar Isi / 차례 / 목차** page.
- **Multi-Language Contents OCR (`tesseract.js`):** Upload or paste (`Ctrl+V`) a screenshot of a Table of Contents—or run OCR directly on scanned PDF pages—with support for **Korean + English (`한국어`)**, **English**, **Japanese + English (`日本語`)**, **Chinese + English (`中文`)**, and **Indonesian + English**.
- **Live PDF Page Offset & Layout Controls:** Adjust the offset between printed book page numbers and PDF pages (`- / +`), toggle sub-sections, choose pages per row, margin width, and stacked vs. side-by-side chapter flow.
- **Viewport-Culled PDF Rendering:** Lazily renders only visible pages with an LRU resolution cache so large textbooks stay smooth and light on memory.

### Drawing-Tablet Handwriting & Excalidraw-Style Diagramming
- **Real-Time Pressure-Sensitive Ink:** Dedicated live-ink overlay canvas with a C¹ quadratic-spline nib-envelope engine for smooth, rounded, pressure-sensitive pen strokes (6 presets from `0.8` hairline to `6.5` heavy + continuous `0.5`–`10.0` slider), plus a **Pen only** mode so your stylus writes while mouse/touch pans.
- **Multiply Highlighter & Stroke Eraser:** Translucent multiply-blend highlighter in 5 sizes and an eraser that cleanly removes strokes, shapes, lines, and arrows.
- **Shapes, Floating Text & Sticky Notes:** Rectangles (`R`), Diamonds (`D`), Ellipses (`O`), Arrows (`A`), Straight Lines (`L`), Floating Text (`T`), and Sticky Notes (`N`) with stroke/fill/text color controls and `Shift` snapping.
- **Select, Lasso (`S`) & Marquee Box-Select (`V`):** Click to move, resize via corner/endpoint handles, double-click shapes to add centered labels, circle handwriting with the freeform **Lasso** to **recolor ink or scale (`−` / `+`)**, or drag a marquee box to move, duplicate (`Ctrl+D`), or delete (`Delete`) multiple items together.

### Export, Phone Review Mode & Read-Only Sharing (v2.0)
- **Export Annotated PDF & Chapter PNG (`pdf-lib`):** Export original PDF textbook pages with handwriting and highlights flattened cleanly on top (preserving crisp original PDF text), export full chapter study sheets with all side-margin notes as PDF, or download a high-resolution `.png`.
- **Phone Review Mode & Mobile Dock:** Dedicated thumb-friendly bottom dock on mobile plus a distraction-free **Read / Review Mode** that locks out accidental scribbles and lets you step smoothly chapter-by-chapter (`Prev` / `Next`).
- **Shareable Read-Only Links:** Publish any synced desk as a public `?share=<token>` link via Supabase so friends can explore your chapters, PDFs, and margin notes without signing in—and save an editable local copy in one click.
- **Google OAuth & Live Realtime Sync (Supabase):** Local-first IndexedDB storage paired with background sync, live Realtime Phone ↔ Laptop updates, and on-demand PDF syncing.

---

## Getting Started

### Prerequisites
- Node.js 18+

### Run Locally
```bash
npm install
npm run dev
```

### Build for Production
```bash
npm run build
npm run preview
```

### Optional: Enable Google OAuth & Cloud Sync (Supabase)
Spreads runs 100% locally in IndexedDB by default. To sync desks and PDFs across your laptop and phone:
1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in Supabase and run [`supabase/schema.sql`](./supabase/schema.sql) (creates the RLS-protected `boards` table and private `pdfs` storage bucket).
3. Go to **Authentication → Providers → Google**, enable it with your Google OAuth Client ID & Secret, and add your app URL (e.g. `http://localhost:5173`) under **Authentication → URL Configuration → Redirect URLs**.
4. Copy `.env.example` to `.env` and fill in `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and optionally `VITE_GOOGLE_CLIENT_ID` (so Google Sign-In displays your own domain instead of `*.supabase.co`), then restart `npm run dev`.

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `V` | Select & marquee box-select |
| `S` | Freeform lasso select (recolor & scale ink) |
| `H` / Hold `Space` | Pan desk |
| `R` / `D` / `O` | Rectangle / Diamond / Ellipse (`Shift` for equal sides) |
| `A` / `L` | Arrow / Straight line (`Shift` for 45° snap) |
| `P` / `M` / `E` | Pen / Highlighter / Eraser |
| `T` / `N` | Floating text / Sticky note |
| `Delete` / `Backspace` | Delete selected item(s) |
| `Ctrl/Cmd + D` | Duplicate selected item(s) |
| `Ctrl/Cmd + Z` / `Ctrl/Cmd + Y` | Undo / Redo |
| `Ctrl/Cmd + 0` | Fit all content in view |
| `?` | Toggle keyboard shortcuts sheet |

---

## Tech Stack & Architecture
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Zustand, Lucide Icons
- **PDF & OCR:** `pdfjs-dist` (local bundled worker), `tesseract.js` (in-browser WASM OCR)
- **Persistence:** `Dexie.js` (IndexedDB) separating `boards`, `boardContents`, and `pdfBlobs` behind a `StorageRepository` interface (`src/storage/repository.ts`) designed for straightforward Supabase Postgres + Storage sync in v2.
