import React, { useRef } from 'react';
import {
  BookMarked,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Maximize2,
} from 'lucide-react';
import type { Camera, ChapterFrame } from '../types/board';
import { CheatSheetBlocksView } from './CheatSheetBlocksView';

interface CanvasCheatSheetCardProps {
  chapter: ChapterFrame;
  camera: Camera;
  interactive: boolean;
  isReadOnly: boolean;
  defaultMarginX: number;
  defaultMarginY: number;
  defaultWidth: number;
  onUpdatePosition: (marginX: number, marginY: number) => void;
  onUpdateWidth: (marginWidth: number) => void;
  onToggleCollapsed: () => void;
  onOpenReader: () => void;
  onDragStartSnapshot: () => void;
}

export const CanvasCheatSheetCard: React.FC<CanvasCheatSheetCardProps> = ({
  chapter,
  camera,
  interactive,
  isReadOnly,
  defaultMarginX,
  defaultMarginY,
  defaultWidth,
  onUpdatePosition,
  onUpdateWidth,
  onToggleCollapsed,
  onOpenReader,
  onDragStartSnapshot,
}) => {
  const sheet = chapter.cheatSheet;
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origMarginX: number;
    origMarginY: number;
  } | null>(null);
  const resizeRef = useRef<{
    startX: number;
    origWidth: number;
  } | null>(null);

  if (!sheet || !sheet.pinnedToMargin) return null;

  const marginX = sheet.marginX ?? defaultMarginX;
  const marginY = sheet.marginY ?? defaultMarginY;
  const width = sheet.marginWidth ?? defaultWidth;

  const worldX = chapter.x + marginX;
  const worldY = chapter.y + marginY;
  const screenX = worldX * camera.zoom + camera.x;
  const screenY = worldY * camera.zoom + camera.y;

  const handleDragDown = (e: React.PointerEvent) => {
    if (isReadOnly) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onDragStartSnapshot();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origMarginX: marginX,
      origMarginY: marginY,
    };
  };

  const handleDragMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    const dx = (e.clientX - dragRef.current.startX) / camera.zoom;
    const dy = (e.clientY - dragRef.current.startY) / camera.zoom;
    onUpdatePosition(
      Math.round(dragRef.current.origMarginX + dx),
      Math.round(dragRef.current.origMarginY + dy)
    );
  };

  const handleDragEnd = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    dragRef.current = null;
  };

  const handleResizeDown = (e: React.PointerEvent) => {
    if (isReadOnly) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onDragStartSnapshot();
    resizeRef.current = {
      startX: e.clientX,
      origWidth: width,
    };
  };

  const handleResizeMove = (e: React.PointerEvent) => {
    if (!resizeRef.current) return;
    e.stopPropagation();
    const dx = (e.clientX - resizeRef.current.startX) / camera.zoom;
    const nextW = Math.max(280, Math.min(540, Math.round(resizeRef.current.origWidth + dx)));
    onUpdateWidth(nextW);
  };

  const handleResizeEnd = (e: React.PointerEvent) => {
    if (!resizeRef.current) return;
    e.stopPropagation();
    resizeRef.current = null;
  };

  return (
    <div
      style={{
        transform: `translate(${screenX}px, ${screenY}px) scale(${camera.zoom})`,
        transformOrigin: 'top left',
        width,
      }}
      className={`absolute top-0 left-0 rounded-[8px] bg-white border border-[#d5dfd8] shadow-[0_6px_22px_rgba(25,40,33,0.08)] overflow-hidden transition-colors ${
        interactive ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      {/* Top chapter-colored index bar */}
      <div style={{ backgroundColor: chapter.color }} className="h-[3px] w-full" />

      {/* Reference Sheet Header */}
      <div
        onPointerDown={handleDragDown}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        className={`flex items-center justify-between gap-2 px-3 py-2 bg-[#f9f8f4] border-b border-[#e7ece8] ${
          !isReadOnly && interactive ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {!isReadOnly && (
            <GripVertical className="w-3.5 h-3.5 text-[#98a89f] shrink-0" />
          )}
          <BookMarked className="w-3.5 h-3.5 text-[#3b624f] shrink-0" />
          <span className="font-editorial text-[15px] font-medium text-[#192821] truncate">
            Cheat sheet
          </span>
          <span className="px-1.5 py-0.5 rounded bg-[#ebf3ee] text-[10px] font-semibold text-[#2f5040] truncate max-w-[115px]">
            {sheet.subject}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            title="Open full reader & self-quiz"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenReader();
            }}
            className="pointer-events-auto p-1 rounded-[5px] text-[#576a60] hover:text-[#192821] hover:bg-[#e7ece8]/80 transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={sheet.collapsed ? 'Expand cheat sheet' : 'Collapse cheat sheet'}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapsed();
            }}
            className="pointer-events-auto p-1 rounded-[5px] text-[#576a60] hover:text-[#192821] hover:bg-[#e7ece8]/80 transition-colors cursor-pointer"
          >
            {sheet.collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Reference Sheet Content */}
      {!sheet.collapsed && (
        <div className="px-3.5 py-3 space-y-3 bg-white">
          {sheet.summary && (
            <p className="text-[11.5px] text-[#576a60] leading-relaxed border-b border-[#edf1ee] pb-2.5">
              {sheet.summary}
            </p>
          )}

          <CheatSheetBlocksView blocks={sheet.blocks} compact />

          {sheet.pageRangeLabel && (
            <div className="pt-2 border-t border-[#edf1ee] flex items-center justify-between text-[10.5px] text-[#83948b]">
              <span>Covers {sheet.pageRangeLabel}</span>
              <span>Click expand for self-quiz</span>
            </div>
          )}
        </div>
      )}

      {/* Right-edge width resize handle */}
      {!isReadOnly && interactive && !sheet.collapsed && (
        <div
          title="Drag to resize cheat sheet width"
          onPointerDown={handleResizeDown}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeEnd}
          onPointerCancel={handleResizeEnd}
          className="absolute top-10 right-0 bottom-2 w-2 cursor-ew-resize hover:bg-[#3b624f]/15 transition-colors"
        />
      )}
    </div>
  );
};
