import { supabase } from '../lib/supabase';
import { getPdfDocument } from '../pdf/pdfService';
import type {
  ChapterCheatSheet,
  ChapterFrame,
  CheatSheetBlock,
  PdfPageNode,
} from '../types/board';

export type SummaryOutputLanguage = 'auto' | 'en' | 'id';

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
const MAX_VISION_PAGES = 10;
const VISION_TARGET_WIDTH = 860;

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
  onProgress?: (label: string) => void
): Promise<{ combinedText: string; avgCharsPerPage: number }> {
  const chunks: string[] = [];
  let totalChars = 0;

  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    onProgress?.(`Reading text on page ${p.pageNumber} (${i + 1}/${pages.length})...`);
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

async function renderPagesAsJpegs(
  pages: PdfPageNode[],
  onProgress?: (label: string) => void
): Promise<Array<{ mimeType: string; data: string }>> {
  const sampled = sampleEvenly(pages, MAX_VISION_PAGES);
  const images: Array<{ mimeType: string; data: string }> = [];

  for (let i = 0; i < sampled.length; i++) {
    const p = sampled[i];
    onProgress?.(
      `Preparing scanned page ${p.pageNumber} (${i + 1}/${sampled.length})...`
    );
    const doc = await getPdfDocument(p.pdfId);
    if (!doc || p.pageNumber < 1 || p.pageNumber > doc.numPages) continue;

    const pdfPage = await doc.getPage(p.pageNumber);
    const baseVp = pdfPage.getViewport({ scale: 1 });
    const scale = Math.min(1.5, VISION_TARGET_WIDTH / Math.max(1, baseVp.width));
    const vp = pdfPage.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await pdfPage.render({ canvasContext: ctx, viewport: vp }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    const base64 = dataUrl.split(',')[1];
    if (base64) {
      images.push({ mimeType: 'image/jpeg', data: base64 });
    }
  }

  return images;
}

export async function generateChapterCheatSheet(params: {
  chapterTitle: string;
  pages: PdfPageNode[];
  outputLanguage: SummaryOutputLanguage;
  onProgress?: (label: string) => void;
}): Promise<ChapterCheatSheetResult> {
  const { chapterTitle, pages, outputLanguage, onProgress } = params;
  if (pages.length === 0) {
    throw new Error('This chapter has no PDF pages to summarize.');
  }

  const firstDoc = await getPdfDocument(pages[0].pdfId);
  if (!firstDoc) {
    throw new Error(
      'This PDF is not loaded on this device yet. Sign in or Relink the PDF under Open books first.'
    );
  }

  const { combinedText, avgCharsPerPage } = await extractTextFromPages(
    pages,
    onProgress
  );

  let extractionMode: 'text' | 'vision' = 'text';
  let images: Array<{ mimeType: string; data: string }> = [];
  let pagesAnalyzed = pages.length;

  if (avgCharsPerPage < 65) {
    extractionMode = 'vision';
    images = await renderPagesAsJpegs(pages, onProgress);
    pagesAnalyzed = images.length;
    if (images.length === 0 && !combinedText) {
      throw new Error('Could not read any pages from this chapter.');
    }
  }

  onProgress?.('Structuring formulas, tables & study notes...');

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

  const res = await fetch('/api/summarize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: JSON.stringify({
      chapterTitle,
      pageRangeLabel,
      outputLanguage,
      ...(extractionMode === 'text'
        ? { text: combinedText }
        : { text: combinedText || undefined, images }),
    }),
  });

  if (res.status === 404) {
    throw new Error(
      'AI endpoint (/api/summarize) is only active on Vercel deployments (or locally via "vercel dev").'
    );
  }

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
