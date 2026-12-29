import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  FileText,
  Loader2,
  Pin,
  Sparkles,
  X,
} from 'lucide-react';
import { useBoardStore } from '../store/boardStore';
import { useAuthStore } from '../store/authStore';
import {
  buildChapterCheatSheetRecord,
  generateChapterCheatSheet,
  type ChapterCheatSheetResult,
  type SummaryOutputLanguage,
} from '../ai/summarizeService';
import type { ChapterFrame } from '../types/board';
import { CheatSheetBlocksView } from './CheatSheetBlocksView';

interface SummarizeChapterModalProps {
  chapter: ChapterFrame | null;
  onClose: () => void;
  onSaved?: (chapterId: string, openedInReader: boolean) => void;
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
  const [pinToMargin, setPinToMargin] = useState(true);

  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ChapterCheatSheetResult | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!chapter) return;
    setStartPage(minPage);
    setEndPage(maxPage);
    setPinToMargin(chapter.cheatSheet?.pinnedToMargin ?? true);
    setLoading(false);
    setProgressText('');
    setError(null);
    setResult(null);
    setSelectedIds(new Set());
  }, [chapter, minPage, maxPage]);

  if (!chapter) return null;

  const selectedPages = chapterPages.filter(
    (p) =>
      p.pageNumber >= Math.min(startPage, endPage) &&
      p.pageNumber <= Math.max(startPage, endPage)
  );

  const needsSignIn = isAuthConfigured && !authUser;

  const handleGenerate = async () => {
    if (selectedPages.length === 0) {
      setError('Pick at least one page in this chapter.');
      return;
    }
    setLoading(true);
    setError(null);
    setProgressText('Inspecting chapter pages...');
    try {
      const generated = await generateChapterCheatSheet({
        chapterTitle: chapter.title,
        pages: selectedPages,
        outputLanguage,
        onProgress: setProgressText,
      });
      setResult(generated);
      setSelectedIds(new Set(generated.blocks.map((b) => b.id)));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not generate cheat sheet.'
      );
    } finally {
      setLoading(false);
      setProgressText('');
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
            disabled={loading}
            onClick={onClose}
            className="p-1.5 rounded-[6px] text-[#83948b] hover:text-[#192821] hover:bg-[#e7ece8]/70 cursor-pointer disabled:opacity-40"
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-[8px] bg-[#f9f8f4] border border-[#e7ece8]">
                <div>
                  <label className="block text-[11px] font-semibold text-[#576a60] mb-1.5">
                    Pages to analyze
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
                      className="w-16 px-2 py-1 text-xs font-medium text-[#192821] bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f] tabular-nums"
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
                      className="w-16 px-2 py-1 text-xs font-medium text-[#192821] bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f] tabular-nums"
                    />
                    <span className="text-[11px] text-[#83948b] tabular-nums ml-0.5">
                      ({selectedPages.length}p)
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#576a60] mb-1.5">
                    Explanation language
                  </label>
                  <select
                    value={outputLanguage}
                    disabled={loading}
                    onChange={(e) =>
                      setOutputLanguage(e.target.value as SummaryOutputLanguage)
                    }
                    className="w-full px-2.5 py-1.5 text-xs font-medium text-[#192821] bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f]"
                  >
                    <option value="auto">Auto (match chapter)</option>
                    <option value="en">English explanations</option>
                    <option value="id">Indonesian (Bahasa Indonesia)</option>
                  </select>
                </div>
              </div>

              {selectedPages.length > 10 && !result && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-[6px] bg-[#ebf3ee]/70 border border-[#c4dccd] text-[11.5px] text-[#2f5040]">
                  <FileText className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>
                    Text PDFs read all {selectedPages.length} pages cleanly. For
                    scanned image PDFs, Spreads samples up to 10 key pages to stay
                    fast and free — narrow the range above for dense sections.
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
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-[6px] bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              {/* Loading State */}
              {loading && (
                <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-center">
                  <Loader2 className="w-6 h-6 text-[#3b624f] animate-spin" />
                  <p className="text-sm font-medium text-[#192821]">
                    {progressText || 'Building your chapter cheat sheet...'}
                  </p>
                  <p className="text-[11.5px] text-[#83948b]">
                    Organizing formulas, grammar patterns, tables, and watch-out traps...
                  </p>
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
                    <p className="text-[12.5px] text-[#3f5248] leading-relaxed bg-[#f9f8f4] border border-[#e7ece8] rounded-[6px] px-3 py-2">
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
            disabled={loading}
            onClick={onClose}
            className="px-3 py-1.5 rounded-[6px] text-xs font-medium text-[#576a60] hover:text-[#192821] hover:bg-[#e7ece8]/70 cursor-pointer disabled:opacity-40"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            {result && (
              <button
                type="button"
                disabled={loading || needsSignIn}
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
                Generate cheat sheet
              </button>
            ) : (
              <button
                type="button"
                disabled={selectedIds.size === 0}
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
