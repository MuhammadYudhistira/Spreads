import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  CHAPTER_PALETTE,
  type ChapterDraft,
  type ChapterFrame,
  type PdfPageNode,
} from '../types/board';
import { storageRepo } from '../storage/indexedDbRepo';
import { downloadPdfFromCloudDetailed } from '../storage/cloudSync';
import { createId } from '../utils/geometry';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PageSize {
  width: number;
  height: number;
}

export interface TocEntry {
  title: string;
  printedPage: number;
  isSubSection: boolean;
}

export interface DetectedTocResult {
  tocPages: number[];
  entries: TocEntry[];
  pageOffset: number;
  confidence: 'high' | 'medium' | 'low';
}

export interface InspectedPdf {
  fileName: string;
  pageCount: number;
  buffer: ArrayBuffer;
  pageSizes: PageSize[];
  detectedChapters: ChapterDraft[];
  chapterSource: 'bookmarks' | 'contents' | 'none';
  tocDetection: DetectedTocResult | null;
}

export interface SpreadLayoutOptions {
  /** Number of PDF pages per row inside a chapter frame */
  pagesPerRow: number;
  /** Extra blank whiteboard space to the right of pages inside each chapter for notes/handwriting */
  noteMarginRight: number;
  /** Extra blank whiteboard space below pages inside each chapter */
  noteMarginBottom: number;
  /** Arrange chapters vertically or horizontally */
  chapterFlow: 'vertical' | 'horizontal';
}

const TARGET_PAGE_WIDTH = 560; // comfortable world-unit width per PDF page
const THUMB_SCALE = 0.45;
const MAX_CACHED_RENDERS = 96;
const MAX_CONCURRENT_RENDERS = 2;

type RenderableImage = HTMLCanvasElement | ImageBitmap;

export type PdfLoadStatus =
  | 'idle'
  | 'loading'
  | 'downloading'
  | 'ready'
  | 'missing_auth'
  | 'missing_cloud'
  | 'offline'
  | 'error';

const pdfDocCache = new Map<string, Promise<PDFDocumentProxy | null>>();
const pdfStatusMap = new Map<string, PdfLoadStatus>();
const pdfStatusListeners = new Set<() => void>();

function isFailedPdfStatus(status: PdfLoadStatus): boolean {
  return (
    status === 'missing_auth' ||
    status === 'missing_cloud' ||
    status === 'offline' ||
    status === 'error'
  );
}

function setPdfLoadStatus(pdfId: string, status: PdfLoadStatus): void {
  if (pdfStatusMap.get(pdfId) === status) return;
  pdfStatusMap.set(pdfId, status);
  for (const listener of pdfStatusListeners) {
    listener();
  }
  onAnyRenderComplete?.();
}

export function getPdfLoadStatus(pdfId: string): PdfLoadStatus {
  return pdfStatusMap.get(pdfId) ?? 'idle';
}

export function subscribePdfStatus(listener: () => void): () => void {
  pdfStatusListeners.add(listener);
  return () => {
    pdfStatusListeners.delete(listener);
  };
}

/**
 * Clears failed PDF load states (e.g. after signing in or reconnecting)
 * so visible pages immediately retry loading without a browser refresh.
 */
export function resetFailedPdfLoads(pdfId?: string): void {
  let changed = false;
  if (pdfId) {
    const st = pdfStatusMap.get(pdfId);
    if (st && st !== 'ready') {
      pdfStatusMap.delete(pdfId);
      pdfDocCache.delete(pdfId);
      changed = true;
    }
  } else {
    for (const [id, st] of Array.from(pdfStatusMap.entries())) {
      if (isFailedPdfStatus(st)) {
        pdfStatusMap.delete(id);
        pdfDocCache.delete(id);
        changed = true;
      }
    }
  }
  if (changed) {
    for (const listener of pdfStatusListeners) {
      listener();
    }
    onAnyRenderComplete?.();
  }
}

/**
 * Clears all in-memory PDF documents, rendered page bitmaps, and status caches
 * (called on sign-out or account switch so previous account data never lingers).
 */
export function clearAllPdfCaches(): void {
  for (const docPromise of pdfDocCache.values()) {
    void docPromise.then((doc) => doc?.destroy()).catch(() => {});
  }
  pdfDocCache.clear();
  for (const entry of renderCache.values()) {
    if ('close' in entry.image && typeof entry.image.close === 'function') {
      entry.image.close();
    }
  }
  renderCache.clear();
  inFlightRenders.clear();
  pendingQueue = [];
  hydratedThumbs.clear();
  savedThumbs.clear();
  pdfStatusMap.clear();
  for (const listener of pdfStatusListeners) {
    listener();
  }
}

interface CachedRender {
  image: RenderableImage;
  scale: number;
  lastUsed: number;
}

