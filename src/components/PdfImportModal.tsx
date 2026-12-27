import React, { useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  ClipboardPaste,
  FileSearch,
  FileUp,
  ImagePlus,
  Languages,
  Layers,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildAutoChunkChapters,
  buildDraftsFromToc,
  buildSpreadLayout,
  inspectPdfFile,
  registerPdfBuffer,
  scanBufferForContents,
  type DetectedTocResult,
  type InspectedPdf,
  type SpreadLayoutOptions,
} from '../pdf/pdfService';
import {
  OCR_LANGUAGE_OPTIONS,
  ocrContentsImages,
  ocrPdfPagesForContents,
  parseTocFromRawOcrText,
  type OcrLanguage,
  type OcrProgress,
} from '../pdf/tocOcrService';
import { CHAPTER_PALETTE, type ChapterDraft } from '../types/board';
import { storageRepo } from '../storage/indexedDbRepo';
import { useBoardStore } from '../store/boardStore';
import { createId } from '../utils/geometry';

interface PdfImportModalProps {
  open: boolean;
  initialFile?: File | null;
  viewport: { width: number; height: number };
  onClose: () => void;
}

type SplitMode = 'auto' | 'ocr' | 'chunks' | 'single';

export const PdfImportModal: React.FC<PdfImportModalProps> = ({
  open,
  initialFile,
  viewport,
  onClose,
}) => {
  const activeBoardId = useBoardStore((s) => s.activeBoardId);
  const content = useBoardStore((s) => s.content);
  const addPdfSpread = useBoardStore((s) => s.addPdfSpread);
  const focusChapter = useBoardStore((s) => s.focusChapter);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tocImageInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<OcrProgress | null>(null);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inspected, setInspected] = useState<InspectedPdf | null>(null);

  const [tocResult, setTocResult] = useState<DetectedTocResult | null>(null);
  const [tocSourceLabel, setTocSourceLabel] = useState<string>('');
  const [pageOffset, setPageOffset] = useState(0);
  const [includeSubSections, setIncludeSubSections] = useState(false);
  const [manualScanStart, setManualScanStart] = useState(2);
  const [manualScanEnd, setManualScanEnd] = useState(5);

  const [rawOcrText, setRawOcrText] = useState('');
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [ocrLang, setOcrLang] = useState<OcrLanguage>('kor+eng');

  const [splitMode, setSplitMode] = useState<SplitMode>('chunks');
  const [chunkSize, setChunkSize] = useState(5);
  const [drafts, setDrafts] = useState<ChapterDraft[]>([]);
  const [layoutOpts, setLayoutOpts] = useState<SpreadLayoutOptions>({
    pagesPerRow: 2,
    noteMarginRight: 360,
    noteMarginBottom: 160,
    chapterFlow: 'vertical',
  });

  const applyTocSettings = (
    nextToc: DetectedTocResult,
    nextOffset: number,
    nextIncludeSubs: boolean,
    targetMode: SplitMode = 'auto',
    pageCountOverride?: number
  ) => {
    const totalPages = pageCountOverride ?? inspected?.pageCount ?? 0;
    if (!totalPages) return;
    setPageOffset(nextOffset);
    setIncludeSubSections(nextIncludeSubs);
    const built = buildDraftsFromToc(
      nextToc.entries,
      nextOffset,
      totalPages,
      nextIncludeSubs
    );
    if (built.length > 0) {
      setSplitMode(targetMode);
      setDrafts(built);
    }
  };

  const processFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setError('Select a PDF file (.pdf).');
      return;
    }
    setLoading(true);
    setError(null);
    setRawOcrText('');
    setShowRawOcr(false);
    setOcrProgress(null);
    try {
      const result = await inspectPdfFile(file);
      setInspected(result);
      setTocResult(result.tocDetection);
      setPageOffset(result.tocDetection?.pageOffset ?? 0);
      setIncludeSubSections(false);

      if (result.tocDetection && result.tocDetection.tocPages.length > 0) {
        const firstP = result.tocDetection.tocPages[0];
        const lastP =
          result.tocDetection.tocPages[result.tocDetection.tocPages.length - 1];
        setManualScanStart(firstP);
        setManualScanEnd(lastP);
        setTocSourceLabel(
          `Contents found on PDF p. ${firstP}${lastP !== firstP ? `–${lastP}` : ''}`
        );
      } else {
        setManualScanStart(2);
        setManualScanEnd(Math.min(result.pageCount, 5));
        setTocSourceLabel('');
      }

      if (result.detectedChapters.length > 0) {
        setSplitMode('auto');
        setDrafts(result.detectedChapters);
      } else if (result.pageCount <= 6) {
        setSplitMode('single');
        setDrafts([
          {
            id: createId(),
            title: result.fileName.replace(/\.pdf$/i, ''),
            startPage: 1,
            endPage: result.pageCount,
            color: CHAPTER_PALETTE[0],
          },
        ]);
      } else {
        const defaultChunk = result.pageCount > 40 ? 10 : 5;
        setChunkSize(defaultChunk);
        setSplitMode('chunks');
        setDrafts(buildAutoChunkChapters(result.pageCount, defaultChunk));
      }
    } catch (err) {
      console.error('Failed to inspect PDF:', err);
      setError('Could not open this PDF. It may be password-protected or damaged.');
    } finally {
      setLoading(false);
    }
  };

  const handleOcrImages = async (files: Array<File | Blob>) => {
    if (!inspected || files.length === 0) return;
    setError(null);
    setSplitMode('ocr');
    setOcrProgress({ stage: 'Preparing image...', progress: 0.05 });
    try {
      const { rawText, tocResult: parsed } = await ocrContentsImages(
        files,
        inspected.pageCount,
        ocrLang,
        setOcrProgress
      );
      setRawOcrText(rawText);
      if (parsed.entries.length === 0) {
        setShowRawOcr(true);
        setError(
          'OCR finished without matching chapter page numbers. Check the raw text below, fix any misread numbers, and click Re-parse.'
        );
      } else {
        setTocResult(parsed);
        setTocSourceLabel(
          `Extracted ${parsed.entries.length} entries from ${files.length} image${
            files.length > 1 ? 's' : ''
          }`
        );
        applyTocSettings(parsed, parsed.pageOffset, includeSubSections, 'ocr');
      }
    } catch (err) {
      console.error('OCR image failed:', err);
      setError('Could not read text from that image. Try cropping tighter around the Contents list.');
    } finally {
      setOcrProgress(null);
    }
  };

  const handleScanOrOcrPdfPages = async (forceOcr = false) => {
    if (!inspected) return;
    setError(null);
    setSplitMode('ocr');

    try {
      if (!forceOcr) {
        setOcrProgress({
          stage: `Scanning text on PDF pages ${manualScanStart}–${manualScanEnd}...`,
          progress: 0.25,
        });
        const textScanned = await scanBufferForContents(
          inspected.buffer,
          manualScanStart,
          manualScanEnd
        );
        if (textScanned && textScanned.entries.length > 0) {
          setTocResult(textScanned);
          setTocSourceLabel(
            `Scanned text from PDF p. ${manualScanStart}–${manualScanEnd}`
          );
          applyTocSettings(
            textScanned,
            textScanned.pageOffset,
            includeSubSections,
            'ocr'
          );
          setOcrProgress(null);
          return;
        }
      }

      const { rawText, tocResult: parsed } = await ocrPdfPagesForContents(
        inspected.buffer,
        manualScanStart,
        manualScanEnd,
        inspected.pageCount,
        ocrLang,
        setOcrProgress
      );
      setRawOcrText(rawText);
      if (parsed.entries.length === 0) {
        setShowRawOcr(true);
        setError(
          `No chapter lines matched on PDF pages ${manualScanStart}–${manualScanEnd}. Review the raw text below and click Re-parse.`
        );
      } else {
        setTocResult(parsed);
        setTocSourceLabel(
          `Read ${parsed.entries.length} entries via OCR from PDF p. ${manualScanStart}–${manualScanEnd}`
        );
        applyTocSettings(parsed, parsed.pageOffset, includeSubSections, 'ocr');
      }
    } catch (err) {
      console.error('PDF Contents scan/OCR failed:', err);
      setError('Could not read those PDF pages.');
    } finally {
      setOcrProgress(null);
    }
  };

  const handleReparseRawOcr = () => {
    if (!inspected || !rawOcrText.trim()) return;
    setError(null);
    const parsed = parseTocFromRawOcrText(
      rawOcrText,
      inspected.pageCount,
      tocResult?.tocPages ?? [],
      pageOffset
    );
    if (parsed.entries.length === 0) {
      setError(
        'No lines matched. Each chapter line should end with a page number, such as "Chapter 1 Intro 12".'
      );
      return;
    }
    setTocResult(parsed);
    setTocSourceLabel(`Parsed ${parsed.entries.length} entries from edited text`);
    applyTocSettings(parsed, pageOffset, includeSubSections, 'ocr');
  };

  useEffect(() => {
    if (!open || !inspected) return;

    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      ) {
        const hasImage = Array.from(e.clipboardData?.items ?? []).some((i) =>
          i.type.startsWith('image/')
        );
        if (!hasImage) return;
      }

      const items = Array.from(e.clipboardData?.items ?? []);
      const imageBlobs: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) imageBlobs.push(file);
        }
      }
      if (imageBlobs.length > 0) {
        e.preventDefault();
        handleOcrImages(imageBlobs);
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inspected, includeSubSections, ocrLang]);

  useEffect(() => {
    if (open && initialFile) {
      processFile(initialFile);
    }
    if (!open) {
      setInspected(null);
      setTocResult(null);
      setTocSourceLabel('');
      setRawOcrText('');
      setShowRawOcr(false);
      setOcrProgress(null);
      setError(null);
      setLoading(false);
      setPlacing(false);
    }
  }, [open, initialFile]);

  if (!open) return null;

  const hasAutoChapters = (inspected?.detectedChapters.length ?? 0) > 0;

  const applySplitMode = (mode: SplitMode, nextChunkSize = chunkSize) => {
    if (!inspected) return;
    setSplitMode(mode);
    if (mode === 'auto') {
      if (inspected.chapterSource === 'bookmarks') {
        setDrafts(inspected.detectedChapters.map((c) => ({ ...c })));
      } else if (tocResult && tocResult.entries.length > 0) {
        setDrafts(
          buildDraftsFromToc(
            tocResult.entries,
            pageOffset,
            inspected.pageCount,
            includeSubSections
          )
        );
      }
    } else if (mode === 'ocr') {
      if (tocResult && tocResult.entries.length > 0) {
        setDrafts(
          buildDraftsFromToc(
            tocResult.entries,
            pageOffset,
            inspected.pageCount,
            includeSubSections
          )
        );
      }
    } else if (mode === 'chunks') {
      setDrafts(buildAutoChunkChapters(inspected.pageCount, nextChunkSize));
    } else {
      setDrafts([
        {
          id: createId(),
          title: inspected.fileName.replace(/\.pdf$/i, ''),
          startPage: 1,
          endPage: inspected.pageCount,
          color: CHAPTER_PALETTE[0],
        },
      ]);
    }
  };

  const updateDraft = (id: string, patch: Partial<ChapterDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const addCustomDraft = () => {
    if (!inspected) return;
    const lastEnd = drafts.length > 0 ? drafts[drafts.length - 1].endPage : 0;
    const startPage = Math.min(inspected.pageCount, lastEnd + 1);
    setDrafts((prev) => [
      ...prev,
      {
        id: createId(),
        title: `Chapter ${prev.length + 1}`,
        startPage,
        endPage: inspected.pageCount,
        color: CHAPTER_PALETTE[prev.length % CHAPTER_PALETTE.length],
      },
    ]);
  };

  const handleConfirmPlace = async () => {
    if (!inspected || !activeBoardId || drafts.length === 0) return;
    setPlacing(true);
    try {
      const pdfId = createId();
      await storageRepo.savePdfBlob(
        pdfId,
        activeBoardId,
        inspected.fileName,
        inspected.buffer
      );
      registerPdfBuffer(pdfId, inspected.buffer);

      const originX = 120;
      let originY = 120;
      if (content.chapters.length > 0 || content.pages.length > 0) {
        let maxY = 0;
        for (const c of content.chapters) maxY = Math.max(maxY, c.y + c.height);
        for (const p of content.pages) maxY = Math.max(maxY, p.y + p.height);
        originY = maxY + 180;
      }

      const { chapters, pages } = buildSpreadLayout(
        pdfId,
        drafts,
        inspected.pageSizes,
        originX,
        originY,
        layoutOpts
      );

      addPdfSpread(
        {
          id: pdfId,
          fileName: inspected.fileName,
          pageCount: inspected.pageCount,
          addedAt: Date.now(),
        },
        chapters,
        pages
      );

      if (chapters.length > 0) {
        focusChapter(chapters[0], viewport.width, viewport.height);
      }

      onClose();
    } catch (err) {
      console.error('Failed to place PDF spread:', err);
      setError('Could not save this PDF locally. Check available browser storage.');
    } finally {
      setPlacing(false);
    }
  };

  const hasSubSectionsInToc = Boolean(
    tocResult?.entries.some((e) => e.isSubSection)
  );
  const showOffsetBar =
    (splitMode === 'auto' || splitMode === 'ocr') &&
    Boolean(tocResult) &&
    !(splitMode === 'auto' && inspected?.chapterSource === 'bookmarks');

  return (
    <div
      className="fixed inset-0 z-50 bg-[#192821]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[660px] max-h-[90vh] flex flex-col bg-white rounded-[10px] border border-[#d8e0da] shadow-[0_16px_48px_rgba(25,40,33,0.16)] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-4 border-b border-[#e7ece8]">
          <div>
            <h2 className="font-editorial text-[21px] font-medium text-[#192821] leading-tight">
              Open a PDF
            </h2>
            <p className="text-xs text-[#576a60] mt-0.5">
              Divide pages into chapter sheets with margin space for notes.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-[5px] text-[#83948b] hover:text-[#192821] hover:bg-[#f3f4f0] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {error && (
            <div className="p-3 rounded-[6px] bg-rose-50 border border-rose-200 text-xs text-rose-700 leading-relaxed">
              {error}
            </div>
          )}

          {!inspected && !loading && (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) processFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className="border border-dashed border-[#c8d4cc] hover:border-[#3b624f] hover:bg-[#ebf3ee]/40 rounded-[8px] p-11 text-center transition-colors cursor-pointer bg-[#f9f8f4]"
            >
              <FileUp className="w-8 h-8 text-[#576a60] mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#192821]">
                Drop a PDF here, or click to choose a file
              </p>
              <p className="text-xs text-[#576a60] mt-1">
                Kept locally on this device. Bookmarks and Contents pages are detected automatically.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) processFile(file);
                }}
                className="hidden"
              />
            </div>
          )}

          {loading && (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-[#3f5248]">
              <Loader2 className="w-6 h-6 animate-spin text-[#3b624f]" />
              <p className="text-sm font-medium">
                Reading pages and scanning for chapters...
              </p>
            </div>
          )}

          {inspected && !loading && (
            <>
              {/* Selected PDF Strip */}
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[6px] bg-[#f9f8f4] border border-[#e7ece8]">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold text-[#192821] truncate">
                    {inspected.fileName}
                  </div>
                  <div className="text-xs text-[#576a60] mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="tabular-nums">{inspected.pageCount} pages</span>
                    <span>
                      {inspected.chapterSource === 'bookmarks'
                        ? `${inspected.detectedChapters.length} chapters from bookmarks`
                        : tocSourceLabel || 'No bookmarks found'}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspected(null)}
                  className="text-xs font-medium text-[#576a60] hover:text-[#192821] px-2.5 py-1 rounded-[5px] hover:bg-[#e7ece8]/70 cursor-pointer shrink-0"
                >
                  Change file
                </button>
              </div>

              {/* Split Strategy */}
              <div className="space-y-2.5">
                <label className="block text-[12px] font-semibold text-[#192821]">
                  Break down by
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    disabled={!hasAutoChapters}
                    onClick={() => applySplitMode('auto')}
                    className={`flex flex-col items-start gap-1 p-2.5 rounded-[6px] border text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      splitMode === 'auto'
                        ? 'border-[#3b624f] bg-[#ebf3ee]/60'
                        : 'border-[#d8e0da] hover:border-[#94a3b8]'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 text-[#3b624f]" />
                    <span className="text-xs font-semibold text-[#192821]">
                      {inspected.chapterSource === 'bookmarks'
                        ? 'Bookmarks'
                        : 'Auto contents'}
                    </span>
                    <span className="text-[11px] text-[#576a60]">
                      {hasAutoChapters
                        ? `${inspected.detectedChapters.length} found`
                        : 'Not detected'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => applySplitMode('ocr')}
                    className={`flex flex-col items-start gap-1 p-2.5 rounded-[6px] border text-left transition-colors cursor-pointer ${
                      splitMode === 'ocr'
                        ? 'border-[#3b624f] bg-[#ebf3ee]/60'
                        : 'border-[#d8e0da] hover:border-[#94a3b8]'
                    }`}
                  >
                    <ImagePlus className="w-4 h-4 text-[#3b624f]" />
                    <span className="text-xs font-semibold text-[#192821]">
                      Contents OCR
                    </span>
                    <span className="text-[11px] text-[#576a60]">
                      Image or scan
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => applySplitMode('chunks', chunkSize)}
                    className={`flex flex-col items-start gap-1 p-2.5 rounded-[6px] border text-left transition-colors cursor-pointer ${
                      splitMode === 'chunks'
                        ? 'border-[#3b624f] bg-[#ebf3ee]/60'
                        : 'border-[#d8e0da] hover:border-[#94a3b8]'
                    }`}
                  >
                    <BookMarked className="w-4 h-4 text-[#3f5248]" />
                    <span className="text-xs font-semibold text-[#192821]">
                      Every N pages
                    </span>
                    <span className="text-[11px] text-[#576a60]">
                      Equal sections
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => applySplitMode('single')}
                    className={`flex flex-col items-start gap-1 p-2.5 rounded-[6px] border text-left transition-colors cursor-pointer ${
                      splitMode === 'single'
                        ? 'border-[#3b624f] bg-[#ebf3ee]/60'
                        : 'border-[#d8e0da] hover:border-[#94a3b8]'
                    }`}
                  >
                    <Layers className="w-4 h-4 text-[#3f5248]" />
                    <span className="text-xs font-semibold text-[#192821]">
                      Single sheet
                    </span>
                    <span className="text-[11px] text-[#576a60]">
                      Keep together
                    </span>
                  </button>
                </div>

                {/* Contents Image Upload / Paste + Scanned PDF OCR Panel */}
                {splitMode === 'ocr' && (
                  <div className="p-3.5 rounded-[6px] bg-[#f9f8f4] border border-[#d8e0da] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-medium text-[#192821]">
                        <Languages className="w-3.5 h-3.5 text-[#3b624f]" />
                        OCR language
                      </span>
                      <select
                        value={ocrLang}
                        onChange={(e) => setOcrLang(e.target.value as OcrLanguage)}
                        className="bg-white border border-[#d8e0da] rounded-[5px] px-2.5 py-1 text-xs font-medium text-[#192821] focus:outline-none focus:border-[#3b624f] cursor-pointer"
                      >
                        {OCR_LANGUAGE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const imgs = Array.from(e.dataTransfer.files).filter((f) =>
                          f.type.startsWith('image/')
                        );
                        if (imgs.length > 0) handleOcrImages(imgs);
                      }}
                      onClick={() => tocImageInputRef.current?.click()}
                      className="flex items-center justify-between gap-3 p-3 rounded-[6px] bg-white border border-dashed border-[#c8d4cc] hover:border-[#3b624f] cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ClipboardPaste className="w-4 h-4 text-[#3b624f] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#192821]">
                            Upload or paste (Ctrl+V) a Contents screenshot
                          </div>
                          <div className="text-[11px] text-[#576a60]">
                            Select one or more images; runs locally in your browser
                          </div>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-[5px] bg-[#192821] text-white text-[11px] font-medium shrink-0">
                        Choose image
                      </span>
                      <input
                        ref={tocImageInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => {
                          const files = Array.from(e.target.files ?? []);
                          e.target.value = '';
                          if (files.length > 0) handleOcrImages(files);
                        }}
                        className="hidden"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 text-[#3f5248]">
                        <FileSearch className="w-3.5 h-3.5 text-[#576a60] shrink-0" />
                        <span className="font-medium">Or read PDF pages</span>
                        <input
                          type="number"
                          min={1}
                          max={inspected.pageCount}
                          value={manualScanStart}
                          onChange={(e) =>
                            setManualScanStart(Math.max(1, Number(e.target.value) || 1))
                          }
                          className="w-12 bg-white border border-[#d8e0da] rounded-[5px] px-1.5 py-0.5 text-xs text-center tabular-nums"
                        />
                        <span>to</span>
                        <input
                          type="number"
                          min={manualScanStart}
                          max={inspected.pageCount}
                          value={manualScanEnd}
                          onChange={(e) =>
                            setManualScanEnd(
                              Math.max(
                                manualScanStart,
                                Number(e.target.value) || manualScanStart
                              )
                            )
                          }
                          className="w-12 bg-white border border-[#d8e0da] rounded-[5px] px-1.5 py-0.5 text-xs text-center tabular-nums"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={Boolean(ocrProgress)}
                        onClick={() => handleScanOrOcrPdfPages(true)}
                        className="px-3 py-1 rounded-[5px] bg-white border border-[#d8e0da] hover:border-[#192821] text-[#192821] text-xs font-medium disabled:opacity-50 cursor-pointer"
                      >
                        Run OCR on pages
                      </button>
                    </div>

                    {ocrProgress && (
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[11px] font-medium text-[#192821]">
                          <span className="flex items-center gap-1.5">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3b624f]" />
                            {ocrProgress.stage}
                          </span>
                          <span className="tabular-nums">
                            {Math.round(ocrProgress.progress * 100)}%
                          </span>
                        </div>
                        <div className="w-full h-1 rounded-full bg-[#e7ece8] overflow-hidden">
                          <div
                            style={{
                              width: `${Math.max(6, Math.round(ocrProgress.progress * 100))}%`,
                            }}
                            className="h-full bg-[#3b624f] transition-all duration-200"
                          />
                        </div>
                      </div>
                    )}

                    {rawOcrText && !ocrProgress && (
                      <div className="pt-2 border-t border-[#e7ece8]">
                        <button
                          type="button"
                          onClick={() => setShowRawOcr((v) => !v)}
                          className="text-[11px] font-medium text-[#3b624f] hover:underline cursor-pointer"
                        >
                          {showRawOcr ? 'Hide raw OCR text' : 'Edit raw OCR text'}
                        </button>
                        {showRawOcr && (
                          <div className="mt-2 space-y-2">
                            <textarea
                              value={rawOcrText}
                              onChange={(e) => setRawOcrText(e.target.value)}
                              rows={5}
                              className="w-full rounded-[6px] border border-[#d8e0da] bg-white p-2.5 text-[11.5px] font-mono text-[#192821] focus:outline-none focus:border-[#3b624f]"
                            />
                            <button
                              type="button"
                              onClick={handleReparseRawOcr}
                              className="flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] bg-[#192821] text-white text-[11px] font-medium cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Re-parse chapters
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* PDF Page Offset Bar */}
                {showOffsetBar && tocResult && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[6px] bg-[#ebf3ee]/60 border border-[#c4dccd] text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-[#192821] font-medium">
                        Page offset
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            applyTocSettings(
                              tocResult,
                              pageOffset - 1,
                              includeSubSections,
                              splitMode
                            )
                          }
                          className="w-6 h-6 rounded-[4px] bg-white border border-[#d8e0da] flex items-center justify-center hover:bg-[#f3f4f0] cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="min-w-[38px] text-center font-semibold text-[#192821] tabular-nums">
                          {pageOffset >= 0 ? `+${pageOffset}` : pageOffset}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            applyTocSettings(
                              tocResult,
                              pageOffset + 1,
                              includeSubSections,
                              splitMode
                            )
                          }
                          className="w-6 h-6 rounded-[4px] bg-white border border-[#d8e0da] flex items-center justify-center hover:bg-[#f3f4f0] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="text-[11px] text-[#576a60] hidden sm:inline tabular-nums">
                        Book p. 1 = PDF p. {Math.max(1, 1 + pageOffset)}
                      </span>
                    </div>

                    {hasSubSectionsInToc && (
                      <label className="flex items-center gap-1.5 text-[#192821] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={includeSubSections}
                          onChange={(e) =>
                            applyTocSettings(
                              tocResult,
                              pageOffset,
                              e.target.checked,
                              splitMode
                            )
                          }
                          className="accent-[#3b624f] rounded"
                        />
                        Include sub-sections
                      </label>
                    )}
                  </div>
                )}

                {splitMode === 'chunks' && (
                  <div className="flex items-center gap-2 pt-0.5">
                    <span className="text-xs text-[#576a60]">
                      Pages per chapter
                    </span>
                    {[3, 5, 8, 10, 15].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          setChunkSize(n);
                          applySplitMode('chunks', n);
                        }}
                        className={`px-2.5 py-1 rounded-[5px] text-xs font-medium tabular-nums cursor-pointer transition-colors ${
                          chunkSize === n
                            ? 'bg-[#192821] text-white'
                            : 'bg-[#f3f4f0] text-[#3f5248] hover:bg-[#e7ece8]'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Editable Chapter List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#192821]">
                    Chapters ({drafts.length})
                  </span>
                  <button
                    type="button"
                    onClick={addCustomDraft}
                    className="flex items-center gap-1 text-xs font-medium text-[#3b624f] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add chapter
                  </button>
                </div>

                <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                  {drafts.map((d, idx) => (
                    <div
                      key={d.id}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] bg-[#f9f8f4] border border-[#e7ece8]"
                    >
                      <button
                        type="button"
                        title="Change spine color"
                        onClick={() =>
                          updateDraft(d.id, {
                            color:
                              CHAPTER_PALETTE[
                                (CHAPTER_PALETTE.indexOf(d.color) + 1) %
                                  CHAPTER_PALETTE.length
                              ],
                          })
                        }
                        style={{ backgroundColor: d.color }}
                        className="w-1.5 h-5 rounded-xs shrink-0 cursor-pointer"
                      />
                      <input
                        value={d.title}
                        onChange={(e) => updateDraft(d.id, { title: e.target.value })}
                        placeholder={`Chapter ${idx + 1}`}
                        className="flex-1 min-w-0 bg-white border border-[#d8e0da] rounded-[5px] px-2.5 py-1 text-xs font-medium text-[#192821] focus:outline-none focus:border-[#3b624f]"
                      />
                      <div className="flex items-center gap-1 text-xs text-[#576a60] shrink-0">
                        <span>p.</span>
                        <input
                          type="number"
                          min={1}
                          max={inspected.pageCount}
                          value={d.startPage}
                          onChange={(e) =>
                            updateDraft(d.id, {
                              startPage: Math.max(
                                1,
                                Math.min(inspected.pageCount, Number(e.target.value) || 1)
                              ),
                            })
                          }
                          className="w-12 bg-white border border-[#d8e0da] rounded-[5px] px-1.5 py-1 text-xs text-center text-[#192821] tabular-nums"
                        />
                        <span>–</span>
                        <input
                          type="number"
                          min={d.startPage}
                          max={inspected.pageCount}
                          value={d.endPage}
                          onChange={(e) =>
                            updateDraft(d.id, {
                              endPage: Math.max(
                                d.startPage,
                                Math.min(
                                  inspected.pageCount,
                                  Number(e.target.value) || d.startPage
                                )
                              ),
                            })
                          }
                          className="w-12 bg-white border border-[#d8e0da] rounded-[5px] px-1.5 py-1 text-xs text-center text-[#192821] tabular-nums"
                        />
                      </div>
                      {drafts.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDrafts((prev) => prev.filter((item) => item.id !== d.id))
                          }
                          className="p-1 text-[#83948b] hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Layout Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#e7ece8]">
                <div>
                  <label className="block text-[11.5px] font-medium text-[#576a60] mb-1.5">
                    Pages per row
                  </label>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() =>
                          setLayoutOpts((o) => ({ ...o, pagesPerRow: n }))
                        }
                        className={`flex-1 py-1.5 rounded-[5px] text-xs font-medium tabular-nums cursor-pointer ${
                          layoutOpts.pagesPerRow === n
                            ? 'bg-[#192821] text-white'
                            : 'bg-[#f3f4f0] text-[#3f5248] hover:bg-[#e7ece8]'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11.5px] font-medium text-[#576a60] mb-1.5">
                    Margin width
                  </label>
                  <div className="flex gap-1">
                    {[
                      { label: 'Narrow', val: 180 },
                      { label: 'Standard', val: 360 },
                      { label: 'Wide', val: 560 },
                    ].map((m) => (
                      <button
                        key={m.label}
                        type="button"
                        onClick={() =>
                          setLayoutOpts((o) => ({ ...o, noteMarginRight: m.val }))
                        }
                        className={`flex-1 py-1.5 rounded-[5px] text-xs font-medium cursor-pointer ${
                          layoutOpts.noteMarginRight === m.val
                            ? 'bg-[#192821] text-white'
                            : 'bg-[#f3f4f0] text-[#3f5248] hover:bg-[#e7ece8]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11.5px] font-medium text-[#576a60] mb-1.5">
                    Chapter arrangement
                  </label>
                  <div className="flex gap-1">
                    {(
                      [
                        { label: 'Stacked', val: 'vertical' },
                        { label: 'Side by side', val: 'horizontal' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.val}
                        type="button"
                        onClick={() =>
                          setLayoutOpts((o) => ({ ...o, chapterFlow: f.val }))
                        }
                        className={`flex-1 py-1.5 rounded-[5px] text-xs font-medium cursor-pointer ${
                          layoutOpts.chapterFlow === f.val
                            ? 'bg-[#192821] text-white'
                            : 'bg-[#f3f4f0] text-[#3f5248] hover:bg-[#e7ece8]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-[#e7ece8] bg-[#f9f8f4]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-[6px] text-xs font-medium text-[#3f5248] hover:bg-[#e7ece8]/80 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!inspected || drafts.length === 0 || placing || Boolean(ocrProgress)}
            onClick={handleConfirmPlace}
            className="flex items-center gap-2 px-4 py-2 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            {placing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Place on desk
          </button>
        </div>
      </div>
    </div>
  );
};
