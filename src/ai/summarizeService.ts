import { supabase } from '../lib/supabase';
import { getPdfDocument } from '../pdf/pdfService';
import type {
  ChapterCheatSheet,
  ChapterFrame,
  CheatSheetBlock,
  PdfPageNode,
} from '../types/board';

export type SummaryOutputLanguage = 'auto' | 'en' | 'id';
export type SummarySpeedMode = 'balanced' | 'fast';

export interface SummaryProgressUpdate {
  step: 'reading' | 'ai' | 'formatting';
  label: string;
  detail?: string;
  percent: number;
}

export interface ChapterCheatSheetResult {
  subject: string;
  summary: string;
  blocks: CheatSheetBlock[];
  pageRangeLabel: string;
  modelUsed?: string;
  usage?: {
    promptTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  extractionMode: 'text' | 'vision';
  pagesAnalyzed: number;
}

const MAX_TEXT_CHARS = 34_000;
const MAX_VISION_PAGES = 24; // Stitched 2-up into up to 12 spread images in 1 request
const SPREAD_PAGE_WIDTH = 700; // Crisp per-page width inside a 1408px 2-up spread
const SPREAD_GUTTER = 8;
const MAX_VISION_BASE64_BYTES = 3_200_000; // Safe headroom under Vercel's 4.5 MB body limit
const CLIENT_REQUEST_TIMEOUT_MS = 300_000; // 5-minute timeout matching Vercel 300s maxDuration

function sampleEvenly<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  const out: T[] = [];
  for (let i = 0; i < limit; i++) {
    const idx = Math.round((i * (items.length - 1)) / Math.max(1, limit - 1));
    out.push(items[idx]);
  }
  return out;
}

async function extractTextFromPages(
  pages: PdfPageNode[],
  signal?: AbortSignal,
  onProgress?: (update: SummaryProgressUpdate) => void
): Promise<{ combinedText: string; avgCharsPerPage: number }> {
  const chunks: string[] = [];
  let totalChars = 0;

  for (let i = 0; i < pages.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    const p = pages[i];
    const ratio = (i + 1) / Math.max(1, pages.length);
    onProgress?.({
      step: 'reading',
      label: `Reading chapter text (page ${p.pageNumber})`,
      detail: `${i + 1} of ${pages.length} pages scanned locally`,
      percent: Math.round(6 + ratio * 22),
    });
    const doc = await getPdfDocument(p.pdfId);
    if (!doc || p.pageNumber < 1 || p.pageNumber > doc.numPages) continue;

    const pdfPage = await doc.getPage(p.pageNumber);
    const tc = await pdfPage.getTextContent();
    const pageText = tc.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (pageText) {
      totalChars += pageText.length;
      chunks.push(`[Page ${p.pageNumber}]\n${pageText}`);
    }

    if (totalChars >= MAX_TEXT_CHARS) break;
  }

  return {
    combinedText: chunks.join('\n\n').slice(0, MAX_TEXT_CHARS),
    avgCharsPerPage: pages.length > 0 ? totalChars / pages.length : 0,
  };
}

