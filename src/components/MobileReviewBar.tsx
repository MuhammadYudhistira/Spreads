import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Hand,
  Highlighter,
  Maximize2,
  Pencil,
  PenTool,
  StickyNote,
  Undo2,
} from 'lucide-react';
import { useBoardStore } from '../store/boardStore';
import { screenToWorld } from '../utils/geometry';

interface MobileReviewBarProps {
  viewport: { width: number; height: number };
}

export const MobileReviewBar: React.FC<MobileReviewBarProps> = ({ viewport }) => {
  const view = useBoardStore((s) => s.view);
  const reviewMode = useBoardStore((s) => s.reviewMode);
  const camera = useBoardStore((s) => s.camera);
  const content = useBoardStore((s) => s.content);
  const tool = useBoardStore((s) => s.tool);
  const canUndo = useBoardStore((s) => s.past.length > 0);

  const setReviewMode = useBoardStore((s) => s.setReviewMode);
  const setTool = useBoardStore((s) => s.setTool);
  const setSidebarOpen = useBoardStore((s) => s.setSidebarOpen);
  const focusChapter = useBoardStore((s) => s.focusChapter);
  const fitAllContent = useBoardStore((s) => s.fitAllContent);
  const undo = useBoardStore((s) => s.undo);

  const [chapterIdx, setChapterIdx] = useState(0);
  const chapters = content.chapters;

  useEffect(() => {
    if (chapterIdx >= chapters.length) {
      setChapterIdx(0);
    }
  }, [chapterIdx, chapters.length]);

  const findNearestChapterIndex = () => {
    if (chapters.length === 0) return 0;
    const center = screenToWorld(viewport.width / 2, viewport.height / 2, camera);
    const insideIdx = chapters.findIndex(
      (ch) =>
        center.x >= ch.x &&
        center.x <= ch.x + ch.width &&
        center.y >= ch.y &&
        center.y <= ch.y + ch.height
    );
    if (insideIdx >= 0) return insideIdx;
    let bestIdx = 0;
    let bestDist = Infinity;
    chapters.forEach((ch, idx) => {
      const cx = ch.x + ch.width / 2;
      const cy = ch.y + ch.height / 2;
      const distSq = (cx - center.x) ** 2 + (cy - center.y) ** 2;
      if (distSq < bestDist) {
        bestDist = distSq;
        bestIdx = idx;
      }
    });
    return bestIdx;
  };

  const goToChapter = (nextIdx: number) => {
    if (chapters.length === 0) return;
    const clamped = ((nextIdx % chapters.length) + chapters.length) % chapters.length;
    setChapterIdx(clamped);
    focusChapter(chapters[clamped], viewport.width, viewport.height);
  };

  // Chapter-by-Chapter Review Pill (shown in Review Mode or Shared Read-Only view)
  if (reviewMode || view === 'shared') {
    const activeCh = chapters[chapterIdx];

    return (
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 max-w-[94vw]">
        <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-[12px] bg-white/95 backdrop-blur-md border border-[#d8e0da] shadow-[0_8px_24px_rgba(25,40,33,0.12)]">
          {chapters.length > 0 ? (
            <>
              <button
                type="button"
                title="Previous chapter"
                onClick={() => goToChapter(chapterIdx - 1)}
                className="w-8 h-8 rounded-[7px] flex items-center justify-center text-[#192821] hover:bg-[#f3f4f0] cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[7px] hover:bg-[#f3f4f0] text-left min-w-0 max-w-[200px] sm:max-w-[260px] cursor-pointer"
              >
                {activeCh && (
                  <span
                    style={{ backgroundColor: activeCh.color }}
                    className="w-1.5 h-4 rounded-xs shrink-0"
                  />
                )}
                <span className="text-xs font-semibold text-[#192821] truncate">
                  {activeCh?.title ?? 'Chapters'}
                </span>
                <span className="text-[11px] text-[#576a60] tabular-nums shrink-0">
                  {chapterIdx + 1}/{chapters.length}
                </span>
              </button>

              <button
                type="button"
                title="Next chapter"
                onClick={() => goToChapter(chapterIdx + 1)}
                className="w-8 h-8 rounded-[7px] flex items-center justify-center text-[#192821] hover:bg-[#f3f4f0] cursor-pointer shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <span className="px-2.5 text-xs font-medium text-[#576a60]">
              Review mode
            </span>
          )}

          <div className="w-px h-5 bg-[#e7ece8]" />

          <button
            type="button"
            title="Fit all chapters"
            onClick={() => fitAllContent(viewport.width, viewport.height)}
            className="w-8 h-8 rounded-[7px] flex items-center justify-center text-[#3f5248] hover:bg-[#f3f4f0] cursor-pointer shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          {view !== 'shared' && (
            <button
              type="button"
              onClick={() => setReviewMode(false)}
              className="flex items-center gap-1.5 px-3 h-8 rounded-[7px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // Mobile-only compact bottom thumb dock (<768px) for quick phone review & note-taking
  return (
    <div className="md:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-30 max-w-[94vw]">
      <div className="flex items-center gap-1 p-1 rounded-[12px] bg-white/95 backdrop-blur-md border border-[#d8e0da] shadow-[0_6px_20px_rgba(25,40,33,0.10)]">
        {[
          { id: 'pan' as const, icon: Hand, label: 'Pan' },
          { id: 'pen' as const, icon: PenTool, label: 'Pen' },
          { id: 'highlighter' as const, icon: Highlighter, label: 'Highlight' },
          { id: 'note' as const, icon: StickyNote, label: 'Note' },
        ].map((item) => {
          const Icon = item.icon;
          const active = tool === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              onClick={() => setTool(item.id)}
              className={`w-9 h-9 rounded-[7px] flex items-center justify-center cursor-pointer transition-colors ${
                active
                  ? 'bg-[#192821] text-white'
                  : 'text-[#3f5248] hover:bg-[#f3f4f0]'
              }`}
            >
              <Icon className="w-4 h-4" />
            </button>
          );
        })}

        <button
          type="button"
          aria-label="Undo"
          disabled={!canUndo}
          onClick={undo}
          className="w-9 h-9 rounded-[7px] flex items-center justify-center text-[#3f5248] hover:bg-[#f3f4f0] disabled:opacity-30 cursor-pointer"
        >
          <Undo2 className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-[#e7ece8]" />

        <button
          type="button"
          title="Enter Phone Review Mode"
          onClick={() => {
            if (chapters.length > 0) {
              setChapterIdx(findNearestChapterIndex());
            }
            setReviewMode(true);
          }}
          className="flex items-center gap-1 px-2.5 h-9 rounded-[7px] bg-[#ebf3ee] text-[#2f5040] text-xs font-semibold cursor-pointer"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Read</span>
        </button>
      </div>
    </div>
  );
};