const renderCache = new Map<string, CachedRender>();
const inFlightRenders = new Map<string, Promise<RenderableImage | null>>();
const hydratedThumbs = new Set<string>();
const savedThumbs = new Set<string>();

export interface VisiblePageRequest {
  pdfId: string;
  pageNumber: number;
  worldWidth: number;
  targetScale: number;
  /** Lower distance = closer to viewport center = rendered first */
  distanceToCenter: number;
}

interface QueuedRenderJob {
  key: string;
  pdfId: string;
  pageNumber: number;
  worldWidth: number;
  renderScale: number;
  priority: number; // lower = higher priority
  isPreview: boolean;
}

let activeRenderCount = 0;
let pendingQueue: QueuedRenderJob[] = [];
let onAnyRenderComplete: (() => void) | null = null;
let sharedOwnerIdContext: string | null = null;

export function setActiveSharedOwnerId(ownerId: string | null): void {
  if (sharedOwnerIdContext !== ownerId) {
    sharedOwnerIdContext = ownerId;
  }
}

export function quantizeRenderScale(zoom: number, dpr: number): number {
  const desired = zoom * Math.min(dpr, 2);
  if (desired <= 0.48) return THUMB_SCALE;
  if (desired <= 0.85) return 0.85;
  if (desired <= 1.35) return 1.3;
  if (desired <= 1.9) return 1.8;
  return 2.2;
}

export function registerPdfBuffer(pdfId: string, buffer: ArrayBuffer): void {
  // Allow replacing any failed or stale entry (e.g. when relinking a missing PDF)
  pdfDocCache.delete(pdfId);
  setPdfLoadStatus(pdfId, 'loading');
  const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
  pdfDocCache.set(
    pdfId,
    loadingTask.promise
      .then((doc) => {
        setPdfLoadStatus(pdfId, 'ready');
        return doc;
      })
      .catch((err) => {
        console.error('Failed to parse PDF buffer:', err);
        pdfDocCache.delete(pdfId);
        setPdfLoadStatus(pdfId, 'error');
        return null;
      })
  );
}

export async function getPdfDocument(pdfId: string): Promise<PDFDocumentProxy | null> {
  const existing = pdfDocCache.get(pdfId);
  if (existing) return existing;

  const currentStatus = pdfStatusMap.get(pdfId);
  if (currentStatus && isFailedPdfStatus(currentStatus)) {
    return null;
  }

  setPdfLoadStatus(pdfId, 'loading');

  const promise = (async () => {
    let blob = sharedOwnerIdContext ? null : await storageRepo.getPdfBlob(pdfId);
    if (!blob) {
      // Lazy cloud fallback: fetch from owner's Storage folder (self or shared desk owner)
      setPdfLoadStatus(pdfId, 'downloading');
      const result = await downloadPdfFromCloudDetailed(
        pdfId,
        'synced',
        sharedOwnerIdContext
      );
      if (!result.buffer) {
        pdfDocCache.delete(pdfId);
        if (result.reason === 'unauthenticated') {
          setPdfLoadStatus(pdfId, 'missing_auth');
        } else if (result.reason === 'offline') {
          setPdfLoadStatus(pdfId, 'offline');
        } else if (
          result.reason === 'not_found' ||
          result.reason === 'unconfigured'
        ) {
          setPdfLoadStatus(pdfId, 'missing_cloud');
        } else {
          setPdfLoadStatus(pdfId, 'error');
        }
        return null;
      }
      blob = result.buffer;
    }

    setPdfLoadStatus(pdfId, 'loading');
    // Pass Uint8Array directly without duplicating a 50MB ArrayBuffer in memory
    const task = pdfjsLib.getDocument({ data: new Uint8Array(blob) });
    const doc = await task.promise;
    setPdfLoadStatus(pdfId, 'ready');
    return doc;
  })().catch((err) => {
    console.error('Failed to load PDF from storage:', err);
    pdfDocCache.delete(pdfId);
    setPdfLoadStatus(pdfId, 'error');
    return null;
  });

  pdfDocCache.set(pdfId, promise);
  return promise;
}

/**
 * Starts parsing PDF(s) in the background worker before the user even enters the desk
 * (e.g., on desk card hover or right when opening a board).
 */
export function prewarmPdfDocuments(pdfIds: string[]): void {
  for (const id of pdfIds) {
    if (!pdfDocCache.has(id)) {
      void getPdfDocument(id);
    }
  }
}

export function getCachedPageCanvas(
  pdfId: string,
  pageNumber: number,
  preferredScale: number
): RenderableImage | null {
  const exactKey = `${pdfId}:${pageNumber}:${preferredScale}`;
  const exact = renderCache.get(exactKey);
  if (exact) {
    exact.lastUsed = Date.now();
    return exact.image;
  }

  // Fallback to any already-rendered resolution for this page to avoid blank flashes
  let best: CachedRender | null = null;
  const prefix = `${pdfId}:${pageNumber}:`;
  for (const [key, entry] of renderCache.entries()) {
    if (key.startsWith(prefix)) {
      if (
        !best ||
        Math.abs(entry.scale - preferredScale) < Math.abs(best.scale - preferredScale)
      ) {
        best = entry;
      }
    }
  }
  if (best) {
    best.lastUsed = Date.now();
    return best.image;
  }
  return null;
}