async function renderPageToCanvas(
  pageNode: PdfPageNode,
  targetWidth: number
): Promise<HTMLCanvasElement | null> {
  const doc = await getPdfDocument(pageNode.pdfId);
  if (!doc || pageNode.pageNumber < 1 || pageNode.pageNumber > doc.numPages) {
    return null;
  }

  const pdfPage = await doc.getPage(pageNode.pageNumber);
  const baseVp = pdfPage.getViewport({ scale: 1 });
  const scale = Math.min(1.5, targetWidth / Math.max(1, baseVp.width));
  const vp = pdfPage.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(vp.width));
  canvas.height = Math.max(1, Math.floor(vp.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;
  return canvas;
}

/**
 * Stitches pairs of scanned pages side-by-side into crisp 2-up spreads so an entire
 * 18–24 page scanned chapter fits cleanly inside 1 single AI request (<3.2 MB).
 */
async function renderStitchedSpreadJpegs(
  pages: PdfPageNode[],
  signal?: AbortSignal,
  onProgress?: (update: SummaryProgressUpdate) => void
): Promise<{
  images: Array<{ mimeType: string; data: string }>;
  pagesIncluded: number;
}> {
  const selected = sampleEvenly(pages, MAX_VISION_PAGES);
  const totalSpreads = Math.ceil(selected.length / 2);
  const images: Array<{ mimeType: string; data: string }> = [];
  let pagesIncluded = 0;
  let totalBase64Len = 0;

  for (let i = 0; i < selected.length; i += 2) {
    if (signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    const leftNode = selected[i];
    const rightNode = selected[i + 1] ?? null;
    const spreadIdx = Math.floor(i / 2) + 1;
    const ratio = spreadIdx / Math.max(1, totalSpreads);

    onProgress?.({
      step: 'reading',
      label: rightNode
        ? `Stitching pages ${leftNode.pageNumber} & ${rightNode.pageNumber}`
        : `Preparing page ${leftNode.pageNumber}`,
      detail: `Spread ${spreadIdx} of ${totalSpreads} (${selected.length} scanned pages total)`,
      percent: Math.round(24 + ratio * 22),
    });

    const leftCanvas = await renderPageToCanvas(leftNode, SPREAD_PAGE_WIDTH);
    const rightCanvas = rightNode
      ? await renderPageToCanvas(rightNode, SPREAD_PAGE_WIDTH)
      : null;

    if (!leftCanvas && !rightCanvas) continue;

    let spreadCanvas: HTMLCanvasElement;
    if (leftCanvas && rightCanvas) {
      const out = document.createElement('canvas');
      out.width = leftCanvas.width + SPREAD_GUTTER + rightCanvas.width;
      out.height = Math.max(leftCanvas.height, rightCanvas.height);
      const ctx = out.getContext('2d', { alpha: false });
      if (!ctx) continue;
      ctx.fillStyle = '#e7ece8';
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(leftCanvas, 0, 0);
      ctx.drawImage(rightCanvas, leftCanvas.width + SPREAD_GUTTER, 0);
      spreadCanvas = out;
      pagesIncluded += 2;
    } else {
      spreadCanvas = (leftCanvas ?? rightCanvas)!;
      pagesIncluded += 1;
    }

    // Adaptive JPEG quality keeps total upload safely below Vercel's 4.5 MB limit
    const remainingSpreads = Math.max(1, totalSpreads - spreadIdx + 1);
    const remainingBudget = MAX_VISION_BASE64_BYTES - totalBase64Len;
    const perSpreadBudget = remainingBudget / remainingSpreads;
    const quality = perSpreadBudget < 190_000 ? 0.56 : 0.68;

    let dataUrl = spreadCanvas.toDataURL('image/jpeg', quality);
    let base64 = dataUrl.split(',')[1] ?? '';
    if (base64.length > 340_000) {
      dataUrl = spreadCanvas.toDataURL('image/jpeg', 0.52);
      base64 = dataUrl.split(',')[1] ?? '';
    }

    if (base64 && totalBase64Len + base64.length <= MAX_VISION_BASE64_BYTES) {
      images.push({ mimeType: 'image/jpeg', data: base64 });
      totalBase64Len += base64.length;
    }
  }

  return { images, pagesIncluded };
}

export async function generateChapterCheatSheet(params: {
  chapterTitle: string;
  pages: PdfPageNode[];
  outputLanguage: SummaryOutputLanguage;
  speed?: SummarySpeedMode;
  signal?: AbortSignal;
  onProgress?: (update: SummaryProgressUpdate) => void;
}): Promise<ChapterCheatSheetResult> {
  const {
    chapterTitle,
    pages,
    outputLanguage,
    speed = 'balanced',
    signal,
    onProgress,
  } = params;
  if (pages.length === 0) {
    throw new Error('This chapter has no PDF pages to summarize.');
  }

  onProgress?.({
    step: 'reading',
    label: 'Opening chapter PDF...',
    percent: 4,
  });

  const firstDoc = await getPdfDocument(pages[0].pdfId);
  if (!firstDoc) {
    throw new Error(
      'This PDF is not loaded on this device yet. Sign in or Relink the PDF under Open books first.'
    );
  }

  const { combinedText, avgCharsPerPage } = await extractTextFromPages(
    pages,
    signal,
    onProgress
  );

  let extractionMode: 'text' | 'vision' = 'text';
  let images: Array<{ mimeType: string; data: string }> = [];
  let pagesAnalyzed = pages.length;

  if (avgCharsPerPage < 65) {
    extractionMode = 'vision';
    const stitched = await renderStitchedSpreadJpegs(pages, signal, onProgress);
    images = stitched.images;
    pagesAnalyzed = stitched.pagesIncluded;
    if (images.length === 0 && !combinedText) {
      throw new Error('Could not read any pages from this chapter.');
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Cancelled', 'AbortError');
  }

  onProgress?.({
    step: 'ai',
    label:
      extractionMode === 'vision'
        ? `Analyzing all ${pagesAnalyzed} pages (${images.length} spreads) with Gemini...`
        : `Analyzing ${pagesAnalyzed} pages with Gemini...`,
    detail:
      speed === 'fast'
        ? 'Fast mode (usually 10–25 seconds)'
        : 'Thorough mode — typically 1–3 minutes for full scanned chapters',
    percent: 46,
  });

  let accessToken: string | null = null;
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    accessToken = data.session?.access_token ?? null;
  }

  const pageNumbers = pages.map((p) => p.pageNumber).sort((a, b) => a - b);
  const pageRangeLabel =
    pageNumbers.length === 1
      ? `p. ${pageNumbers[0]}`
      : `p. ${pageNumbers[0]}–${pageNumbers[pageNumbers.length - 1]}`;

  // Combine user Cancel signal with a hard 62s client safety timeout
  const requestController = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    requestController.abort();
  }, CLIENT_REQUEST_TIMEOUT_MS);
  const onUserAbort = () => requestController.abort();
  signal?.addEventListener('abort', onUserAbort, { once: true });

  let res: Response;
  try {
    res = await fetch('/api/summarize', {
      method: 'POST',
      signal: requestController.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({
        chapterTitle,
        pageRangeLabel,
        outputLanguage,
        speed,
        ...(extractionMode === 'text'
          ? { text: combinedText }
          : { text: combinedText || undefined, images }),
      }),
    });
  } catch (err) {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onUserAbort);
    if (signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    if (timedOut) {
      throw new Error(
        'The AI took longer than 5 minutes to respond. Try Fast mode or split the chapter into two page ranges.'
      );
    }
    throw err;
  }
  clearTimeout(timeoutId);
  signal?.removeEventListener('abort', onUserAbort);

  if (res.status === 404) {
    throw new Error(
      'AI endpoint (/api/summarize) is only active on Vercel deployments (or locally via "vercel dev").'
    );
  }

  onProgress?.({
    step: 'formatting',
    label: 'Formatting formulas, tables & watch-out notes...',
    percent: 94,
  });

  const payload = (await res.json().catch(() => ({}))) as {
    error?: string;
    subject?: string;
    summary?: string;
    blocks?: CheatSheetBlock[];
    modelUsed?: string;
    usage?: {
      promptTokens: number;
      outputTokens: number;
      totalTokens: number;
    };
  };

  if (!res.ok) {
    if (res.status === 504) {
      throw new Error(
        payload.error ||
          'Request timed out. Try Fast mode or a smaller page range (5–8 pages).'
      );
    }
    throw new Error(payload.error || `Summary failed (HTTP ${res.status}).`);
  }

  return {
    subject: payload.subject || 'Study Notes',
    summary: payload.summary || '',
    blocks: payload.blocks ?? [],
    pageRangeLabel,
    modelUsed: payload.modelUsed,
    usage: payload.usage,
    extractionMode,
    pagesAnalyzed,
  };
}

