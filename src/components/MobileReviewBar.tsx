import React, { useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Eraser,
  FileText,
  Hand,
  Highlighter,
  Maximize2,
  Pencil,
  PenTool,
  StickyNote,
  Type,
  Undo2,
} from 'lucide-react';
import {
  HIGHLIGHTER_COLORS,
  NOTE_COLORS,
  PEN_COLORS,
  type ChapterFrame,
} from '../types/board';
import { useBoardStore } from '../store/boardStore';
import { screenToWorld } from '../utils/geometry';

interface MobileReviewBarProps {
  viewport: { width: number; height: number };
  onOpenCheatSheet?: (chapter: ChapterFrame) => void;
}

const MOBILE_PEN_SIZES = [
  { label: 'Fine', value: 1.2, dot: 4 },
  { label: 'Med', value: 2.2, dot: 6 },
  { label: 'Bold', value: 4.0, dot: 8 },
];

export const MobileReviewBar: React.FC<MobileReviewBarProps> = ({
  viewport,
  onOpenCheatSheet,
}) => {
  const view = useBoardStore((s) => s.view);
  const reviewMode = useBoardStore((s) => s.reviewMode);
  const camera = useBoardStore((s) => s.camera);
  const content = useBoardStore((s) => s.content);
  const tool = useBoardStore((s) => s.tool);
  const canUndo = useBoardStore((s) => s.past.length > 0);

  const penColor = useBoardStore((s) => s.penColor);
  const penSize = useBoardStore((s) => s.penSize);
  const highlighterColor = useBoardStore((s) => s.highlighterColor);
  const textColor = useBoardStore((s) => s.textColor);
  const noteColor = useBoardStore((s) => s.noteColor);

  const setReviewMode = useBoardStore((s) => s.setReviewMode);
  const setTool = useBoardStore((s) => s.setTool);
  const setPenColor = useBoardStore((s) => s.setPenColor);
  const setPenSize = useBoardStore((s) => s.setPenSize);
  const setHighlighterColor = useBoardStore((s) => s.setHighlighterColor);
  const setTextColor = useBoardStore((s) => s.setTextColor);
  const setNoteColor = useBoardStore((s) => s.setNoteColor);
  const setSidebarOpen = useBoardStore((s) => s.setSidebarOpen);
  const focusChapter = useBoardStore((s) => s.focusChapter);
  const focusPage = useBoardStore((s) => s.focusPage);
  const fitAllContent = useBoardStore((s) => s.fitAllContent);
  const undo = useBoardStore((s) => s.undo);

  const [includeMargin, setIncludeMargin] = useState(false);
  const lastSteppedRef = useRef<{
    idx: number;
    camX: number;
    camY: number;
    zoom: number;
  } | null>(null);

  const chapters = content.chapters;
  const pages = content.pages;

  // Map chapterId -> chapter color/title for compact pill display
  const chapterMap = useMemo(() => {
    const map = new Map<string, (typeof chapters)[number]>();
    for (const ch of chapters) map.set(ch.id, ch);
    return map;
  }, [chapters]);

  // Continuously infer which page is closest to the viewport center (no camera jump)
  const activePageIdx = useMemo(() => {
    if (pages.length === 0) return -1;

    // If the camera is still where stepPage/toggleMarginFraming just placed it, honor that exact index
    const stepped = lastSteppedRef.current;
    if (
      stepped &&
      stepped.idx >= 0 &&
      stepped.idx < pages.length &&
      Math.abs(stepped.camX - camera.x) < 2 &&
      Math.abs(stepped.camY - camera.y) < 2 &&
      Math.abs(stepped.zoom - camera.zoom) < 0.005
    ) {
      return stepped.idx;
    }

    const center = screenToWorld(viewport.width / 2, viewport.height / 2, camera);

    // Pass 1: strict page rectangle containment (prevents side-by-side pages from stealing index)
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      if (
        center.x >= p.x &&
        center.x <= p.x + p.width &&
        center.y >= p.y &&
        center.y <= p.y + p.height
      ) {
        return i;
      }
    }

    // Pass 2: closest page center when viewport center sits in a margin or gap
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const cx = p.x + p.width / 2;
      const cy = p.y + p.height / 2;
      const d = (cx - center.x) ** 2 + (cy - center.y) ** 2;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }, [camera, pages, viewport.height, viewport.width]);

  // Continuously infer nearest chapter when there are no PDF pages
  const activeChapterIdx = useMemo(() => {
    if (chapters.length === 0) return -1;
    const center = screenToWorld(viewport.width / 2, viewport.height / 2, camera);
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < chapters.length; i++) {
      const ch = chapters[i];
      if (
        center.x >= ch.x &&
        center.x <= ch.x + ch.width &&
        center.y >= ch.y &&
        center.y <= ch.y + ch.height
      ) {
        return i;
      }
      const cx = ch.x + ch.width / 2;
      const cy = ch.y + ch.height / 2;
      const d = (cx - center.x) ** 2 + (cy - center.y) ** 2;
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }, [camera, chapters, viewport.height, viewport.width]);

  const stepPage = (delta: number, marginOverride?: boolean) => {
    if (pages.length === 0) return;
    const base = activePageIdx >= 0 ? activePageIdx : 0;
    const nextIdx = ((base + delta) % pages.length + pages.length) % pages.length;
    focusPage(
      pages[nextIdx],
      viewport.width,
      viewport.height,
      marginOverride ?? includeMargin
    );
    const nextCam = useBoardStore.getState().camera;
    lastSteppedRef.current = {
      idx: nextIdx,
      camX: nextCam.x,
      camY: nextCam.y,
      zoom: nextCam.zoom,
    };
  };

  const stepChapter = (delta: number) => {
    if (chapters.length === 0) return;
    const base = activeChapterIdx >= 0 ? activeChapterIdx : 0;
    const nextIdx =
      ((base + delta) % chapters.length + chapters.length) % chapters.length;
    focusChapter(chapters[nextIdx], viewport.width, viewport.height);
  };

  const toggleMarginFraming = () => {
    const next = !includeMargin;
    setIncludeMargin(next);
    if (pages.length > 0) {
      const idx = activePageIdx >= 0 ? activePageIdx : 0;
      focusPage(pages[idx], viewport.width, viewport.height, next);
      const nextCam = useBoardStore.getState().camera;
      lastSteppedRef.current = {
        idx,
        camX: nextCam.x,
        camY: nextCam.y,
        zoom: nextCam.zoom,
      };
    }
  };

  const activePage = activePageIdx >= 0 ? pages[activePageIdx] : null;
  const activePageChapter = activePage?.chapterId
    ? chapterMap.get(activePage.chapterId)
    : undefined;
  const activeChapter =
    activeChapterIdx >= 0 ? chapters[activeChapterIdx] : null;

  // Read-only / Review Mode Pill (Shared links or desktop Review Mode)
  if (view === 'shared' || reviewMode) {
    const hasPages = pages.length > 0;
    return (
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 max-w-[94vw]">
        <div className="flex items-center gap-1 px-1.5 py-1.5 rounded-[12px] bg-white/95 backdrop-blur-md border border-[#d8e0da] shadow-[0_8px_24px_rgba(25,40,33,0.12)]">
          {hasPages ? (
            <>
              <button
                type="button"
                title="Previous page"
                onClick={() => stepPage(-1)}
                className="w-8 h-8 rounded-[7px] flex items-center justify-center text-[#192821] hover:bg-[#f3f4f0] cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="flex items-center gap-1.5 px-2 h-8 rounded-[7px] hover:bg-[#f3f4f0] text-left min-w-0 max-w-[190px] sm:max-w-[260px] cursor-pointer"
              >
                {activePageChapter && (
                  <span
                    style={{ backgroundColor: activePageChapter.color }}
                    className="w-1.5 h-3.5 rounded-xs shrink-0"
                  />
                )}
                <span className="text-xs font-semibold text-[#192821] tabular-nums shrink-0">
                  p. {activePage?.pageNumber ?? activePageIdx + 1}
                </span>
                <span className="text-[11px] text-[#576a60] tabular-nums shrink-0">
                  / {pages.length}
                </span>
                {activePageChapter && (
                  <span className="hidden sm:inline text-[11px] text-[#576a60] truncate">
                    · {activePageChapter.title}
                  </span>
                )}
              </button>

              <button
                type="button"
                title="Next page"
                onClick={() => stepPage(1)}
                className="w-8 h-8 rounded-[7px] flex items-center justify-center text-[#192821] hover:bg-[#f3f4f0] cursor-pointer shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div className="w-px h-5 bg-[#e7ece8]" />

              <button
                type="button"
                title={
                  includeMargin
                    ? 'Showing page + note margin (tap for page only)'
                    : 'Showing page only (tap to include note margin)'
                }
                onClick={toggleMarginFraming}
                className={`flex items-center gap-1 px-2 h-8 rounded-[7px] text-[11px] font-medium transition-colors cursor-pointer shrink-0 ${
                  includeMargin
                    ? 'bg-[#ebf3ee] text-[#2f5040]'
                    : 'text-[#3f5248] hover:bg-[#f3f4f0]'
                }`}
              >
                {includeMargin ? (
                  <Columns2 className="w-3.5 h-3.5" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {includeMargin ? 'Page + notes' : 'Page'}
                </span>
              </button>
            </>
          ) : chapters.length > 0 ? (
            <>
              <button
                type="button"
                title="Previous chapter"
                onClick={() => stepChapter(-1)}
                className="w-8 h-8 rounded-[7px] flex items-center justify-center text-[#192821] hover:bg-[#f3f4f0] cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[7px] hover:bg-[#f3f4f0] text-left min-w-0 max-w-[200px] sm:max-w-[260px] cursor-pointer"
              >
                {activeChapter && (
                  <span
                    style={{ backgroundColor: activeChapter.color }}
                    className="w-1.5 h-4 rounded-xs shrink-0"
                  />
                )}
                <span className="text-xs font-semibold text-[#192821] truncate">
                  {activeChapter?.title ?? 'Chapters'}
                </span>
                <span className="text-[11px] text-[#576a60] tabular-nums shrink-0">
                  {activeChapterIdx + 1}/{chapters.length}
                </span>
              </button>

              <button
                type="button"
                title="Next chapter"
                onClick={() => stepChapter(1)}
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
            title="Fit all content"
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

  // Unified Mobile Study Dock (<768px): Pan-first reading + page stepper + quick annotate tools
  const showStyleStrip =
    tool === 'pen' ||
    tool === 'highlighter' ||
    tool === 'text' ||
    tool === 'note';

  const showPageStepper = !showStyleStrip && (pages.length > 0 || chapters.length > 0);

  return (
    <div className="md:hidden fixed bottom-3 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 max-w-[96vw]">
      {/* Contextual Style / Color Strip when annotating */}
      {showStyleStrip && (
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] bg-white/95 backdrop-blur-md border border-[#d8e0da] shadow-[0_6px_18px_rgba(25,40,33,0.09)]">
          {tool === 'pen' && (
            <>
              <div className="flex items-center gap-1">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Pen color ${c}`}
                    onClick={() => setPenColor(c)}
                    className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer transition-transform ${
                      penColor === c
                        ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                        : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="w-px h-4 bg-[#e7ece8] mx-0.5" />
              <div className="flex items-center gap-0.5">
                {MOBILE_PEN_SIZES.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    aria-label={`${s.label} pen`}
                    onClick={() => setPenSize(s.value)}
                    className={`w-6 h-6 rounded-[5px] flex items-center justify-center cursor-pointer ${
                      Math.abs(penSize - s.value) < 0.45
                        ? 'bg-[#ebf3ee] ring-1 ring-[#3b624f]/40'
                        : 'hover:bg-[#f3f4f0]'
                    }`}
                  >
                    <span
                      style={{
                        width: s.dot,
                        height: s.dot,
                        backgroundColor: penColor,
                      }}
                      className="rounded-full"
                    />
                  </button>
                ))}
              </div>
            </>
          )}

          {tool === 'highlighter' && (
            <div className="flex items-center gap-1.5">
              {HIGHLIGHTER_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Highlighter color ${c}`}
                  onClick={() => setHighlighterColor(c)}
                  className={`w-5 h-5 rounded-full border border-black/10 cursor-pointer transition-transform ${
                    highlighterColor === c
                      ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                      : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          )}

          {tool === 'text' && (
            <>
              <div className="flex items-center gap-1">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Text color ${c}`}
                    onClick={() => setTextColor(c)}
                    className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                      textColor === c
                        ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                        : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="w-px h-4 bg-[#e7ece8] mx-0.5" />
              <span className="text-[11px] font-medium text-[#576a60] whitespace-nowrap">
                Tap to type
              </span>
            </>
          )}

          {tool === 'note' && (
            <>
              <div className="flex items-center gap-1.5">
                {NOTE_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Note color ${c}`}
                    onClick={() => setNoteColor(c)}
                    className={`w-5 h-5 rounded-full border border-black/15 cursor-pointer transition-transform ${
                      noteColor === c
                        ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                        : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="w-px h-4 bg-[#e7ece8] mx-0.5" />
              <span className="text-[11px] font-medium text-[#576a60] whitespace-nowrap">
                Tap to place
              </span>
            </>
          )}
        </div>
      )}

      {/* Slim Page-by-Page Stepper (visible when navigating/reading) */}
      {showPageStepper && (
        <div className="flex items-center gap-0.5 px-1 py-1 rounded-[10px] bg-white/95 backdrop-blur-md border border-[#d8e0da] shadow-[0_4px_14px_rgba(25,40,33,0.08)]">
          {pages.length > 0 ? (
            <>
              <button
                type="button"
                aria-label="Previous page"
                onClick={() => stepPage(-1)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[#192821] active:bg-[#f3f4f0] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="flex items-center gap-1.5 px-2 h-7 rounded-[6px] active:bg-[#f3f4f0] text-xs font-semibold text-[#192821] tabular-nums cursor-pointer"
              >
                {activePageChapter && (
                  <span
                    style={{ backgroundColor: activePageChapter.color }}
                    className="w-1.5 h-3 rounded-xs shrink-0"
                  />
                )}
                <span>p. {activePage?.pageNumber ?? activePageIdx + 1}</span>
                <span className="text-[11px] font-normal text-[#576a60]">
                  / {pages.length}
                </span>
              </button>

              <button
                type="button"
                aria-label="Next page"
                onClick={() => stepPage(1)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[#192821] active:bg-[#f3f4f0] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div className="w-px h-4 bg-[#e7ece8] mx-0.5" />

              <button
                type="button"
                onClick={toggleMarginFraming}
                title={
                  includeMargin
                    ? 'Framing page + note margin'
                    : 'Framing page only'
                }
                className={`flex items-center gap-1 px-2 h-7 rounded-[6px] text-[11px] font-medium transition-colors cursor-pointer ${
                  includeMargin
                    ? 'bg-[#ebf3ee] text-[#2f5040]'
                    : 'text-[#576a60] active:bg-[#f3f4f0]'
                }`}
              >
                {includeMargin ? (
                  <Columns2 className="w-3.5 h-3.5" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
                <span>{includeMargin ? '+Notes' : 'Page'}</span>
              </button>

              {activePageChapter?.cheatSheet && onOpenCheatSheet && (
                <>
                  <div className="w-px h-4 bg-[#e7ece8] mx-0.5" />
                  <button
                    type="button"
                    title="Open chapter cheat sheet & self-quiz"
                    onClick={() => onOpenCheatSheet(activePageChapter)}
                    className="flex items-center gap-1 px-2 h-7 rounded-[6px] bg-[#ebf3ee] text-[#2f5040] active:bg-[#dcebe1] text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    <BookMarked className="w-3.5 h-3.5" />
                    <span>Sheet</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                aria-label="Previous chapter"
                onClick={() => stepChapter(-1)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[#192821] active:bg-[#f3f4f0] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="flex items-center gap-1.5 px-2 h-7 rounded-[6px] active:bg-[#f3f4f0] max-w-[180px] cursor-pointer"
              >
                {activeChapter && (
                  <span
                    style={{ backgroundColor: activeChapter.color }}
                    className="w-1.5 h-3 rounded-xs shrink-0"
                  />
                )}
                <span className="text-xs font-semibold text-[#192821] truncate">
                  {activeChapter?.title ?? 'Chapters'}
                </span>
                <span className="text-[11px] text-[#576a60] tabular-nums shrink-0">
                  {activeChapterIdx + 1}/{chapters.length}
                </span>
              </button>
              <button
                type="button"
                aria-label="Next chapter"
                onClick={() => stepChapter(1)}
                className="w-7 h-7 rounded-[6px] flex items-center justify-center text-[#192821] active:bg-[#f3f4f0] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      )}

      {/* Unified Mobile Tool Dock */}
      <div className="flex items-center gap-[3px] p-1 rounded-[12px] bg-white/95 backdrop-blur-md border border-[#d8e0da] shadow-[0_6px_20px_rgba(25,40,33,0.11)]">
        {[
          { id: 'pan' as const, icon: Hand, label: 'Drag / Read' },
          { id: 'pen' as const, icon: PenTool, label: 'Pen' },
          { id: 'highlighter' as const, icon: Highlighter, label: 'Highlight' },
          { id: 'text' as const, icon: Type, label: 'Text' },
          { id: 'note' as const, icon: StickyNote, label: 'Sticky note' },
          { id: 'eraser' as const, icon: Eraser, label: 'Eraser' },
        ].map((item) => {
          const Icon = item.icon;
          const active = tool === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              title={item.label}
              onClick={() => setTool(item.id)}
              className={`w-[38px] h-9 rounded-[8px] flex items-center justify-center cursor-pointer transition-colors ${
                active
                  ? 'bg-[#192821] text-white shadow-2xs'
                  : 'text-[#3f5248] hover:bg-[#f3f4f0]'
              }`}
            >
              <Icon className="w-4 h-4" />
            </button>
          );
        })}

        <div className="w-px h-5 bg-[#e7ece8] mx-0.5" />

        <button
          type="button"
          aria-label="Undo"
          title="Undo"
          disabled={!canUndo}
          onClick={undo}
          className="w-[38px] h-9 rounded-[8px] flex items-center justify-center text-[#3f5248] hover:bg-[#f3f4f0] disabled:opacity-30 cursor-pointer"
        >
          <Undo2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