function hasExactCachedRender(
  pdfId: string,
  pageNumber: number,
  scale: number
): boolean {
  return renderCache.has(`${pdfId}:${pageNumber}:${scale}`);
}

function hasAnyCachedRender(pdfId: string, pageNumber: number): boolean {
  const prefix = `${pdfId}:${pageNumber}:`;
  for (const key of renderCache.keys()) {
    if (key.startsWith(prefix)) return true;
  }
  return false;
}

function evictRenderCacheIfNeeded(): void {
  if (renderCache.size <= MAX_CACHED_RENDERS) return;
  const entries = Array.from(renderCache.entries()).sort(
    (a, b) => a[1].lastUsed - b[1].lastUsed
  );
  const toRemove = entries.length - MAX_CACHED_RENDERS;
  for (let i = 0; i < toRemove; i++) {
    const [key, entry] = entries[i];
    if ('close' in entry.image && typeof entry.image.close === 'function') {
      entry.image.close();
    }
    renderCache.delete(key);
  }
}

function persistThumbnailAsync(
  pdfId: string,
  pageNumber: number,
  sourceCanvas: HTMLCanvasElement
): void {
  const thumbKey = `${pdfId}:${pageNumber}`;
  if (savedThumbs.has(thumbKey)) return;
  savedThumbs.add(thumbKey);

  // Downscale to crisp ~260px-wide JPEG (~15KB) for near-instant future opens
  const targetW = Math.min(sourceCanvas.width, 280);
  const ratio = targetW / Math.max(1, sourceCanvas.width);
  const targetH = Math.max(1, Math.round(sourceCanvas.height * ratio));

  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = targetW;
  thumbCanvas.height = targetH;
  const tctx = thumbCanvas.getContext('2d');
  if (!tctx) return;
  tctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);

  thumbCanvas.toBlob(
    (blob) => {
      if (blob) {
        void storageRepo.savePageThumbnail(pdfId, pageNumber, blob);
      }
    },
    'image/jpeg',
    0.78
  );
}

function tryHydrateThumbnail(pdfId: string, pageNumber: number): void {
  const thumbKey = `${pdfId}:${pageNumber}`;
  if (hydratedThumbs.has(thumbKey)) return;
  hydratedThumbs.add(thumbKey);

  void storageRepo
    .getPageThumbnail(pdfId, pageNumber)
    .then(async (blob) => {
      if (!blob) return;
      savedThumbs.add(thumbKey);
      const cacheKey = `${pdfId}:${pageNumber}:${THUMB_SCALE}`;
      if (renderCache.has(cacheKey)) return;

      const bitmap = await createImageBitmap(blob);
      renderCache.set(cacheKey, {
        image: bitmap,
        scale: THUMB_SCALE,
        lastUsed: Date.now(),
      });
      evictRenderCacheIfNeeded();
      onAnyRenderComplete?.();
    })
    .catch(() => {
      // Ignore thumbnail decode issues; pdf.js render will fill it in
    });
}

async function executeRenderJob(job: QueuedRenderJob): Promise<RenderableImage | null> {
  const cached = renderCache.get(job.key);
  if (cached) {
    cached.lastUsed = Date.now();
    return cached.image;
  }

  const pending = inFlightRenders.get(job.key);
  if (pending) return pending;

  const promise = (async () => {
    const doc = await getPdfDocument(job.pdfId);
    if (!doc) return null;
    if (job.pageNumber < 1 || job.pageNumber > doc.numPages) return null;

    const page = await doc.getPage(job.pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });
    const scaleToWorld = job.worldWidth / baseViewport.width;
    const viewport = page.getViewport({ scale: scaleToWorld * job.renderScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
    }).promise;

    renderCache.set(job.key, {
      image: canvas,
      scale: job.renderScale,
      lastUsed: Date.now(),
    });
    evictRenderCacheIfNeeded();

    // Save persistent lightweight thumbnail for instant loading on future visits
    persistThumbnailAsync(job.pdfId, job.pageNumber, canvas);
    return canvas;
  })()
    .catch((err) => {
      console.error(`Failed to render PDF page ${job.pageNumber}:`, err);
      return null;
    })
    .finally(() => {
      inFlightRenders.delete(job.key);
    });

  inFlightRenders.set(job.key, promise);
  return promise;
}

