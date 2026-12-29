import React, { useEffect, useState } from 'react';
import {
  BookMarked,
  Eye,
  EyeOff,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useBoardStore } from '../store/boardStore';
import type { ChapterFrame, CheatSheetBlock } from '../types/board';
import { createId } from '../utils/geometry';
import { CheatSheetBlocksView } from './CheatSheetBlocksView';

interface CheatSheetDrawerProps {
  chapterId: string | null;
  onClose: () => void;
  onRegenerate: (chapter: ChapterFrame) => void;
}

export const CheatSheetDrawer: React.FC<CheatSheetDrawerProps> = ({
  chapterId,
  onClose,
  onRegenerate,
}) => {
  const chapters = useBoardStore((s) => s.content.chapters);
  const view = useBoardStore((s) => s.view);
  const setChapterCheatSheet = useBoardStore((s) => s.setChapterCheatSheet);
  const updateChapterCheatSheet = useBoardStore((s) => s.updateChapterCheatSheet);
  const pushToast = useBoardStore((s) => s.pushToast);

  const chapter = chapterId
    ? chapters.find((c) => c.id === chapterId) ?? null
    : null;
  const sheet = chapter?.cheatSheet ?? null;
  const isReadOnly = view === 'shared';

  const [quizMode, setQuizMode] = useState(false);
  const [revealedKeys, setRevealedKeys] = useState<Set<string>>(new Set());
  const [addingKind, setAddingKind] = useState<'none' | 'formula' | 'callout'>('none');
  const [draftExpr, setDraftExpr] = useState('');
  const [draftMeaning, setDraftMeaning] = useState('');
  const [draftExample, setDraftExample] = useState('');

  useEffect(() => {
    setQuizMode(false);
    setRevealedKeys(new Set());
    setAddingKind('none');
    setDraftExpr('');
    setDraftMeaning('');
    setDraftExample('');
  }, [chapterId]);

  useEffect(() => {
    if (!chapterId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chapterId, onClose]);

  if (!chapter || !sheet) return null;

  const toggleReveal = (key: string) => {
    setRevealedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleTogglePin = () => {
    const nextPinned = !sheet.pinnedToMargin;
    updateChapterCheatSheet(
      chapter.id,
      { pinnedToMargin: nextPinned, collapsed: false },
      true
    );
    pushToast(
      nextPinned
        ? 'Pinned cheat sheet to chapter margin'
        : 'Unpinned from canvas (still saved in Reader)',
      'info'
    );
  };

  const handleDeleteBlock = (blockId: string) => {
    const remaining = sheet.blocks.filter((b) => b.id !== blockId);
    updateChapterCheatSheet(chapter.id, { blocks: remaining }, true);
  };

  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (addingKind === 'formula') {
      const expr = draftExpr.trim();
      const meaning = draftMeaning.trim();
      if (!expr || !meaning) return;

      const existingFormulaIdx = sheet.blocks.findIndex(
        (b) => b.kind === 'formula'
      );
      let nextBlocks: CheatSheetBlock[];
      const newItem = {
        expression: expr,
        meaning,
        ...(draftExample.trim() ? { example: draftExample.trim() } : {}),
      };
      if (existingFormulaIdx !== -1) {
        nextBlocks = sheet.blocks.map((b, i) =>
          i === existingFormulaIdx && b.kind === 'formula'
            ? { ...b, items: [...b.items, newItem] }
            : b
        );
      } else {
        nextBlocks = [
          {
            id: createId(),
            kind: 'formula',
            title: 'Key Formulas & Rules',
            items: [newItem],
          },
          ...sheet.blocks,
        ];
      }
      updateChapterCheatSheet(chapter.id, { blocks: nextBlocks }, true);
      setDraftExpr('');
      setDraftMeaning('');
      setDraftExample('');
      setAddingKind('none');
      pushToast('Added rule to cheat sheet', 'success');
    } else if (addingKind === 'callout') {
      const note = draftMeaning.trim();
      if (!note) return;
      const existingCalloutIdx = sheet.blocks.findIndex(
        (b) => b.kind === 'callout'
      );
      let nextBlocks: CheatSheetBlock[];
      if (existingCalloutIdx !== -1) {
        nextBlocks = sheet.blocks.map((b, i) =>
          i === existingCalloutIdx && b.kind === 'callout'
            ? { ...b, items: [...b.items, note] }
            : b
        );
      } else {
        nextBlocks = [
          ...sheet.blocks,
          {
            id: createId(),
            kind: 'callout',
            title: 'Watch out',
            items: [note],
          },
        ];
      }
      updateChapterCheatSheet(chapter.id, { blocks: nextBlocks }, true);
      setDraftMeaning('');
      setAddingKind('none');
      pushToast('Added watch-out note', 'success');
    }
  };

  const handleDeleteSheet = () => {
    setChapterCheatSheet(chapter.id, undefined);
    pushToast(`Removed cheat sheet from "${chapter.title}" (Ctrl+Z to undo)`, 'info');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#192821]/30 backdrop-blur-[1.5px] flex justify-end"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full sm:max-w-[500px] h-full bg-white border-l border-[#d8e0da] shadow-[-12px_0_40px_rgba(25,40,33,0.12)] flex flex-col overflow-hidden">
        {/* Top chapter spine accent */}
        <div style={{ backgroundColor: chapter.color }} className="h-[3px] w-full shrink-0" />

        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-[#e7ece8] bg-[#f9f8f4] shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <BookMarked className="w-4 h-4 text-[#3b624f] shrink-0" />
                <span className="px-2 py-0.5 rounded bg-[#ebf3ee] border border-[#c4dccd] text-[11px] font-semibold text-[#2f5040]">
                  {sheet.subject}
                </span>
                {sheet.pageRangeLabel && (
                  <span className="text-[11.5px] text-[#83948b] tabular-nums">
                    {sheet.pageRangeLabel}
                  </span>
                )}
              </div>
              <h2 className="font-editorial text-[21px] font-medium text-[#192821] leading-snug truncate">
                {chapter.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-[6px] text-[#83948b] hover:text-[#192821] hover:bg-[#e7ece8]/70 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Action Bar */}
          <div className="mt-3 flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setQuizMode((q) => !q);
                setRevealedKeys(new Set());
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border text-xs font-medium transition-colors cursor-pointer ${
                quizMode
                  ? 'bg-[#192821] border-[#192821] text-white'
                  : 'bg-white border-[#d8e0da] text-[#3f5248] hover:bg-[#f3f4f0]'
              }`}
            >
              {quizMode ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" />
              )}
              {quizMode ? 'Exit self-quiz' : 'Self-quiz'}
            </button>

            {quizMode && revealedKeys.size > 0 && (
              <button
                type="button"
                onClick={() => setRevealedKeys(new Set())}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#d8e0da] bg-white hover:bg-[#f3f4f0] text-xs font-medium text-[#3f5248] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Hide all
              </button>
            )}

            {!isReadOnly && (
              <>
                <button
                  type="button"
                  onClick={handleTogglePin}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] border text-xs font-medium transition-colors cursor-pointer ${
                    sheet.pinnedToMargin
                      ? 'bg-[#ebf3ee] border-[#c4dccd] text-[#2f5040]'
                      : 'bg-white border-[#d8e0da] text-[#3f5248] hover:bg-[#f3f4f0]'
                  }`}
                >
                  {sheet.pinnedToMargin ? (
                    <Pin className="w-3.5 h-3.5" />
                  ) : (
                    <PinOff className="w-3.5 h-3.5" />
                  )}
                  {sheet.pinnedToMargin ? 'Pinned on desk' : 'Pin to desk'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setAddingKind((k) => (k === 'none' ? 'formula' : 'none'))
                  }
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#d8e0da] bg-white hover:bg-[#f3f4f0] text-xs font-medium text-[#3f5248] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add rule
                </button>

                <button
                  type="button"
                  title="Regenerate cheat sheet with AI"
                  onClick={() => {
                    onClose();
                    onRegenerate(chapter);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-[6px] border border-[#d8e0da] bg-white hover:bg-[#f3f4f0] text-xs font-medium text-[#3f5248] cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#3b624f]" />
                  Regenerate
                </button>
              </>
            )}
          </div>
        </div>

        {/* Scrollable Study Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {quizMode && (
            <div className="px-3 py-2 rounded-[6px] bg-[#ebf3ee] border border-[#c4dccd] text-[12px] text-[#2f5040]">
              Self-quiz active — tap any blurred explanation, meaning, or row to
              reveal it.
            </div>
          )}

          {/* Optional inline "Add custom rule" form */}
          {!isReadOnly && addingKind !== 'none' && (
            <form
              onSubmit={handleAddCustomItem}
              className="p-3.5 rounded-[8px] bg-[#f9f8f4] border border-[#d8e0da] space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1 p-0.5 rounded-[5px] bg-[#e7ece8]">
                  <button
                    type="button"
                    onClick={() => setAddingKind('formula')}
                    className={`px-2 py-1 rounded-[4px] text-[11px] font-medium cursor-pointer ${
                      addingKind === 'formula'
                        ? 'bg-white text-[#192821] shadow-xs'
                        : 'text-[#576a60]'
                    }`}
                  >
                    Formula / Grammar
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddingKind('callout')}
                    className={`px-2 py-1 rounded-[4px] text-[11px] font-medium cursor-pointer ${
                      addingKind === 'callout'
                        ? 'bg-white text-[#192821] shadow-xs'
                        : 'text-[#576a60]'
                    }`}
                  >
                    Watch-out tip
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setAddingKind('none')}
                  className="text-xs text-[#83948b] hover:text-[#192821] cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              {addingKind === 'formula' ? (
                <>
                  <input
                    autoFocus
                    value={draftExpr}
                    onChange={(e) => setDraftExpr(e.target.value)}
                    placeholder="Formula or pattern (e.g. have/has + V3, or a² + b² = c²)"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f]"
                  />
                  <input
                    value={draftMeaning}
                    onChange={(e) => setDraftMeaning(e.target.value)}
                    placeholder="Meaning or when to use it"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f]"
                  />
                  <input
                    value={draftExample}
                    onChange={(e) => setDraftExample(e.target.value)}
                    placeholder="Short example (optional)"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f]"
                  />
                </>
              ) : (
                <input
                  autoFocus
                  value={draftMeaning}
                  onChange={(e) => setDraftMeaning(e.target.value)}
                  placeholder="Common mistake or exception to remember"
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#d8e0da] rounded-[5px] focus:outline-none focus:border-[#3b624f]"
                />
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-[5px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold cursor-pointer"
                >
                  Save to sheet
                </button>
              </div>
            </form>
          )}

          {sheet.summary && (
            <p className="text-[13px] text-[#3f5248] leading-relaxed bg-[#f9f8f4] border border-[#e7ece8] rounded-[6px] px-3.5 py-2.5">
              {sheet.summary}
            </p>
          )}

          {sheet.blocks.length === 0 ? (
            <div className="rounded-[8px] border border-dashed border-[#c8d4cc] bg-[#f9f8f4] p-6 text-center text-xs text-[#576a60]">
              All sections were removed. Click <strong>Add rule</strong> or{' '}
              <strong>Regenerate</strong> above to rebuild this cheat sheet.
            </div>
          ) : (
            <CheatSheetBlocksView
              blocks={sheet.blocks}
              quizMode={quizMode}
              revealedKeys={revealedKeys}
              onToggleReveal={toggleReveal}
              editable={!isReadOnly && !quizMode}
              onDeleteBlock={handleDeleteBlock}
            />
          )}
        </div>

        {/* Footer */}
        {!isReadOnly && (
          <div className="px-5 py-3 border-t border-[#e7ece8] bg-[#f9f8f4] flex items-center justify-between text-xs shrink-0">
            <button
              type="button"
              onClick={handleDeleteSheet}
              className="flex items-center gap-1.5 text-rose-600 hover:text-rose-700 font-medium cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove cheat sheet
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-[6px] bg-[#192821] hover:bg-[#2a3f35] text-white font-medium cursor-pointer"
            >
              Done
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