/**
 * Computes default placement for a chapter's Reference Sheet inside its right-hand
 * Margin Notes column, expanding the chapter width if the margin is narrow.
 */
export function computeCheatSheetMarginPlacement(
  chapter: ChapterFrame,
  chapterPages: PdfPageNode[]
): {
  marginX: number;
  marginY: number;
  marginWidth: number;
  neededChapterWidth: number;
} {
  let rightmostPage = chapter.x + 44;
  for (const p of chapterPages) {
    if (p.x + p.width > rightmostPage) rightmostPage = p.x + p.width;
  }

  const marginX = rightmostPage + 52 - chapter.x;
  const marginY = 104;
  const availableWidth = chapter.width - marginX - 24;
  const marginWidth = Math.max(340, Math.min(400, availableWidth > 320 ? availableWidth : 368));
  const neededChapterWidth = Math.max(chapter.width, marginX + marginWidth + 28);

  return {
    marginX: Math.round(marginX),
    marginY,
    marginWidth: Math.round(marginWidth),
    neededChapterWidth: Math.round(neededChapterWidth),
  };
}

export function buildChapterCheatSheetRecord(params: {
  result: ChapterCheatSheetResult;
  selectedBlocks: CheatSheetBlock[];
  chapter: ChapterFrame;
  chapterPages: PdfPageNode[];
  pinnedToMargin: boolean;
}): {
  cheatSheet: ChapterCheatSheet;
  neededChapterWidth: number;
} {
  const { result, selectedBlocks, chapter, chapterPages, pinnedToMargin } = params;
  const placement = computeCheatSheetMarginPlacement(chapter, chapterPages);

  return {
    cheatSheet: {
      subject: result.subject,
      summary: result.summary,
      blocks: selectedBlocks,
      generatedAt: Date.now(),
      pageRangeLabel: result.pageRangeLabel,
      pinnedToMargin,
      collapsed: false,
      marginX: chapter.cheatSheet?.marginX ?? placement.marginX,
      marginY: chapter.cheatSheet?.marginY ?? placement.marginY,
      marginWidth: chapter.cheatSheet?.marginWidth ?? placement.marginWidth,
    },
    neededChapterWidth: pinnedToMargin ? placement.neededChapterWidth : chapter.width,
  };
}
