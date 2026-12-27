import { PDFDocument } from 'pdf-lib';
import type { BBox, BoardContent, TextNote } from '../types/board';
import { getPdfDocument } from '../pdf/pdfService';
import { drawArrow, drawShape, drawStroke } from '../canvas/strokeRenderer';
import { getShapeBBox, rectsIntersect } from '../utils/geometry';
import { storageRepo } from '../storage/indexedDbRepo';
import { downloadPdfFromCloudIfAvailable } from '../storage/cloudSync';

function drawNoteToCanvas(ctx: CanvasRenderingContext2D, note: TextNote): void {
  const isText = note.variant === 'text';
  ctx.save();

  if (!isText) {
    ctx.fillStyle = note.color || '#fef9c3';
    ctx.strokeStyle = 'rgba(25, 40, 33, 0.16)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.roundRect(note.x, note.y, note.width, note.height, 6);
    ctx.fill();
    ctx.stroke();
  }

  const text = (note.text || '').trim();
  if (text) {
    const fontSize = isText ? (note.fontSize ?? 18) : 14;
    const lineHeight = fontSize * 1.42;
    const padX = isText ? 6 : 12;
    const padY = isText ? 6 : 14;
    const maxW = Math.max(40, note.width - padX * 2);

    ctx.font = `${isText ? 500 : 400} ${fontSize}px "Plus Jakarta Sans", -apple-system, sans-serif`;
    ctx.fillStyle = isText ? note.color || '#192821' : '#192821';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';

    const lines: string[] = [];
    for (const para of text.split('\n')) {
      const words = para.split(' ');
      let curr = '';
      for (const word of words) {
        const test = curr ? `${curr} ${word}` : word;
        if (ctx.measureText(test).width <= maxW || !curr) {
          curr = test;
        } else {
          lines.push(curr);
          curr = word;
        }
      }
      lines.push(curr);
    }

    let y = note.y + padY;
    for (const line of lines) {
      if (!isText && y + lineHeight > note.y + note.height - 6) break;
      ctx.fillText(line, note.x + padX, y);
      y += lineHeight;
    }
  }

  ctx.restore();
}