function pumpRenderQueue(): void {
  while (activeRenderCount < MAX_CONCURRENT_RENDERS && pendingQueue.length > 0) {
    const nextJob = pendingQueue.shift();
    if (!nextJob) break;
    if (renderCache.has(nextJob.key) || inFlightRenders.has(nextJob.key)) {
      continue;
    }

    activeRenderCount++;
    void executeRenderJob(nextJob)
      .then((rendered) => {
        if (rendered) {
          onAnyRenderComplete?.();
        }
      })
      .finally(() => {
        activeRenderCount--;
        pumpRenderQueue();
      });
  }
}

/**
 * Replaces the pending render queue with ONLY currently visible pages,
 * prioritizing:
 * 1) Instant persistent IndexedDB thumbnails
 * 2) Fast low-res previews for blank pages closest to viewport center
 * 3) Crisp target-resolution upgrades closest to viewport center
 */
export function syncVisiblePagesForRender(
  visiblePages: VisiblePageRequest[],
  onReady: () => void
): void {
  onAnyRenderComplete = onReady;

  const jobs: QueuedRenderJob[] = [];

  for (const req of visiblePages) {
    const pdfStatus = getPdfLoadStatus(req.pdfId);
    if (isFailedPdfStatus(pdfStatus)) {
      // Never spin in a render loop for a PDF that is missing/unauthenticated/offline
      continue;
    }

    const hasAny = hasAnyCachedRender(req.pdfId, req.pageNumber);
    if (!hasAny) {
      // Immediately check IndexedDB thumbnail cache (<15ms on return visits!)
      tryHydrateThumbnail(req.pdfId, req.pageNumber);
    }

    // Stage 1: If completely blank and target is high-res, render fast 0.45x preview first
    if (!hasAny && req.targetScale > THUMB_SCALE) {
      const previewKey = `${req.pdfId}:${req.pageNumber}:${THUMB_SCALE}`;
      if (!inFlightRenders.has(previewKey)) {
        jobs.push({
          key: previewKey,
          pdfId: req.pdfId,
          pageNumber: req.pageNumber,
          worldWidth: req.worldWidth,
          renderScale: THUMB_SCALE,
          priority: req.distanceToCenter, // Stage 1 always beats Stage 2
          isPreview: true,
        });
      }
    }

    // Stage 2: Crisp target-resolution render
    if (!hasExactCachedRender(req.pdfId, req.pageNumber, req.targetScale)) {
      const fullKey = `${req.pdfId}:${req.pageNumber}:${req.targetScale}`;
      if (!inFlightRenders.has(fullKey)) {
        jobs.push({
          key: fullKey,
          pdfId: req.pdfId,
          pageNumber: req.pageNumber,
          worldWidth: req.worldWidth,
          renderScale: req.targetScale,
          // Offset Stage 2 priority so all blank visible pages get fast previews first
          priority: 100000 + req.distanceToCenter,
          isPreview: false,
        });
      }
    }
  }

  jobs.sort((a, b) => a.priority - b.priority);
  pendingQueue = jobs;
  pumpRenderQueue();
}

async function resolveOutlinePageNumber(
  doc: PDFDocumentProxy,
  dest: string | unknown[] | null | undefined
): Promise<number | null> {
  if (!dest) return null;
  try {
    const resolved =
      typeof dest === 'string' ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const ref = resolved[0];
    if (typeof ref === 'number') {
      return ref + 1;
    }
    if (ref && typeof ref === 'object') {
      const idx = await doc.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
      return idx + 1;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildAutoChunkChapters(
  pageCount: number,
  pagesPerChapter: number
): ChapterDraft[] {
  const step = Math.max(1, Math.floor(pagesPerChapter));
  const drafts: ChapterDraft[] = [];
  let idx = 0;
  for (let start = 1; start <= pageCount; start += step) {
    const end = Math.min(pageCount, start + step - 1);
    drafts.push({
      id: createId(),
      title: `Chapter ${idx + 1}`,
      startPage: start,
      endPage: end,
      color: CHAPTER_PALETTE[idx % CHAPTER_PALETTE.length],
    });
    idx++;
  }
  return drafts;
}

/**
 * Reconstructs visual reading lines from a PDF page's text content items.
 */
async function extractPageLines(
  doc: PDFDocumentProxy,
  pageNumber: number
): Promise<string[]> {
  if (pageNumber < 1 || pageNumber > doc.numPages) return [];
  const page = await doc.getPage(pageNumber);
  const textContent = await page.getTextContent();

  interface PositionedText {
    x: number;
    y: number;
    str: string;
    width: number;
  }

  const items: PositionedText[] = [];
  for (const raw of textContent.items) {
    if (!('str' in raw)) continue;
    const str = raw.str;
    if (!str || !str.trim()) continue;
    const transform = raw.transform as number[];
    items.push({
      x: transform[4] ?? 0,
      y: transform[5] ?? 0,
      str,
      width: raw.width ?? 0,
    });
  }

  if (items.length === 0) return [];

  // Sort top-to-bottom (higher Y first in PDF coordinates), then left-to-right
  items.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 4.5) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: PositionedText[][] = [];
  for (const item of items) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(lastRow[0].y - item.y) <= 4.5) {
      lastRow.push(item);
    } else {
      rows.push([item]);
    }
  }

  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    let line = '';
    for (let i = 0; i < row.length; i++) {
      const curr = row[i];
      if (i > 0) {
        const prev = row[i - 1];
        const gap = curr.x - (prev.x + prev.width);
        if (gap > 2 && !line.endsWith(' ') && !curr.str.startsWith(' ')) {
          line += ' ';
        }
      }
      line += curr.str;
    }
    return line.replace(/\s+/g, ' ').trim();
  });
}

