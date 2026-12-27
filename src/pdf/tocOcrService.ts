import { createWorker, type Worker } from 'tesseract.js';
import * as pdfjsLib from 'pdfjs-dist';
import {
  parseEntriesFromTocLines,
  type DetectedTocResult,
  type TocEntry,
} from './pdfService';

export type OcrLanguage =
  | 'eng'
  | 'kor+eng'
  | 'jpn+eng'
  | 'chi_sim+eng'
  | 'ind+eng';

export const OCR_LANGUAGE_OPTIONS: Array<{ value: OcrLanguage; label: string }> = [
  { value: 'eng', label: 'English' },
  { value: 'kor+eng', label: 'Korean + English (한국어)' },
  { value: 'jpn+eng', label: 'Japanese + English (日本語)' },
  { value: 'chi_sim+eng', label: 'Chinese + English (中文)' },
  { value: 'ind+eng', label: 'Indonesian + English' },
];

export interface OcrProgress {
  stage: string;
  progress: number; // 0..1
}

export interface OcrTocOutput {
  rawText: string;
  tocResult: DetectedTocResult;
}

const workerCache = new Map<OcrLanguage, Promise<Worker>>();

async function getOcrWorker(
  lang: OcrLanguage,
  onProgress?: (p: OcrProgress) => void
): Promise<Worker> {
  let existing = workerCache.get(lang);
  if (!existing) {
    const label =
      OCR_LANGUAGE_OPTIONS.find((o) => o.value === lang)?.label ?? lang;
    onProgress?.({
      stage: `Loading ${label} OCR model (cached after first use)...`,
      progress: 0.1,
    });
    existing = createWorker(lang, 1, {
      logger: (m) => {
        if (m.status === 'loading language traineddata') {
          onProgress?.({
            stage: `Downloading ${label} OCR data...`,
            progress: 0.1 + (m.progress || 0) * 0.3,
          });
        }
      },
    }).catch((err) => {
      workerCache.delete(lang);
      throw err;
    });
    workerCache.set(lang, existing);
  }
  return existing;
}

/**
 * Upscales screenshots and normalizes cream/tinted paper backgrounds to crisp white
 * so both dark titles (e.g. Hangul) and lighter gray subtitles/numbers read cleanly.
 */
function preprocessCanvasForOcr(source: HTMLCanvasElement): HTMLCanvasElement {
  const minTargetWidth = 1600;
  const maxTargetWidth = 2400;
  let scale = 1;
  if (source.width < minTargetWidth) {
    scale = Math.min(2.2, minTargetWidth / Math.max(1, source.width));
  } else if (source.width > maxTargetWidth) {
    scale = maxTargetWidth / source.width;
  }

  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(source.width * scale));
  out.height = Math.max(1, Math.round(source.height * scale));
  const ctx = out.getContext('2d');
  if (!ctx) return source;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, out.width, out.height);

  try {
    const imgData = ctx.getImageData(0, 0, out.width, out.height);
    const data = imgData.data;

    // Sample background brightness (90th percentile approx via stride) to clean colored/cream paper
    let maxBg = 215;
    let sumBright = 0;
    let countBright = 0;
    for (let i = 0; i < data.length; i += 64) {
      const gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      if (gray > 175) {
        sumBright += gray;
        countBright++;
      }
    }
    if (countBright > 50) {
      maxBg = Math.max(195, Math.min(248, sumBright / countBright));
    }

    // Stretch [0..maxBg] -> [0..255] with gentle contrast lift so cream paper becomes pure white
    const gain = 255 / maxBg;
    for (let i = 0; i < data.length; i += 4) {
      const gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      const stretched = Math.max(0, Math.min(255, gray * gain));
      const finalVal = stretched > 230 ? 255 : Math.max(0, (stretched - 115) * 1.25 + 115);
      const clamped = Math.max(0, Math.min(255, finalVal));
      data[i] = clamped;
      data[i + 1] = clamped;
      data[i + 2] = clamped;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Fallback to raw upscaled image if pixel read fails
  }

  return out;
}

async function fileToCanvas(file: File | Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
  }
  bitmap.close();
  return canvas;
}

