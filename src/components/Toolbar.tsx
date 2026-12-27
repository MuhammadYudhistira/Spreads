import React from 'react';
import {
  ArrowRight,
  Circle,
  Copy,
  Diamond,
  Eraser,
  FileUp,
  Hand,
  Highlighter,
  Lasso,
  Minus,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  Square,
  StickyNote,
  Tablet,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import {
  HIGHLIGHTER_COLORS,
  NOTE_COLORS,
  PEN_COLORS,
  SHAPE_FILL_COLORS,
  type ToolType,
} from '../types/board';
import { useBoardStore } from '../store/boardStore';

interface ToolbarProps {
  onOpenPdfImport: () => void;
}

const TOOL_ITEMS: Array<{
  id: ToolType;
  label: string;
  shortcut: string;
  icon: React.FC<{ className?: string }>;
  dividerAfter?: boolean;
}> = [
  { id: 'select', label: 'Select and box-select', shortcut: 'V', icon: MousePointer2 },
  { id: 'lasso', label: 'Lasso select handwriting', shortcut: 'S', icon: Lasso },
  { id: 'pan', label: 'Pan desk', shortcut: 'H', icon: Hand, dividerAfter: true },
  { id: 'rect', label: 'Rectangle (Shift for square)', shortcut: 'R', icon: Square },
  { id: 'diamond', label: 'Diamond', shortcut: 'D', icon: Diamond },
  { id: 'ellipse', label: 'Ellipse (Shift for circle)', shortcut: 'O', icon: Circle },
  { id: 'arrow', label: 'Arrow (Shift for 45°)', shortcut: 'A', icon: ArrowRight },
  { id: 'line', label: 'Line (Shift for 45°)', shortcut: 'L', icon: Minus, dividerAfter: true },
  { id: 'pen', label: 'Pen', shortcut: 'P', icon: PenTool },
  { id: 'highlighter', label: 'Highlighter', shortcut: 'M', icon: Highlighter },
  { id: 'text', label: 'Text', shortcut: 'T', icon: Type },
  { id: 'note', label: 'Sticky note', shortcut: 'N', icon: StickyNote },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: Eraser },
];

const PEN_SIZES = [
  { label: '0.8', value: 0.8, dot: 3 },
  { label: '1.2', value: 1.2, dot: 4.5 },
  { label: '1.8', value: 1.8, dot: 6 },
  { label: '2.6', value: 2.6, dot: 8 },
  { label: '4.0', value: 4.0, dot: 10 },
  { label: '6.5', value: 6.5, dot: 12.5 },
];

const HIGHLIGHTER_SIZES = [
  { label: 'XS', value: 10 },
  { label: 'S', value: 16 },
  { label: 'M', value: 22 },
  { label: 'L', value: 30 },
  { label: 'XL', value: 42 },
];

const SHAPE_STROKES = [
  { label: 'Thin', value: 1.8 },
  { label: 'Medium', value: 2.6 },
  { label: 'Bold', value: 4.2 },
];

const TEXT_SIZES = [
  { label: 'S', value: 14 },
  { label: 'M', value: 18 },
  { label: 'L', value: 26 },
];