function computeContentBBox(content: BoardContent, chapterId: string | 'all'): BBox {
  if (chapterId !== 'all') {
    const ch = content.chapters.find((c) => c.id === chapterId);
    if (ch) {
      return {
        minX: ch.x - 24,
        minY: ch.y - 44,
        maxX: ch.x + ch.width + 24,
        maxY: ch.y + ch.height + 24,
      };
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expand = (x1: number, y1: number, x2: number, y2: number) => {
    if (x1 < minX) minX = x1;
    if (y1 < minY) minY = y1;
    if (x2 > maxX) maxX = x2;
    if (y2 > maxY) maxY = y2;
  };

  for (const c of content.chapters) expand(c.x, c.y - 30, c.x + c.width, c.y + c.height);
  for (const p of content.pages) expand(p.x, p.y, p.x + p.width, p.y + p.height);
  for (const n of content.notes) expand(n.x, n.y, n.x + n.width, n.y + n.height);
  for (const s of content.strokes) expand(s.bbox.minX, s.bbox.minY, s.bbox.maxX, s.bbox.maxY);
  for (const a of content.arrows) {
    expand(
      Math.min(a.from.x, a.to.x),
      Math.min(a.from.y, a.to.y),
      Math.max(a.from.x, a.to.x),
      Math.max(a.from.y, a.to.y)
    );
  }
  for (const sh of content.shapes ?? []) {
    const b = getShapeBBox(sh);
    expand(b.minX, b.minY, b.maxX, b.maxY);
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 1200, maxY: 800 };
  }

  return {
    minX: minX - 40,
    minY: minY - 40,
    maxX: maxX + 40,
    maxY: maxY + 40,
  };
}

async function renderRegionToCanvas(
  content: BoardContent,
  box: BBox,
  maxCanvasSide = 3200
): Promise<HTMLCanvasElement> {
  const worldW = Math.max(200, box.maxX - box.minX);
  const worldH = Math.max(200, box.maxY - box.minY);
  const scale = Math.min(2.0, maxCanvasSide / Math.max(worldW, worldH));

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(worldW * scale));
  canvas.height = Math.max(1, Math.round(worldH * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');

  // Warm drafting desk backdrop
  ctx.fillStyle = '#f9f8f4';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-box.minX, -box.minY);

  // 1. Chapter frames & titles
  for (const ch of content.chapters) {
    const chBox: BBox = {
      minX: ch.x,
      minY: ch.y,
      maxX: ch.x + ch.width,
      maxY: ch.y + ch.height,
    };
    if (!rectsIntersect(chBox, box)) continue;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.strokeStyle = '#d8e0da';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(ch.x, ch.y, ch.width, ch.height, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = ch.color;
    ctx.beginPath();
    ctx.roundRect(ch.x, ch.y, 4, ch.height, [8, 0, 0, 8]);
    ctx.fill();

    // Chapter title heading
    ctx.fillStyle = '#192821';
    ctx.font = '600 18px "Newsreader", Georgia, serif';
    ctx.fillText(ch.title, ch.x + 20, ch.y + 34);
    ctx.restore();
  }

  // 2. Crisp rendered PDF pages
  for (const page of content.pages) {
    const pBox: BBox = {
      minX: page.x,
      minY: page.y,
      maxX: page.x + page.width,
      maxY: page.y + page.height,
    };
    if (!rectsIntersect(pBox, box)) continue;

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(page.x, page.y, page.width, page.height);
    ctx.restore();

    const doc = await getPdfDocument(page.pdfId);
    if (doc && page.pageNumber >= 1 && page.pageNumber <= doc.numPages) {
      const pdfPage = await doc.getPage(page.pageNumber);
      const baseVp = pdfPage.getViewport({ scale: 1 });
      const renderScale = (page.width / baseVp.width) * Math.min(2, scale * 1.15);
      const vp = pdfPage.getViewport({ scale: renderScale });

      const tmp = document.createElement('canvas');
      tmp.width = Math.max(1, Math.floor(vp.width));
      tmp.height = Math.max(1, Math.floor(vp.height));
      const tctx = tmp.getContext('2d', { alpha: false });
      if (tctx) {
        tctx.fillStyle = '#ffffff';
        tctx.fillRect(0, 0, tmp.width, tmp.height);
        await pdfPage.render({ canvasContext: tctx, viewport: vp }).promise;
        ctx.drawImage(tmp, page.x, page.y, page.width, page.height);
      }
    }

    ctx.save();
    ctx.strokeStyle = 'rgba(25, 40, 33, 0.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(page.x, page.y, page.width, page.height);
    ctx.restore();
  }

  // 3. Shapes
  for (const sh of content.shapes ?? []) {
    if (!rectsIntersect(getShapeBBox(sh), box)) continue;
    drawShape(ctx, sh);
  }

  // 4. Highlighters & Pen strokes
  for (const s of content.strokes) {
    if (s.tool === 'highlighter' && rectsIntersect(s.bbox, box)) {
      drawStroke(ctx, s);
    }
  }
  for (const s of content.strokes) {
    if (s.tool === 'pen' && rectsIntersect(s.bbox, box)) {
      drawStroke(ctx, s);
    }
  }

  // 5. Arrows
  for (const a of content.arrows) {
    drawArrow(ctx, a);
  }

  // 6. Notes & floating text
  for (const n of content.notes) {
    const nBox: BBox = {
      minX: n.x,
      minY: n.y,
      maxX: n.x + n.width,
      maxY: n.y + n.height,
    };
    if (rectsIntersect(nBox, box)) {
      drawNoteToCanvas(ctx, n);
    }
  }

  ctx.restore();
  return canvas;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFileBase(name: string): string {
  return name.replace(/[^a-z0-9\-_\uAC00-\uD7AF\u3040-\u30FF\u4E00-\u9FFF]+/gi, '_').slice(0, 60) || 'spreads_export';
}

export async function exportAsPng(
  boardTitle: string,
  content: BoardContent,
  chapterId: string | 'all'
): Promise<void> {
  const box = computeContentBBox(content, chapterId);
  const canvas = await renderRegionToCanvas(content, box, 3400);

  const label =
    chapterId === 'all'
      ? boardTitle
      : `${boardTitle}_${content.chapters.find((c) => c.id === chapterId)?.title ?? 'chapter'}`;

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) throw new Error('Could not encode PNG image');
  triggerDownload(blob, `${safeFileBase(label)}.png`);
}

/**
 * Exports original PDF textbook pages with handwriting, highlights, shapes,
 * arrows, and sticky notes composited cleanly on top — keeping original PDF text crisp!
 */
export async function exportAnnotatedPdf(
  boardTitle: string,
  content: BoardContent,
  chapterId: string | 'all',
  onProgress?: (msg: string) => void
): Promise<void> {
  const targetPages =
    chapterId === 'all'
      ? content.pages
      : content.pages.filter((p) => p.chapterId === chapterId);

  if (targetPages.length === 0) {
    // No PDF pages in scope — fall back to exporting the chapter spread sheet as PDF
    await exportSpreadSheetsPdf(boardTitle, content, chapterId, onProgress);
    return;
  }

  const outPdf = await PDFDocument.create();
  const loadedSrcDocs = new Map<string, PDFDocument>();

  for (let idx = 0; idx < targetPages.length; idx++) {
    const pageNode = targetPages[idx];
    onProgress?.(`Flattening page ${idx + 1} of ${targetPages.length}...`);

    let srcDoc = loadedSrcDocs.get(pageNode.pdfId);
    if (!srcDoc) {
      let buf = await storageRepo.getPdfBlob(pageNode.pdfId);
      if (!buf) buf = await downloadPdfFromCloudIfAvailable(pageNode.pdfId);
      if (!buf) continue;
      srcDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
      loadedSrcDocs.set(pageNode.pdfId, srcDoc);
    }

    const pageIndex = pageNode.pageNumber - 1;
    if (pageIndex < 0 || pageIndex >= srcDoc.getPageCount()) continue;

    const [copiedPage] = await outPdf.copyPages(srcDoc, [pageIndex]);
    outPdf.addPage(copiedPage);

    // Check if any annotations intersect this page
    const pBox: BBox = {
      minX: pageNode.x,
      minY: pageNode.y,
      maxX: pageNode.x + pageNode.width,
      maxY: pageNode.y + pageNode.height,
    };

    const pageStrokes = content.strokes.filter((s) => rectsIntersect(s.bbox, pBox));
    const pageShapes = (content.shapes ?? []).filter((sh) =>
      rectsIntersect(getShapeBBox(sh), pBox)
    );
    const pageArrows = content.arrows.filter((a) =>
      rectsIntersect(
        {
          minX: Math.min(a.from.x, a.to.x),
          minY: Math.min(a.from.y, a.to.y),
          maxX: Math.max(a.from.x, a.to.x),
          maxY: Math.max(a.from.y, a.to.y),
        },
        pBox
      )
    );
    const pageNotes = content.notes.filter((n) =>
      rectsIntersect(
        { minX: n.x, minY: n.y, maxX: n.x + n.width, maxY: n.y + n.height },
        pBox
      )
    );

    if (
      pageStrokes.length > 0 ||
      pageShapes.length > 0 ||
      pageArrows.length > 0 ||
      pageNotes.length > 0
    ) {
      const overlayScale = 2;
      const overlayCanvas = document.createElement('canvas');
      overlayCanvas.width = Math.max(1, Math.round(pageNode.width * overlayScale));
      overlayCanvas.height = Math.max(1, Math.round(pageNode.height * overlayScale));
      const octx = overlayCanvas.getContext('2d');

      if (octx) {
        octx.scale(overlayScale, overlayScale);
        octx.translate(-pageNode.x, -pageNode.y);

        for (const sh of pageShapes) drawShape(octx, sh);
        for (const s of pageStrokes) {
          if (s.tool === 'highlighter') {
            octx.save();
            octx.globalAlpha = 0.34;
            drawStroke(octx, { ...s, tool: 'pen' });
            octx.restore();
          }
        }
        for (const s of pageStrokes) {
          if (s.tool === 'pen') drawStroke(octx, s);
        }
        for (const a of pageArrows) drawArrow(octx, a);
        for (const n of pageNotes) drawNoteToCanvas(octx, n);

        const pngBytes = await new Promise<ArrayBuffer | null>((resolve) =>
          overlayCanvas.toBlob(
            (b) => (b ? resolve(b.arrayBuffer()) : resolve(null)),
            'image/png'
          )
        );
        if (pngBytes) {
          const embedded = await outPdf.embedPng(pngBytes);
          const { width: pdfW, height: pdfH } = copiedPage.getSize();
          copiedPage.drawImage(embedded, {
            x: 0,
            y: 0,
            width: pdfW,
            height: pdfH,
          });
        }
      }
    }
  }

  onProgress?.('Building PDF file...');
  const bytes = await outPdf.save();
  const label =
    chapterId === 'all'
      ? `${boardTitle}_annotated`
      : `${boardTitle}_${content.chapters.find((c) => c.id === chapterId)?.title ?? 'chapter'}_annotated`;
  triggerDownload(
    new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
    `${safeFileBase(label)}.pdf`
  );
}

/**
 * Exports full visual chapter sheets (including side-margin handwriting & sticky notes)
 * as a clean multi-page landscape/custom PDF.
 */
export async function exportSpreadSheetsPdf(
  boardTitle: string,
  content: BoardContent,
  chapterId: string | 'all',
  onProgress?: (msg: string) => void
): Promise<void> {
  const outPdf = await PDFDocument.create();
  const targets: Array<string | 'all'> =
    chapterId !== 'all'
      ? [chapterId]
      : content.chapters.length > 0
        ? content.chapters.map((c) => c.id)
        : ['all'];

  for (let i = 0; i < targets.length; i++) {
    onProgress?.(`Rendering spread ${i + 1} of ${targets.length}...`);
    const box = computeContentBBox(content, targets[i]);
    const canvas = await renderRegionToCanvas(content, box, 2600);
    const pngBytes = await new Promise<ArrayBuffer | null>((resolve) =>
      canvas.toBlob(
        (b) => (b ? resolve(b.arrayBuffer()) : resolve(null)),
        'image/png'
      )
    );
    if (!pngBytes) continue;

    const img = await outPdf.embedPng(pngBytes);
    const pageW = 842; // A4 landscape width in pt
    const pageH = Math.max(420, Math.round((canvas.height / canvas.width) * pageW));
    const page = outPdf.addPage([pageW, pageH]);
    page.drawImage(img, { x: 0, y: 0, width: pageW, height: pageH });
  }

  onProgress?.('Saving spread PDF...');
  const bytes = await outPdf.save();
  const label =
    chapterId === 'all'
      ? `${boardTitle}_spreads`
      : `${boardTitle}_${content.chapters.find((c) => c.id === chapterId)?.title ?? 'chapter'}_spread`;
  triggerDownload(
    new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
    `${safeFileBase(label)}.pdf`
  );
}