const TOC_HEADER_RE =
  /^(?:brief\s+contents|table\s+of\s+contents|contents|daftar\s+isi|차례|목차|目次)\b/i;

const SUBSECTION_RE = /^\s*(?:\d+\.\d+|[A-Z]\.\d+)\b/;
const TOP_CHAPTER_RE =
  /^\s*(?:chapter|chap\.?|unit|part|section|module|lesson|bab|bagian|\d+\s*과|제\s*\d+\s*과|\d+\s*장)/i;

function parseLineAsTocEntry(
  line: string,
  maxPage: number
): TocEntry | null {
  // Strip common dot/dash/underscore leaders before trailing page number
  const cleaned = line
    .replace(/[·•.…_\-]{3,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length < 4 || cleaned.length > 140) return null;

  // Match "<title> <arabicPageNumber>"
  const match = cleaned.match(/^(.+?)\s+(\d{1,4})$/);
  if (!match) return null;

  let title = match[1]
    .replace(/[·•.…_\-:,\s]+$/g, '')
    .trim();
  const printedPage = parseInt(match[2], 10);

  if (!Number.isFinite(printedPage) || printedPage < 1 || printedPage > maxPage) {
    return null;
  }
  if (title.length < 2) return null;
  // Filter out pure numbers or page headers like "Contents 3"
  if (/^\d+$/.test(title) || TOC_HEADER_RE.test(title)) return null;
  if (/^page\s*$/i.test(title)) return null;

  // Avoid mistaking copyright years like "Copyright 2023"
  if (printedPage >= 1900 && printedPage <= 2100 && printedPage > maxPage * 0.9) {
    return null;
  }

  // Clean stray standalone leading dots
  title = title.replace(/^[•·\-–—]\s*/, '').trim();
  if (title.length < 2) return null;

  const isSubSection = SUBSECTION_RE.test(title);
  return { title, printedPage, isSubSection };
}

export function parseEntriesFromTocLines(
  lines: string[],
  maxPage: number
): TocEntry[] {
  const raw: TocEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (TOC_HEADER_RE.test(line)) continue;

    let entry = parseLineAsTocEntry(line, maxPage);

    // Handle 2-line wrapped TOC items (e.g., "Chapter 2" on line 1, "Kinematics ... 24" on line 2)
    if (!entry && i + 1 < lines.length) {
      const looksLikeChapterLead =
        TOP_CHAPTER_RE.test(line) || /^\s*\d{1,2}\.?\s+[A-Za-z]/.test(line);
      if (looksLikeChapterLead && line.length < 60) {
        const merged = parseLineAsTocEntry(`${line} ${lines[i + 1]}`, maxPage);
        if (merged) {
          entry = merged;
          i++;
        }
      }
    }

    if (entry) {
      raw.push(entry);
    }
  }

  // Keep monotonically non-decreasing sequence (discarding stray header/footer numbers)
  const monotonic: TocEntry[] = [];
  for (const item of raw) {
    const last = monotonic[monotonic.length - 1];
    if (!last || item.printedPage >= last.printedPage) {
      monotonic.push(item);
    } else if (
      monotonic.length === 1 &&
      item.printedPage < last.printedPage &&
      last.printedPage > maxPage * 0.5
    ) {
      // First item was likely a bogus large number (e.g. header code); replace it
      monotonic[0] = item;
    }
  }

  return monotonic;
}