export const Toolbar: React.FC<ToolbarProps> = ({ onOpenPdfImport }) => {
  const tool = useBoardStore((s) => s.tool);
  const selectedItems = useBoardStore((s) => s.selectedItems);
  const content = useBoardStore((s) => s.content);
  const penColor = useBoardStore((s) => s.penColor);
  const penSize = useBoardStore((s) => s.penSize);
  const highlighterColor = useBoardStore((s) => s.highlighterColor);
  const highlighterSize = useBoardStore((s) => s.highlighterSize);
  const arrowColor = useBoardStore((s) => s.arrowColor);
  const shapeColor = useBoardStore((s) => s.shapeColor);
  const shapeFillColor = useBoardStore((s) => s.shapeFillColor);
  const shapeStrokeWidth = useBoardStore((s) => s.shapeStrokeWidth);
  const textColor = useBoardStore((s) => s.textColor);
  const stylusOnlyDraw = useBoardStore((s) => s.stylusOnlyDraw);
  const sidebarOpen = useBoardStore((s) => s.sidebarOpen);
  const canUndo = useBoardStore((s) => s.past.length > 0);
  const canRedo = useBoardStore((s) => s.future.length > 0);

  const setTool = useBoardStore((s) => s.setTool);
  const updateShape = useBoardStore((s) => s.updateShape);
  const updateArrow = useBoardStore((s) => s.updateArrow);
  const updateNote = useBoardStore((s) => s.updateNote);
  const deleteSelectedItems = useBoardStore((s) => s.deleteSelectedItems);
  const duplicateSelectedItems = useBoardStore((s) => s.duplicateSelectedItems);
  const recolorSelectedStrokes = useBoardStore((s) => s.recolorSelectedStrokes);
  const scaleSelectedItems = useBoardStore((s) => s.scaleSelectedItems);
  const setPenColor = useBoardStore((s) => s.setPenColor);
  const setPenSize = useBoardStore((s) => s.setPenSize);
  const setHighlighterColor = useBoardStore((s) => s.setHighlighterColor);
  const setHighlighterSize = useBoardStore((s) => s.setHighlighterSize);
  const setArrowColor = useBoardStore((s) => s.setArrowColor);
  const setShapeColor = useBoardStore((s) => s.setShapeColor);
  const setShapeFillColor = useBoardStore((s) => s.setShapeFillColor);
  const setShapeStrokeWidth = useBoardStore((s) => s.setShapeStrokeWidth);
  const setTextColor = useBoardStore((s) => s.setTextColor);
  const setStylusOnlyDraw = useBoardStore((s) => s.setStylusOnlyDraw);
  const undo = useBoardStore((s) => s.undo);
  const redo = useBoardStore((s) => s.redo);

  const singleSel = selectedItems.length === 1 ? selectedItems[0] : null;
  const selectedShape =
    singleSel?.type === 'shape'
      ? (content.shapes ?? []).find((s) => s.id === singleSel.id) ?? null
      : null;
  const selectedArrow =
    singleSel?.type === 'arrow'
      ? content.arrows.find((a) => a.id === singleSel.id) ?? null
      : null;
  const selectedNote =
    singleSel?.type === 'note'
      ? content.notes.find((n) => n.id === singleSel.id) ?? null
      : null;
  const hasSelection = selectedItems.length > 0;
  const hasSelectedStrokes = selectedItems.some((i) => i.type === 'stroke');
  const reviewMode = useBoardStore((s) => s.reviewMode);

  if (reviewMode) return null;

  const isShapeTool =
    tool === 'rect' || tool === 'diamond' || tool === 'ellipse' || tool === 'line';
  const showStyleBar =
    hasSelection ||
    tool === 'pen' ||
    tool === 'highlighter' ||
    tool === 'arrow' ||
    tool === 'text' ||
    isShapeTool;

  return (
    <div
      className={`hidden md:flex fixed top-3 z-30 flex-col items-center gap-1.5 max-w-[96vw] transition-[left] duration-150 ${
        sidebarOpen
          ? 'left-1/2 md:left-[calc(50%+132px)] -translate-x-1/2'
          : 'left-1/2 -translate-x-1/2'
      }`}
    >
      {/* Architectural Drafting Tool Strip */}
      <div className="flex items-center gap-0.5 px-1.5 py-1 rounded-[8px] bg-white border border-[#d8e0da] shadow-[0_2px_10px_rgba(25,40,33,0.06)] overflow-x-auto max-w-full">
        {TOOL_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = tool === item.id;
          return (
            <React.Fragment key={item.id}>
              <button
                type="button"
                title={`${item.label} (${item.shortcut})`}
                onClick={() => setTool(item.id)}
                className={`relative flex items-center justify-center w-9 h-9 rounded-[6px] transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#3b624f] ${
                  active
                    ? 'bg-[#192821] text-white'
                    : 'text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821]'
                }`}
              >
                <Icon className="w-4 h-4 -translate-y-[1px]" />
                <span
                  className={`absolute right-1 bottom-0.5 text-[9px] font-semibold leading-none ${
                    active ? 'text-white/65' : 'text-[#83948b]'
                  }`}
                >
                  {item.shortcut}
                </span>
              </button>
              {item.dividerAfter && (
                <div className="w-px h-5 bg-[#e7ece8] mx-1 shrink-0" />
              )}
            </React.Fragment>
          );
        })}

        <div className="w-px h-5 bg-[#e7ece8] mx-1 shrink-0" />

        {/* Undo / Redo */}
        <button
          type="button"
          title="Undo (Ctrl+Z)"
          disabled={!canUndo}
          onClick={undo}
          className="flex items-center justify-center w-8 h-8 rounded-[6px] text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          title="Redo (Ctrl+Y)"
          disabled={!canRedo}
          onClick={redo}
          className="flex items-center justify-center w-8 h-8 rounded-[6px] text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer shrink-0"
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-[#e7ece8] mx-1 shrink-0" />

        {/* Pen-Only Toggle for Drawing Tablets */}
        <button
          type="button"
          title={
            stylusOnlyDraw
              ? 'Pen-only mode active: stylus writes, touch and mouse pan'
              : 'Enable pen-only mode so fingers and mouse pan while stylus writes'
          }
          onClick={() => setStylusOnlyDraw(!stylusOnlyDraw)}
          className={`flex items-center gap-1.5 px-2.5 h-8 rounded-[6px] text-xs font-medium transition-colors cursor-pointer shrink-0 border ${
            stylusOnlyDraw
              ? 'bg-[#ebf3ee] text-[#3b624f] border-[#c4dccd]'
              : 'border-transparent text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821]'
          }`}
        >
          <Tablet className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Pen only</span>
        </button>

        {/* Primary Cobalt CTA */}
        <button
          type="button"
          onClick={onOpenPdfImport}
          className="ml-1 flex items-center gap-1.5 px-3 h-8 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
        >
          <FileUp className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Open PDF</span>
        </button>
      </div>

      {/* Contextual Inspector Sub-Strip */}
      {showStyleBar && (
        <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-[8px] bg-white border border-[#d8e0da] shadow-[0_2px_8px_rgba(25,40,33,0.05)] max-w-full overflow-x-auto">
          {/* Selected Single Shape Editor */}
          {selectedShape && (
            <>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] font-medium text-[#576a60]">
                  Stroke
                </span>
                {PEN_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title="Stroke color"
                    onClick={() => updateShape(selectedShape.id, { color: c }, true)}
                    style={{ backgroundColor: c }}
                    className={`w-4 h-4 rounded-full transition-transform cursor-pointer ${
                      selectedShape.color === c
                        ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                        : 'hover:scale-110'
                    }`}
                  />
                ))}
              </div>

              {selectedShape.kind !== 'line' && (
                <>
                  <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-medium text-[#576a60]">
                      Fill
                    </span>
                    {SHAPE_FILL_COLORS.map((c) => {
                      const isNone = c === 'transparent';
                      return (
                        <button
                          key={c}
                          type="button"
                          title={isNone ? 'No fill' : 'Fill tint'}
                          onClick={() =>
                            updateShape(selectedShape.id, { fillColor: c }, true)
                          }
                          style={{ backgroundColor: isNone ? '#ffffff' : c }}
                          className={`relative w-4 h-4 rounded-full border border-[#c8d4cc] transition-transform cursor-pointer overflow-hidden ${
                            selectedShape.fillColor === c
                              ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                              : 'hover:scale-110'
                          }`}
                        >
                          {isNone && (
                            <span className="absolute inset-0 block w-[140%] h-[1.5px] bg-rose-500 rotate-45 top-1/2 -left-[20%]" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-medium text-[#576a60]">
                      Text
                    </span>
                    {PEN_COLORS.map((c) => {
                      const activeColor = selectedShape.labelColor || selectedShape.color;
                      return (
                        <button
                          key={c}
                          type="button"
                          title="Label text color"
                          onClick={() =>
                            updateShape(selectedShape.id, { labelColor: c }, true)
                          }
                          style={{ backgroundColor: c }}
                          className={`w-4 h-4 rounded-full transition-transform cursor-pointer ${
                            activeColor === c
                              ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                              : 'hover:scale-110'
                          }`}
                        />
                      );
                    })}
                  </div>
                </>
              )}

              <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
              <div className="flex items-center gap-1 shrink-0">
                {SHAPE_STROKES.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() =>
                      updateShape(selectedShape.id, { strokeWidth: s.value }, true)
                    }
                    className={`px-2 py-0.5 rounded-[5px] text-[11px] font-medium cursor-pointer transition-colors ${
                      Math.abs(selectedShape.strokeWidth - s.value) < 0.25
                        ? 'bg-[#192821] text-white'
                        : 'text-[#576a60] hover:bg-[#f3f4f0]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  title="Duplicate (Ctrl+D)"
                  onClick={duplicateSelectedItems}
                  className="p-1.5 rounded-[5px] text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Delete (Del)"
                  onClick={deleteSelectedItems}
                  className="p-1.5 rounded-[5px] text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {selectedShape.kind !== 'line' && (
                <span className="hidden lg:inline text-[11px] text-[#83948b] shrink-0">
                  Double-click to label
                </span>
              )}
            </>
          )}

          {/* Selected Single Arrow Editor */}
          {selectedArrow && (
            <>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] font-medium text-[#576a60]">
                  Arrow
                </span>
                {PEN_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => updateArrow(selectedArrow.id, { color: c }, true)}
                    style={{ backgroundColor: c }}
                    className={`w-4 h-4 rounded-full transition-transform cursor-pointer ${
                      selectedArrow.color === c
                        ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                        : 'hover:scale-110'
                    }`}
                  />
                ))}
              </div>
              <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
              <div className="flex items-center gap-1 shrink-0">
                {SHAPE_STROKES.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() =>
                      updateArrow(selectedArrow.id, { strokeWidth: s.value }, true)
                    }
                    className={`px-2 py-0.5 rounded-[5px] text-[11px] font-medium cursor-pointer transition-colors ${
                      Math.abs(selectedArrow.strokeWidth - s.value) < 0.4
                        ? 'bg-[#192821] text-white'
                        : 'text-[#576a60] hover:bg-[#f3f4f0]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  title="Duplicate (Ctrl+D)"
                  onClick={duplicateSelectedItems}
                  className="p-1.5 rounded-[5px] text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Delete (Del)"
                  onClick={deleteSelectedItems}
                  className="p-1.5 rounded-[5px] text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}

          {/* Selected Single Text or Sticky Note Editor */}
          {selectedNote && (
            <>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] font-medium text-[#576a60]">
                  {selectedNote.variant === 'text' ? 'Text color' : 'Paper'}
                </span>
                {(selectedNote.variant === 'text' ? PEN_COLORS : NOTE_COLORS).map(
                  (c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => updateNote(selectedNote.id, { color: c }, true)}
                      style={{ backgroundColor: c }}
                      className={`w-4 h-4 rounded-full border border-[#c8d4cc] transition-transform cursor-pointer ${
                        selectedNote.color === c
                          ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                          : 'hover:scale-110'
                      }`}
                    />
                  )
                )}
              </div>
              {selectedNote.variant === 'text' && (
                <>
                  <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
                  <div className="flex items-center gap-1 shrink-0">
                    {TEXT_SIZES.map((s) => (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() =>
                          updateNote(selectedNote.id, { fontSize: s.value }, true)
                        }
                        className={`px-2 py-0.5 rounded-[5px] text-[11px] font-medium cursor-pointer transition-colors ${
                          (selectedNote.fontSize ?? 18) === s.value
                            ? 'bg-[#192821] text-white'
                            : 'text-[#576a60] hover:bg-[#f3f4f0]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  title="Duplicate (Ctrl+D)"
                  onClick={duplicateSelectedItems}
                  className="p-1.5 rounded-[5px] text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Delete (Del)"
                  onClick={deleteSelectedItems}
                  className="p-1.5 rounded-[5px] text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}

          {/* Multi-Selection / Stroke Recolor & Resize Action Strip */}
          {hasSelection && !selectedShape && !selectedArrow && !selectedNote && (
            <>
              <span className="text-[11px] font-semibold text-[#3b624f] shrink-0 tabular-nums">
                {selectedItems.length === 1
                  ? '1 stroke'
                  : `${selectedItems.length} selected`}
              </span>

              {hasSelectedStrokes && (
                <>
                  <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-medium text-[#576a60]">
                      Ink
                    </span>
                    {PEN_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        title="Recolor selected ink"
                        onClick={() => recolorSelectedStrokes(c)}
                        style={{ backgroundColor: c }}
                        className="w-4 h-4 rounded-full hover:scale-110 transition-transform cursor-pointer"
                      />
                    ))}
                  </div>
                </>
              )}

              <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[11px] font-medium text-[#576a60]">
                  Size
                </span>
                <button
                  type="button"
                  title="Shrink selected (88%)"
                  onClick={() => scaleSelectedItems(0.88)}
                  className="w-6 h-6 rounded-[5px] border border-[#d8e0da] flex items-center justify-center text-[#192821] hover:bg-[#f3f4f0] cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  title="Enlarge selected (114%)"
                  onClick={() => scaleSelectedItems(1.14)}
                  className="w-6 h-6 rounded-[5px] border border-[#d8e0da] flex items-center justify-center text-[#192821] hover:bg-[#f3f4f0] cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title="Duplicate (Ctrl+D)"
                  onClick={duplicateSelectedItems}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11px] font-medium text-[#192821] hover:bg-[#f3f4f0] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Duplicate</span>
                </button>
                <button
                  type="button"
                  title="Delete (Del)"
                  onClick={deleteSelectedItems}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11px] font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Delete</span>
                </button>
              </div>
            </>
          )}

          {/* Pen Options */}
          {!hasSelection && tool === 'pen' && (
            <>
              <div className="flex items-center gap-1.5 shrink-0">
                {PEN_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setPenColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-4.5 h-4.5 rounded-full transition-transform cursor-pointer ${
                      penColor === c
                        ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                        : 'hover:scale-110'
                    }`}
                  />
                ))}
              </div>
              <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
              <div className="flex items-center gap-0.5 shrink-0">
                {PEN_SIZES.map((s) => {
                  const active = Math.abs(penSize - s.value) < 0.05;
                  return (
                    <button
                      key={s.label}
                      type="button"
                      title={`${s.label} px`}
                      onClick={() => setPenSize(s.value)}
                      className={`w-7 h-7 rounded-[5px] flex items-center justify-center cursor-pointer transition-colors ${
                        active ? 'bg-[#192821] text-white' : 'hover:bg-[#f3f4f0]'
                      }`}
                    >
                      <span
                        style={{ width: s.dot, height: s.dot }}
                        className={`rounded-full ${
                          active ? 'bg-white' : 'bg-[#192821]'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
              <div className="w-px h-4 bg-[#e7ece8] hidden sm:block shrink-0" />
              <div className="hidden sm:flex items-center gap-2 shrink-0">
                <input
                  type="range"
                  min={0.5}
                  max={10}
                  step={0.1}
                  value={penSize}
                  title="Adjust pen width"
                  onChange={(e) => setPenSize(Number(e.target.value))}
                  className="w-20 accent-[#3b624f] cursor-pointer h-1"
                />
                <span className="text-[11px] font-medium text-[#576a60] w-7 text-right tabular-nums">
                  {penSize.toFixed(1)}
                </span>
              </div>
            </>
          )}

          {/* Highlighter Options */}
          {!hasSelection && tool === 'highlighter' && (
            <>
              <div className="flex items-center gap-1.5 shrink-0">
                {HIGHLIGHTER_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setHighlighterColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-4.5 h-4.5 rounded-full border border-[#c8d4cc] transition-transform cursor-pointer ${
                      highlighterColor === c
                        ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                        : 'hover:scale-110'
                    }`}
                  />
                ))}
              </div>
              <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
              <div className="flex items-center gap-1 shrink-0">
                {HIGHLIGHTER_SIZES.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => setHighlighterSize(s.value)}
                    className={`px-2 py-0.5 rounded-[5px] text-[11px] font-medium cursor-pointer transition-colors ${
                      highlighterSize === s.value
                        ? 'bg-[#192821] text-white'
                        : 'text-[#576a60] hover:bg-[#f3f4f0]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* New Shape Defaults */}
          {!hasSelection && isShapeTool && (
            <>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] font-medium text-[#576a60]">
                  Stroke
                </span>
                {PEN_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setShapeColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-4 h-4 rounded-full transition-transform cursor-pointer ${
                      shapeColor === c
                        ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                        : 'hover:scale-110'
                    }`}
                  />
                ))}
              </div>

              {tool !== 'line' && (
                <>
                  <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-medium text-[#576a60]">
                      Fill
                    </span>
                    {SHAPE_FILL_COLORS.map((c) => {
                      const isNone = c === 'transparent';
                      return (
                        <button
                          key={c}
                          type="button"
                          title={isNone ? 'No fill' : 'Tint fill'}
                          onClick={() => setShapeFillColor(c)}
                          style={{ backgroundColor: isNone ? '#ffffff' : c }}
                          className={`relative w-4 h-4 rounded-full border border-[#c8d4cc] transition-transform cursor-pointer overflow-hidden ${
                            shapeFillColor === c
                              ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                              : 'hover:scale-110'
                          }`}
                        >
                          {isNone && (
                            <span className="absolute inset-0 block w-[140%] h-[1.5px] bg-rose-500 rotate-45 top-1/2 -left-[20%]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              <div className="w-px h-4 bg-[#e7ece8] shrink-0" />
              <div className="flex items-center gap-1 shrink-0">
                {SHAPE_STROKES.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => setShapeStrokeWidth(s.value)}
                    className={`px-2 py-0.5 rounded-[5px] text-[11px] font-medium cursor-pointer transition-colors ${
                      shapeStrokeWidth === s.value
                        ? 'bg-[#192821] text-white'
                        : 'text-[#576a60] hover:bg-[#f3f4f0]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* New Arrow Defaults */}
          {!hasSelection && tool === 'arrow' && (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[11px] font-medium text-[#576a60]">
                Arrow
              </span>
              {PEN_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setArrowColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-4 h-4 rounded-full transition-transform cursor-pointer ${
                    arrowColor === c
                      ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                      : 'hover:scale-110'
                  }`}
                />
              ))}
              <span className="text-[11px] text-[#83948b] ml-1 hidden sm:inline">
                Hold Shift for 45°
              </span>
            </div>
          )}

          {/* New Text Defaults */}
          {!hasSelection && tool === 'text' && (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[11px] font-medium text-[#576a60]">
                Text color
              </span>
              {PEN_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setTextColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-4 h-4 rounded-full transition-transform cursor-pointer ${
                    textColor === c
                      ? 'ring-2 ring-offset-1 ring-[#3b624f] scale-110'
                      : 'hover:scale-110'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