/**
 * Fixes common OCR noise on Table of Contents lines (e.g. spine bars `|`,
 * or `O`/`l` misread inside trailing page numbers like `2O` -> `20`).
 */
export function normalizeOcrTextToLines(rawText: string): string[] {
  return rawText
    .split(/\r?\n/)
    .map((line) => {
      let cleaned = line
        .replace(/[|~`]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      cleaned = cleaned.replace(
        /(\s|[.·•…_\-]{2,})([0-9OoIl]{1,4})\s*$/,
        (_m, sep: string, token: string) => {
          if (/\d/.test(token) || /[.·•…_\-]{2,}/.test(sep)) {
            const fixed = token
              .replace(/[Oo]/g, '0')
              .replace(/[Il]/g, '1');
            return `${sep}${fixed}`;
          }
          return `${sep}${token}`;
        }
      );

      return cleaned;
    })
    .filter((l) => l.length > 0);
}

export function parseTocFromRawOcrText(
  rawText: string,
  maxPage: number,
  tocPages: number[] = [],
  defaultOffset = 0
): DetectedTocResult {
  const lines = normalizeOcrTextToLines(rawText);
  const entries: TocEntry[] = parseEntriesFromTocLines(lines, maxPage);

  let pageOffset = defaultOffset;
  if (
    entries.length > 0 &&
    tocPages.length > 0 &&
    defaultOffset === 0 &&
    entries[0].printedPage <= tocPages[tocPages.length - 1]
  ) {
    pageOffset = Math.max(
      0,
      tocPages[tocPages.length - 1] + 1 - entries[0].printedPage
    );
  }

  return {
    tocPages,
    entries,
    pageOffset,
    confidence: entries.length >= 3 ? 'medium' : 'low',
  };
}

export async function ocrContentsImages(
  files: Array<File | Blob>,
  maxPage: number,
  lang: OcrLanguage = 'eng',
  onProgress?: (p: OcrProgress) => void
): Promise<OcrTocOutput> {
  const worker = await getOcrWorker(lang, onProgress);
  const textChunks: string[] = [];

  for (let i = 0; i < files.length; i++) {
    onProgress?.({
      stage: `Reading image ${i + 1} of ${files.length}...`,
      progress: 0.35 + (i / files.length) * 0.6,
    });
    const rawCanvas = await fileToCanvas(files[i]);
    const prepped = preprocessCanvasForOcr(rawCanvas);
    const { data } = await worker.recognize(prepped);
    textChunks.push(data.text || '');
  }

  onProgress?.({ stage: 'Extracting chapters...', progress: 0.98 });

  const rawText = textChunks.join('\n');
  const tocResult = parseTocFromRawOcrText(rawText, maxPage, [], 0);
  return { rawText, tocResult };
}

export async function ocrPdfPagesForContents(
  buffer: ArrayBuffer,
  startPage: number,
  endPage: number,
  maxPage: number,
  lang: OcrLanguage = 'eng',
  onProgress?: (p: OcrProgress) => void
): Promise<OcrTocOutput> {
  const worker = await getOcrWorker(lang, onProgress);
  const doc = await pdfjsLib.getDocument({ data: buffer.slice(0) }).promise;

  const start = Math.max(1, Math.min(doc.numPages, startPage));
  const end = Math.max(start, Math.min(doc.numPages, Math.min(endPage, start + 7)));
  const total = end - start + 1;
  const tocPages: number[] = [];
  const textChunks: string[] = [];

  try {
    for (let idx = 0; idx < total; idx++) {
      const pageNum = start + idx;
      tocPages.push(pageNum);
      onProgress?.({
        stage: `OCR reading PDF page ${pageNum} (${idx + 1}/${total})...`,
        progress: 0.35 + (idx / total) * 0.6,
      });

      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 2.2 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
      }

      const prepped = preprocessCanvasForOcr(canvas);
      const { data } = await worker.recognize(prepped);
      textChunks.push(data.text || '');
    }
  } finally {
    await doc.destroy();
  }

  onProgress?.({ stage: 'Extracting chapters...', progress: 0.98 });

  const rawText = textChunks.join('\n');
  const tocResult = parseTocFromRawOcrText(rawText, maxPage, tocPages, 0);
  return { rawText, tocResult };
}
