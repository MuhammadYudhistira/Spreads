import { supabase } from '../lib/supabase';
import { getPdfDocument } from '../pdf/pdfService';
import type { ChapterFrame, PdfPageNode, TextNote } from '../types/board';
import { createId } from '../utils/geometry';

export type CheatSheetCategory =
  | 'formula'
  | 'grammar'
  | 'vocab'
  | 'concept'
  | 'tip';

export type SummaryOutputLanguage = 'auto' | 'en' | 'id';

export interface CheatSheetCard {
  title: string;
  category: CheatSheetCategory;
  bullets: string[];
}

export interface ChapterCheatSheetResult {
  subject: string;
  summary: string;
  cards: CheatSheetCard[];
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

/**
 * Picks up to `limit` evenly-spaced pages across a page list so large scanned
 * chapters still stay under free-tier token & Vercel payload limits.
 */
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

  // Ensure the primary PDF document is available locally or from cloud
  const firstDoc = await getPdfDocument(pages[0].pdfId);
  if (!firstDoc) {
    throw new Error(
      'This PDF is not loaded on this device yet. Sign in or Relink the PDF under Open books first.'
    );
  }

  // 1. Cheap text-first extraction (lowest token usage!)
  const { combinedText, avgCharsPerPage } = await extractTextFromPages(
    pages,
    onProgress
  );

  let extractionMode: 'text' | 'vision' = 'text';
  let images: Array<{ mimeType: string; data: string }> = [];
  let pagesAnalyzed = pages.length;

  // 2. Vision fallback for scanned textbooks with little/no embedded text
  if (avgCharsPerPage < 65) {
    extractionMode = 'vision';
    images = await renderPagesAsJpegs(pages, onProgress);
    pagesAnalyzed = images.length;
    if (images.length === 0 && !combinedText) {
      throw new Error('Could not read any pages from this chapter.');
    }
  }

  onProgress?.('Extracting key formulas, rules & takeaways...');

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
    cards?: CheatSheetCard[];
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
    cards: payload.cards ?? [],
    modelUsed: payload.modelUsed,
    usage: payload.usage,
    extractionMode,
    pagesAnalyzed,
  };
}

const CATEGORY_NOTE_COLORS: Record<CheatSheetCategory, string> = {
  formula: '#fef9c3', // warm yellow
  grammar: '#fef9c3', // warm yellow
  vocab: '#dcfce7',   // soft mint
  concept: '#e0f2fe', // soft sky
  tip: '#fce7f3',     // soft blush
};

function estimateNoteHeight(text: string, width: number, fontSize: number): number {
  const charsPerLine = Math.max(22, Math.floor((width - 28) / (fontSize * 0.56)));
  const lines = text.split('\n');
  let visualLines = 0;
  for (const line of lines) {
    visualLines += Math.max(1, Math.ceil(line.length / charsPerLine));
  }
  const lineHeight = fontSize * 1.48;
  return Math.max(116, Math.min(460, Math.round(visualLines * lineHeight + 48)));
}

/**
 * Lays out selected cheat-sheet cards cleanly in the chapter's right-hand
 * Margin Notes column without overlapping existing notes.
 */
export function buildMarginNotesForCheatSheet(params: {
  chapter: ChapterFrame;
  chapterPages: PdfPageNode[];
  existingNotes: TextNote[];
  cards: CheatSheetCard[];
  variant: 'sticky' | 'text';
}): {
  notes: TextNote[];
  chapterSizePatch?: { id: string; width: number; height: number };
} {
  const { chapter, chapterPages, existingNotes, cards, variant } = params;

  let rightmostPage = chapter.x + 44;
  for (const p of chapterPages) {
    if (p.x + p.width > rightmostPage) rightmostPage = p.x + p.width;
  }

  const marginStartX = rightmostPage + 52;
  const availableWidth = chapter.x + chapter.width - marginStartX - 24;
  const cardWidth = Math.max(296, Math.min(340, availableWidth > 280 ? availableWidth : 310));
  const neededChapterWidth = Math.max(
    chapter.width,
    marginStartX + cardWidth + 32 - chapter.x
  );

  // Stack neatly below any existing notes already sitting in this chapter's margin column
  let cursorY = chapter.y + 104;
  for (const n of existingNotes) {
    const inSameChapterY =
      n.y >= chapter.y && n.y <= chapter.y + chapter.height + 120;
    const inMarginColumn = n.x + n.width >= marginStartX - 20 && n.x <= marginStartX + cardWidth + 40;
    if (inSameChapterY && inMarginColumn) {
      cursorY = Math.max(cursorY, n.y + n.height + 18);
    }
  }

  const isText = variant === 'text';
  const fontSize = isText ? 14 : 13;
  const created: TextNote[] = [];

  for (const card of cards) {
    const body = `${card.title}\n${card.bullets.map((b) => `• ${b}`).join('\n')}`;
    const height = estimateNoteHeight(body, cardWidth, fontSize);

    created.push({
      id: createId(),
      x: marginStartX,
      y: cursorY,
      width: cardWidth,
      height,
      text: body,
      color: isText ? '#192821' : CATEGORY_NOTE_COLORS[card.category] ?? '#fef9c3',
      variant,
      fontSize,
    });

    cursorY += height + 18;
  }

  const neededChapterHeight = Math.max(
    chapter.height,
    cursorY + 36 - chapter.y
  );

  const needsResize =
    neededChapterWidth > chapter.width + 2 ||
    neededChapterHeight > chapter.height + 2;

  return {
    notes: created,
    ...(needsResize
      ? {
          chapterSizePatch: {
            id: chapter.id,
            width: Math.round(neededChapterWidth),
            height: Math.round(neededChapterHeight),
          },
        }
      : {}),
  };
}