function extractKeywords(title: string): string[] {
  const cleaned = title
    .replace(TOP_CHAPTER_RE, '')
    .replace(/^\s*\d+(\.\d+)*\.?\s*/, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');
  return cleaned
    .split(/\s+/)
    .filter(
      (w) =>
        w.length >= 2 &&
        !/^(?:the|and|for|with|from|that|this|into|about|how|what|is|to|in|of|a|an)$/.test(w)
    )
    .slice(0, 4);
}

async function estimatePdfPageOffset(
  doc: PDFDocumentProxy,
  entries: TocEntry[],
  tocLastPage: number
): Promise<{ offset: number; confidence: 'high' | 'medium' | 'low' }> {
  const topEntries = entries.filter((e) => !e.isSubSection);
  const probeList = (topEntries.length >= 2 ? topEntries : entries).slice(0, 3);
  if (probeList.length === 0) return { offset: 0, confidence: 'low' };

  const first = probeList[0];
  const minCandidate = Math.max(1, tocLastPage + 1);
  const maxCandidate = Math.min(doc.numPages, Math.max(tocLastPage + 35, first.printedPage + 40));

  const keywords = extractKeywords(first.title);
  const chapterNumMatch = first.title.match(/(?:chapter|unit|bab)\s+(\d+)/i);
  const candidateOffsets: number[] = [];

  for (let p = minCandidate; p <= maxCandidate; p++) {
    const lines = await extractPageLines(doc, p);
    if (lines.length === 0) continue;
    const topText = lines.slice(0, 12).join(' ').toLowerCase();

    let score = 0;
    if (chapterNumMatch && topText.includes(chapterNumMatch[0].toLowerCase())) {
      score += 2;
    }
    for (const kw of keywords) {
      if (topText.includes(kw)) score += 1;
    }

    // Check if top or bottom line shows the exact printed page number
    const firstLine = lines[0] ?? '';
    const lastLine = lines[lines.length - 1] ?? '';
    const pageStr = String(first.printedPage);
    if (firstLine === pageStr || lastLine === pageStr) {
      score += 1;
    }

    if (score >= 2 || (keywords.length === 1 && score >= 1)) {
      candidateOffsets.push(p - first.printedPage);
    }
  }

  // Verify candidate offset against the second chapter if present
  if (candidateOffsets.length > 0 && probeList.length >= 2) {
    const second = probeList[1];
    const secondKws = extractKeywords(second.title);
    for (const off of candidateOffsets) {
      const checkPage = second.printedPage + off;
      if (checkPage < 1 || checkPage > doc.numPages) continue;
      const lines = await extractPageLines(doc, checkPage);
      const topText = lines.slice(0, 12).join(' ').toLowerCase();
      const matched = secondKws.some((kw) => topText.includes(kw));
      if (matched) {
        return { offset: off, confidence: 'high' };
      }
    }
    return { offset: candidateOffsets[0], confidence: 'medium' };
  }

  if (candidateOffsets.length > 0) {
    return { offset: candidateOffsets[0], confidence: 'medium' };
  }

  // Sensible fallback: chapter 1 must start after the contents page
  if (first.printedPage <= tocLastPage) {
    return {
      offset: Math.max(0, tocLastPage + 1 - first.printedPage),
      confidence: 'low',
    };
  }
  return { offset: 0, confidence: 'low' };
}

export async function scanBufferForContents(
  buffer: ArrayBuffer,
  scanStartPage?: number,
  scanEndPage?: number
): Promise<DetectedTocResult | null> {
  const task = pdfjsLib.getDocument({ data: buffer.slice(0) });
  const doc = await task.promise;
  try {
    return await detectContentsFromDoc(doc, scanStartPage, scanEndPage);
  } finally {
    await doc.destroy();
  }
}

async function detectContentsFromDoc(
  doc: PDFDocumentProxy,
  manualStart?: number,
  manualEnd?: number
): Promise<DetectedTocResult | null> {
  const pageCount = doc.numPages;

  // Manual page range scan requested by user
  if (manualStart && manualEnd) {
    const start = Math.max(1, Math.min(pageCount, manualStart));
    const end = Math.max(start, Math.min(pageCount, manualEnd));
    const allLines: string[] = [];
    const tocPages: number[] = [];
    for (let p = start; p <= end; p++) {
      tocPages.push(p);
      const lines = await extractPageLines(doc, p);
      allLines.push(...lines);
    }
    const entries = parseEntriesFromTocLines(allLines, pageCount);
    if (entries.length === 0) return null;
    const { offset, confidence } = await estimatePdfPageOffset(
      doc,
      entries,
      tocPages[tocPages.length - 1]
    );
    return { tocPages, entries, pageOffset: offset, confidence };
  }

  const maxScan = Math.min(pageCount, 30);
  const pageLinesCache = new Map<number, string[]>();
  const getLines = async (p: number) => {
    let cached = pageLinesCache.get(p);
    if (!cached) {
      cached = await extractPageLines(doc, p);
      pageLinesCache.set(p, cached);
    }
    return cached;
  };

  // Pass 1: Look for explicit "Contents" / "Table of Contents" / "Daftar Isi" header
  let tocStartPage: number | null = null;
  for (let p = 1; p <= maxScan; p++) {
    const lines = await getLines(p);
    const headerSlice = lines.slice(0, 6);
    if (headerSlice.some((l) => TOC_HEADER_RE.test(l))) {
      tocStartPage = p;
      break;
    }
  }

  // Pass 2: Fallback density scan if heading was stylized/image-only
  if (tocStartPage === null) {
    const fallbackLimit = Math.min(pageCount, 18);
    for (let p = 1; p <= fallbackLimit; p++) {
      const lines = await getLines(p);
      const entries = parseEntriesFromTocLines(lines, pageCount);
      if (entries.length >= 4) {
        tocStartPage = p;
        break;
      }
    }
  }

  if (tocStartPage === null) return null;

  // Collect consecutive TOC pages (many textbooks have 2–6 page Contents sections)
  const tocPages: number[] = [];
  const combinedLines: string[] = [];
  const maxTocSpan = Math.min(pageCount, tocStartPage + 7);

  for (let p = tocStartPage; p <= maxTocSpan; p++) {
    const lines = await getLines(p);
    const pageEntries = parseEntriesFromTocLines(lines, pageCount);

    if (p === tocStartPage) {
      tocPages.push(p);
      combinedLines.push(...lines);
      continue;
    }

    // Stop extending if the next page has fewer than 2 TOC entries
    if (pageEntries.length < 2) break;
    // Also stop if the page is mostly long prose paragraphs rather than TOC rows
    const proseLines = lines.filter((l) => l.length > 95 && !/\d+$/.test(l)).length;
    if (proseLines >= 5 && pageEntries.length < 4) break;

    tocPages.push(p);
    combinedLines.push(...lines);
  }

  const entries = parseEntriesFromTocLines(combinedLines, pageCount);
  if (entries.length < 2) return null;

  const { offset, confidence } = await estimatePdfPageOffset(
    doc,
    entries,
    tocPages[tocPages.length - 1]
  );

  return {
    tocPages,
    entries,
    pageOffset: offset,
    confidence,
  };
}

export function buildDraftsFromToc(
  entries: TocEntry[],
  pageOffset: number,
  pageCount: number,
  includeSubSections = false
): ChapterDraft[] {
  const topOnly = entries.filter((e) => !e.isSubSection);
  const chosen =
    !includeSubSections && topOnly.length >= 2 ? topOnly : entries;

  const mapped: Array<{ title: string; startPage: number }> = [];
  for (const item of chosen) {
    const pdfPage = Math.max(1, Math.min(pageCount, item.printedPage + pageOffset));
    if (mapped.length === 0 || mapped[mapped.length - 1].startPage < pdfPage) {
      mapped.push({ title: item.title, startPage: pdfPage });
    }
  }

  if (mapped.length === 0) return [];

  if (mapped[0].startPage > 1) {
    mapped.unshift({ title: 'Front Matter & Contents', startPage: 1 });
  }

  return mapped.map((entry, idx) => {
    const nextStart =
      idx + 1 < mapped.length ? mapped[idx + 1].startPage - 1 : pageCount;
    return {
      id: createId(),
      title: entry.title,
      startPage: entry.startPage,
      endPage: Math.max(entry.startPage, nextStart),
      color: CHAPTER_PALETTE[idx % CHAPTER_PALETTE.length],
    };
  });
}

export async function inspectPdfFile(file: File): Promise<InspectedPdf> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
  const doc = await loadingTask.promise;
  const pageCount = doc.numPages;

  // Compute normalized world page sizes (preserve aspect ratio per page)
  const firstPage = await doc.getPage(1);
  const firstVp = firstPage.getViewport({ scale: 1 });
  const defaultSize: PageSize = {
    width: TARGET_PAGE_WIDTH,
    height: Math.round((firstVp.height / firstVp.width) * TARGET_PAGE_WIDTH),
  };

  const pageSizes: PageSize[] = new Array(pageCount);
  pageSizes[0] = defaultSize;

  // Measure individual pages up to 80 pages (fast); reuse first-page aspect for very large textbooks
  const inspectLimit = Math.min(pageCount, 80);
  const batchSize = 12;
  for (let p = 2; p <= inspectLimit; p += batchSize) {
    const batch: Promise<void>[] = [];
    for (let k = p; k < Math.min(p + batchSize, inspectLimit + 1); k++) {
      batch.push(
        doc.getPage(k).then((pg) => {
          const vp = pg.getViewport({ scale: 1 });
          pageSizes[k - 1] = {
            width: TARGET_PAGE_WIDTH,
            height: Math.round((vp.height / vp.width) * TARGET_PAGE_WIDTH),
          };
        })
      );
    }
    await Promise.all(batch);
  }
  for (let p = inspectLimit; p < pageCount; p++) {
    pageSizes[p] = { ...defaultSize };
  }

  // Extract chapters from PDF bookmarks / outline first; fall back to Table of Contents page scan!
  let detectedChapters: ChapterDraft[] = [];
  let chapterSource: 'bookmarks' | 'contents' | 'none' = 'none';
  let tocDetection: DetectedTocResult | null = null;

  try {
    const outline = await doc.getOutline();
    if (outline && outline.length > 0) {
      const rawEntries: Array<{ title: string; startPage: number }> = [];
      for (const item of outline) {
        const pageNum = await resolveOutlinePageNumber(doc, item.dest);
        if (pageNum && pageNum >= 1 && pageNum <= pageCount) {
          rawEntries.push({
            title: (item.title || 'Untitled Chapter').trim(),
            startPage: pageNum,
          });
        }
      }

      rawEntries.sort((a, b) => a.startPage - b.startPage);

      // Deduplicate chapters starting on the exact same page
      const unique: Array<{ title: string; startPage: number }> = [];
      for (const entry of rawEntries) {
        if (unique.length === 0 || unique[unique.length - 1].startPage !== entry.startPage) {
          unique.push(entry);
        }
      }

      if (unique.length > 0) {
        if (unique[0].startPage > 1) {
          unique.unshift({ title: 'Front Matter', startPage: 1 });
        }

        detectedChapters = unique.map((entry, idx) => {
          const nextStart =
            idx + 1 < unique.length ? unique[idx + 1].startPage - 1 : pageCount;
          return {
            id: createId(),
            title: entry.title,
            startPage: entry.startPage,
            endPage: Math.max(entry.startPage, nextStart),
            color: CHAPTER_PALETTE[idx % CHAPTER_PALETTE.length],
          };
        });
        chapterSource = 'bookmarks';
      }
    }
  } catch (err) {
    console.warn('Could not parse PDF outline:', err);
  }

  // If no embedded bookmarks, automatically scan early pages for a Table of Contents page
  if (detectedChapters.length === 0) {
    try {
      tocDetection = await detectContentsFromDoc(doc);
      if (tocDetection && tocDetection.entries.length > 0) {
        detectedChapters = buildDraftsFromToc(
          tocDetection.entries,
          tocDetection.pageOffset,
          pageCount,
          false
        );
        if (detectedChapters.length > 0) {
          chapterSource = 'contents';
        }
      }
    } catch (err) {
      console.warn('Could not scan Table of Contents pages:', err);
    }
  }

  await doc.destroy();

  return {
    fileName: file.name,
    pageCount,
    buffer,
    pageSizes,
    detectedChapters,
    chapterSource,
    tocDetection,
  };
}

