import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  FileText,
  Loader2,
  Pin,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { useBoardStore } from '../store/boardStore';
import { useAuthStore } from '../store/authStore';
import {
  buildChapterCheatSheetRecord,
  generateChapterCheatSheet,
  type ChapterCheatSheetResult,
  type SummaryOutputLanguage,
  type SummaryProgressUpdate,
  type SummarySpeedMode,
} from '../ai/summarizeService';
import type { ChapterFrame } from '../types/board';
import { CheatSheetBlocksView } from './CheatSheetBlocksView';

interface SummarizeChapterModalProps {
  chapter: ChapterFrame | null;
  onClose: () => void;
  onSaved?: (chapterId: string, openedInReader: boolean) => void;
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const SummarizeChapterModal: React.FC<SummarizeChapterModalProps> = ({
  chapter,
  onClose,
  onSaved,
}) => {
  const content = useBoardStore((s) => s.content);
  const setChapterCheatSheet = useBoardStore((s) => s.setChapterCheatSheet);
  const pushToast = useBoardStore((s) => s.pushToast);
  const authUser = useAuthStore((s) => s.user);
  const isAuthConfigured = useAuthStore((s) => s.configured);

  const chapterPages = useMemo(() => {
    if (!chapter) return [];
    return content.pages
      .filter((p) => p.chapterId === chapter.id)
      .sort((a, b) => a.pageNumber - b.pageNumber);
  }, [chapter, content.pages]);

  const minPage = chapterPages[0]?.pageNumber ?? 1;
  const maxPage = chapterPages[chapterPages.length - 1]?.pageNumber ?? 1;

  const [startPage, setStartPage] = useState(minPage);
  const [endPage, setEndPage] = useState(maxPage);
  const [outputLanguage, setOutputLanguage] =
    useState<SummaryOutputLanguage>('auto');
  const [speedMode, setSpeedMode] = useState<SummarySpeedMode>('balanced');
  const [pinToMargin, setPinToMargin] = useState(true);

  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<SummaryProgressUpdate>({
    step: 'reading',
    label: 'Opening chapter pages...',
    percent: 4,
  });
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ChapterCheatSheetResult | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!chapter) return;
    abortRef.current?.abort();
    abortRef.current = null;
    setStartPage(minPage);
    setEndPage(maxPage);
    setPinToMargin(chapter.cheatSheet?.pinnedToMargin ?? true);
    setLoading(false);
    setElapsedSec(0);
    setError(null);
    setResult(null);
    setSelectedIds(new Set());
  }, [chapter, minPage, maxPage]);

  // Live elapsed timer + gentle asymptotic progress advancement while waiting on Gemini
  useEffect(() => {
    if (!loading) return;
    setElapsedSec(0);
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      const sec = Math.floor((Date.now() - startedAt) / 1000);
      setElapsedSec(sec);
      setProgress((prev) => {
        if (prev.step !== 'ai') return prev;
        // Gently ease from 46% up to 92% scaled to the selected mode so the bar never freezes
        const tau = speedMode === 'fast' ? 14 : 65;
        const target = Math.min(92, Math.round(46 + 46 * (1 - Math.exp(-sec / tau))));
        if (target <= prev.percent) return prev;
        return { ...prev, percent: target };
      });
    }, 500);
    return () => window.clearInterval(id);
  }, [loading, speedMode]);

  // Abort any in-flight request if modal unmounts
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!chapter) return null;

  const selectedPages = chapterPages.filter(
    (p) =>
      p.pageNumber >= Math.min(startPage, endPage) &&
      p.pageNumber <= Math.max(startPage, endPage)
  );

  const needsSignIn = isAuthConfigured && !authUser;

  const handleCancelOrClose = () => {
    if (loading) {
      abortRef.current?.abort();
      abortRef.current = null;
      setLoading(false);
      setError(null);
      return;
    }
    onClose();
  };

  const handleGenerate = async (overrideSpeed?: SummarySpeedMode) => {
    if (selectedPages.length === 0) {
      setError('Pick at least one page in this chapter.');
      return;
    }
    const activeSpeed = overrideSpeed ?? speedMode;
    if (overrideSpeed) setSpeedMode(overrideSpeed);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    setProgress({
      step: 'reading',
      label: 'Opening chapter PDF...',
      percent: 4,
    });

    try {
      const generated = await generateChapterCheatSheet({
        chapterTitle: chapter.title,
        pages: selectedPages,
        outputLanguage,
        speed: activeSpeed,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setResult(generated);
      setSelectedIds(new Set(generated.blocks.map((b) => b.id)));
    } catch (err) {
      if (
        err instanceof DOMException && err.name === 'AbortError'
      ) {
        // User cancelled cleanly
        return;
      }
      setError(
        err instanceof Error ? err.message : 'Could not generate cheat sheet.'
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setLoading(false);
    }
  };

  const toggleBlock = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveCheatSheet = () => {
    if (!result) return;
    const chosenBlocks = result.blocks.filter((b) => selectedIds.has(b.id));
    if (chosenBlocks.length === 0) {
      pushToast('Select at least one section to save.', 'info');
      return;
    }

    const { cheatSheet, neededChapterWidth } = buildChapterCheatSheetRecord({
      result,
      selectedBlocks: chosenBlocks,
      chapter,
      chapterPages,
      pinnedToMargin: pinToMargin,
    });

    setChapterCheatSheet(chapter.id, cheatSheet, neededChapterWidth);
    pushToast(
      pinToMargin
        ? `Pinned cheat sheet to "${chapter.title}" margin`
        : `Saved cheat sheet for "${chapter.title}"`,
      'success'
    );
    const savedChapterId = chapter.id;
    onClose();
    onSaved?.(savedChapterId, !pinToMargin);
  };

  const stepIndex =
    progress.step === 'reading' ? 0 : progress.step === 'ai' ? 1 : 2;

  const aiStageHint =
    progress.step !== 'ai'
      ? progress.detail
      : speedMode === 'fast'
        ? elapsedSec >= 20
          ? 'Almost ready — finalizing your study sheet...'
          : elapsedSec >= 8
            ? 'Extracting formulas, vocabulary, and key rules...'
            : progress.detail
        : elapsedSec >= 120
          ? 'Deep analysis almost finished — building final structured sheet...'
          : elapsedSec >= 55
            ? 'Still working cleanly — reviewing every page for grammar, formulas & tables...'
            : elapsedSec >= 18
              ? 'Extracting exact rules, examples, and common mistakes (usually 1–3 min)...'
              : progress.detail;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#192821]/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div className="w-full max-w-[640px] max-h-[90vh] flex flex-col rounded-[10px] bg-white border border-[#d8e0da] shadow-[0_18px_48px_rgba(25,40,33,0.18)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e7ece8] bg-[#f9f8f4]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-[7px] bg-[#ebf3ee] border border-[#c4dccd] flex items-center justify-center text-[#3b624f] shrink-0">
              <BookMarked className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-editorial text-[19px] font-medium text-[#192821] leading-tight truncate">
                Chapter Cheat Sheet
              </h2>
              <p className="text-[11.5px] text-[#576a60] truncate">
                {chapter.title} ({chapterPages.length} page
                {chapterPages.length === 1 ? '' : 's'})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancelOrClose}
            title={loading ? 'Cancel generation' : 'Close'}
            className="p-1.5 rounded-[6px] text-[#83948b] hover:text-[#192821] hover:bg-[#e7ece8]/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {chapterPages.length === 0 ? (
            <div className="rounded-[8px] border border-[#e7ece8] bg-[#f9f8f4] p-4 text-sm text-[#576a60]">
              This section has no PDF pages attached yet. Open a PDF to build a
              chapter cheat sheet.
            </div>
          ) : (
            <>
              {/* Options Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-[8px] bg-[#f9f8f4] border border-[#e7ece8]">
                <div>
                  <label className="block text-[11px] font-semibold text-[#576a60] mb-1.5">
                    Pages
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={minPage}
                      max={maxPage}
                      value={startPage}
                      disabled={loading}
                      onChange={(e) =>
                        setStartPage(
                          Math.max(
                            minPage,
                            Math.min(maxPage, Number(e.target.value) || minPage)
                          )
                        )
                      }
                      className="w-14 px-2 py-1 text-xs font-medium text-[#192821] bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f] tabular-nums"
                    />
                    <span className="text-xs text-[#83948b]">to</span>
                    <input
                      type="number"
                      min={minPage}
                      max={maxPage}
                      value={endPage}
                      disabled={loading}
                      onChange={(e) =>
                        setEndPage(
                          Math.max(
                            minPage,
                            Math.min(maxPage, Number(e.target.value) || maxPage)
                          )
                        )
                      }
                      className="w-14 px-2 py-1 text-xs font-medium text-[#192821] bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f] tabular-nums"
                    />
                    <span className="text-[11px] text-[#83948b] tabular-nums">
                      ({selectedPages.length}p)
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#576a60] mb-1.5">
                    Language
                  </label>
                  <select
                    value={outputLanguage}
                    disabled={loading}
                    onChange={(e) =>
                      setOutputLanguage(e.target.value as SummaryOutputLanguage)
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-medium text-[#192821] bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f]"
                  >
                    <option value="auto">Auto (match book)</option>
                    <option value="en">English</option>
                    <option value="id">Indonesian</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#576a60] mb-1.5">
                    Quality
                  </label>
                  <select
                    value={speedMode}
                    disabled={loading}
                    onChange={(e) =>
                      setSpeedMode(e.target.value as SummarySpeedMode)
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-medium text-[#192821] bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f]"
                  >
                    <option value="balanced">Best quality (1–3 min)</option>
                    <option value="fast">Fast (~10–25s)</option>
                  </select>
                </div>
              </div>

              {selectedPages.length > 24 && !result && !loading && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-[6px] bg-[#ebf3ee]/70 border border-[#c4dccd] text-[11.5px] text-[#2f5040]">
                  <FileText className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>
                    Text PDFs read all {selectedPages.length} pages cleanly. For
                    scanned image PDFs, Spreads stitches up to 24 pages (12
                    spreads) in one request — narrow the range above for extra-long
                    chapters.
                  </span>
                </div>
              )}

              {needsSignIn && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-[6px] bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
                  <span>
                    Sign in with Google on the Desks page first to generate AI
                    chapter cheat sheets.
                  </span>
                </div>
              )}

              {error && (
                <div className="flex items-start justify-between gap-3 px-3.5 py-2.5 rounded-[6px] bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
                    <span>{error}</span>
                  </div>
                  {speedMode !== 'fast' && !loading && (
                    <button
                      type="button"
                      onClick={() => void handleGenerate('fast')}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-[5px] bg-white border border-rose-200 hover:bg-rose-100/60 text-rose-900 font-semibold whitespace-nowrap cursor-pointer shrink-0"
                    >
                      <Zap className="w-3 h-3" />
                      Try Fast
                    </button>
                  )}
                </div>
              )}

              {/* Live Multi-Step Progress View (never looks frozen) */}
              {loading && (
                <div className="rounded-[9px] border border-[#dce4de] bg-[#f9f8f4] p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Loader2 className="w-4 h-4 text-[#3b624f] animate-spin shrink-0" />
                      <span className="text-[13px] font-semibold text-[#192821] truncate">
                        {progress.label}
                      </span>
                    </div>
                    <span className="text-xs font-medium text-[#576a60] tabular-nums shrink-0">
                      {formatElapsed(elapsedSec)}
                    </span>
                  </div>

                  {/* Smooth Progress Bar */}
                  <div className="h-1.5 w-full rounded-full bg-[#e3eae5] overflow-hidden">
                    <div
                      style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }}
                      className="h-full rounded-full bg-[#3b624f] transition-[width] duration-500 ease-out"
                    />
                  </div>

                  {/* 3-Step Checklist */}
                  <div className="space-y-2">
                    {[
                      {
                        title: 'Read chapter pages',
                        sub:
                          stepIndex === 0
                            ? progress.detail || `Scanning ${selectedPages.length} pages locally`
                            : `${selectedPages.length} pages prepared`,
                      },
                      {
                        title: 'Extract formulas, grammar & lookup tables',
                        sub:
                          stepIndex === 1
                            ? aiStageHint
                            : stepIndex > 1
                              ? 'AI response received'
                              : 'Waiting to send to Gemini',
                      },
                      {
                        title: 'Format study reference sheet',
                        sub:
                          stepIndex === 2
                            ? 'Organizing sections for preview...'
                            : 'Ready in a moment',
                      },
                    ].map((s, idx) => {
                      const done = idx < stepIndex;
                      const active = idx === stepIndex;
                      return (
                        <div
                          key={s.title}
                          className={`flex items-start gap-2.5 text-xs ${
                            done || active ? 'text-[#192821]' : 'text-[#8a9b92]'
                          }`}
                        >
                          <span
                            className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                              done
                                ? 'bg-[#3b624f] text-white'
                                : active
                                  ? 'border-2 border-[#3b624f] bg-white'
                                  : 'border border-[#c8d4cc] bg-white'
                            }`}
                          >
                            {done ? (
                              <Check className="w-2.5 h-2.5" />
                            ) : active ? (
                              <span className="w-1.5 h-1.5 rounded-full bg-[#3b624f] animate-pulse" />
                            ) : null}
                          </span>
                          <div className="min-w-0">
                            <div className={active ? 'font-semibold' : 'font-medium'}>
                              {s.title}
                            </div>
                            {s.sub && (
                              <div className="text-[11px] text-[#6c7e74] mt-0.5">
                                {s.sub}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Structured Reference Preview */}
              {!loading && result && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-[#ebf3ee] border border-[#c4dccd] text-[11px] font-semibold text-[#2f5040]">
                        {result.subject}
                      </span>
                      <span className="text-[11px] text-[#83948b]">
                        {result.extractionMode === 'vision'
                          ? `Scanned vision (${result.pagesAnalyzed}p)`
                          : `Text (${result.pagesAnalyzed}p)`}
                        {result.usage?.totalTokens
                          ? ` — ${result.usage.totalTokens.toLocaleString()} tokens`
                          : ''}
                      </span>
                    </div>

                    <label className="flex items-center gap-1.5 text-xs font-medium text-[#3f5248] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={pinToMargin}
                        onChange={(e) => setPinToMargin(e.target.checked)}
                        className="rounded border-[#c8d4cc] accent-[#3b624f]"
                      />
                      <Pin className="w-3.5 h-3.5 text-[#3b624f]" />
                      Pin on chapter margin
                    </label>
                  </div>

                  {result.summary && (
                    <p className="text-[12.5px] text-[#3f5248] leading-relaxed">
                      {result.summary}
                    </p>
                  )}

                  <div className="space-y-2.5">
                    {result.blocks.map((block) => {
                      const checked = selectedIds.has(block.id);
                      return (
                        <div
                          key={block.id}
                          className={`rounded-[8px] border p-3 transition-colors ${
                            checked
                              ? 'bg-white border-[#c4dccd]'
                              : 'bg-[#f9f8f4] border-[#e7ece8] opacity-55'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-2">
                            <button
                              type="button"
                              onClick={() => toggleBlock(block.id)}
                              className="flex items-center gap-2 text-xs font-medium text-[#576a60] hover:text-[#192821] cursor-pointer"
                            >
                              <span
                                className={`w-4 h-4 rounded-[4px] border flex items-center justify-center ${
                                  checked
                                    ? 'bg-[#3b624f] border-[#3b624f] text-white'
                                    : 'bg-white border-[#c8d4cc]'
                                }`}
                              >
                                {checked && <Check className="w-3 h-3" />}
                              </span>
                              <span>{checked ? 'Included' : 'Excluded'}</span>
                            </button>
                          </div>
                          <CheatSheetBlocksView blocks={[block]} compact />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {!loading && !result && !error && (
                <div className="rounded-[8px] border border-dashed border-[#c8d4cc] bg-[#f9f8f4] px-4 py-5 text-center space-y-1.5">
                  <p className="text-[13px] font-medium text-[#192821]">
                    Structured formulas, grammar patterns, lookup tables &amp; exam traps
                  </p>
                  <p className="text-[12px] text-[#576a60]">
                    Pins cleanly beside this chapter as a formatted reference plate and
                    opens anytime in the full Reader with tap-to-hide self-quiz.
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-[#e7ece8] bg-[#f9f8f4]">
          <button
            type="button"
            onClick={handleCancelOrClose}
            className="px-3 py-1.5 rounded-[6px] text-xs font-medium text-[#576a60] hover:text-[#192821] hover:bg-[#e7ece8]/70 cursor-pointer"
          >
            {loading ? 'Cancel generation' : 'Cancel'}
          </button>

          <div className="flex items-center gap-2">
            {result && !loading && (
              <button
                type="button"
                disabled={needsSignIn}
                onClick={() => void handleGenerate()}
                className="px-3 py-1.5 rounded-[6px] border border-[#d8e0da] bg-white hover:bg-[#f3f4f0] text-xs font-medium text-[#3f5248] cursor-pointer disabled:opacity-40"
              >
                Regenerate
              </button>
            )}

            {!result ? (
              <button
                type="button"
                disabled={loading || chapterPages.length === 0 || needsSignIn}
                onClick={() => void handleGenerate()}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {loading ? 'Generating...' : 'Generate cheat sheet'}
              </button>
            ) : (
              <button
                type="button"
                disabled={loading || selectedIds.size === 0}
                onClick={handleSaveCheatSheet}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40"
              >
                {pinToMargin ? 'Pin cheat sheet' : 'Save to reader'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