export function buildSpreadLayout(
  pdfId: string,
  chapterDrafts: ChapterDraft[],
  pageSizes: PageSize[],
  originX: number,
  originY: number,
  options: SpreadLayoutOptions
): { chapters: ChapterFrame[]; pages: PdfPageNode[] } {
  const PAGE_GAP_X = 36;
  const PAGE_GAP_Y = 44;
  const FRAME_PAD_X = 44;
  const FRAME_PAD_TOP = 76;
  const CHAPTER_GAP = 140;

  const chapters: ChapterFrame[] = [];
  const pages: PdfPageNode[] = [];

  let cursorX = originX;
  let cursorY = originY;

  for (const draft of chapterDrafts) {
    const start = Math.max(1, Math.min(pageSizes.length, draft.startPage));
    const end = Math.max(start, Math.min(pageSizes.length, draft.endPage));
    const count = end - start + 1;
    const cols = Math.max(1, Math.min(options.pagesPerRow, count));
    const chapterId = createId();

    let maxContentRight = 0;
    let currentRowY = FRAME_PAD_TOP;
    let rowIdx = 0;

    while (rowIdx < count) {
      let currentX = FRAME_PAD_X;
      let rowMaxHeight = 0;

      for (let col = 0; col < cols && rowIdx < count; col++, rowIdx++) {
        const pageNum = start + rowIdx;
        const size = pageSizes[pageNum - 1] ?? pageSizes[0] ?? { width: TARGET_PAGE_WIDTH, height: 740 };

        pages.push({
          id: createId(),
          pdfId,
          pageNumber: pageNum,
          chapterId,
          x: cursorX + currentX,
          y: cursorY + currentRowY,
          width: size.width,
          height: size.height,
        });

        currentX += size.width + PAGE_GAP_X;
        if (size.height > rowMaxHeight) rowMaxHeight = size.height;
      }

      const rowRight = currentX - PAGE_GAP_X;
      if (rowRight > maxContentRight) maxContentRight = rowRight;
      currentRowY += rowMaxHeight + PAGE_GAP_Y;
    }

    const frameWidth = maxContentRight + FRAME_PAD_X + options.noteMarginRight;
    const frameHeight = currentRowY - PAGE_GAP_Y + 44 + options.noteMarginBottom;

    chapters.push({
      id: chapterId,
      title: draft.title.trim() || `Pages ${start}–${end}`,
      color: draft.color,
      x: cursorX,
      y: cursorY,
      width: Math.max(640, frameWidth),
      height: Math.max(520, frameHeight),
      pdfId,
      pageStart: start,
      pageEnd: end,
    });

    if (options.chapterFlow === 'vertical') {
      cursorY += frameHeight + CHAPTER_GAP;
    } else {
      cursorX += frameWidth + CHAPTER_GAP;
    }
  }

  return { chapters, pages };
}
