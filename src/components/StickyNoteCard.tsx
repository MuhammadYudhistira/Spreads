import React, { useRef, useState } from 'react';
import { GripHorizontal, Trash2 } from 'lucide-react';
import { NOTE_COLORS, PEN_COLORS, type Camera, type TextNote } from '../types/board';
import { useBoardStore } from '../store/boardStore';

interface StickyNoteCardProps {
  note: TextNote;
  camera: Camera;
  interactive: boolean;
  selected?: boolean;
  autoFocus?: boolean;
}

const TEXT_SIZES = [
  { label: 'S', value: 14 },
  { label: 'M', value: 18 },
  { label: 'L', value: 26 },
];

export const StickyNoteCard: React.FC<StickyNoteCardProps> = ({
  note,
  camera,
  interactive,
  selected = false,
  autoFocus,
}) => {
  const updateNote = useBoardStore((s) => s.updateNote);
  const deleteNote = useBoardStore((s) => s.deleteNote);
  const pushHistorySnapshot = useBoardStore((s) => s.pushHistorySnapshot);
  const setSelectedItems = useBoardStore((s) => s.setSelectedItems);

  const [dragging, setDragging] = useState(false);
  const [focused, setFocused] = useState(false);
  const dragRef = useRef<{
    mode: 'move' | 'resize';
    startScreenX: number;
    startScreenY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const screenX = note.x * camera.zoom + camera.x;
  const screenY = note.y * camera.zoom + camera.y;
  const isTextVariant = note.variant === 'text';

  const startDrag = (mode: 'move' | 'resize', e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pushHistorySnapshot();
    setDragging(true);
    dragRef.current = {
      mode,
      startScreenX: e.clientX,
      startScreenY: e.clientY,
      origX: note.x,
      origY: note.y,
      origW: note.width,
      origH: note.height,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    const dx = (e.clientX - d.startScreenX) / camera.zoom;
    const dy = (e.clientY - d.startScreenY) / camera.zoom;

    if (d.mode === 'move') {
      updateNote(note.id, { x: d.origX + dx, y: d.origY + dy }, false);
    } else {
      updateNote(
        note.id,
        {
          width: Math.max(isTextVariant ? 100 : 160, d.origW + dx),
          height: Math.max(isTextVariant ? 36 : 96, d.origH + dy),
        },
        false
      );
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    dragRef.current = null;
    setDragging(false);
  };

  // Floating Borderless Text Label (Excalidraw T)
  if (isTextVariant) {
    const fontSize = note.fontSize ?? 18;
    const showChrome = interactive && (focused || dragging);

    return (
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: note.width,
          minHeight: note.height,
          transform: `translate(${screenX}px, ${screenY}px) scale(${camera.zoom})`,
          transformOrigin: '0 0',
        }}
        className={`group rounded-[6px] flex flex-col transition-colors ${
          interactive ? 'pointer-events-auto' : 'pointer-events-none'
        } ${
          selected
            ? 'ring-2 ring-[#3b624f] bg-[#ebf3ee]/45'
            : showChrome
              ? 'ring-1.5 ring-[#3b624f]/65 bg-white/75'
              : interactive
                ? 'hover:ring-1 hover:ring-[#83948b]'
                : ''
        }`}
        onPointerDown={(e) => {
          if (interactive) {
            e.stopPropagation();
            setSelectedItems([{ type: 'note', id: note.id }]);
          }
        }}
      >
        {/* Minimal floating control bar shown on hover/focus */}
        {interactive && (
          <div
            onPointerDown={(e) => startDrag('move', e)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className={`absolute -top-7 left-0 flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/95 border border-stone-200 shadow-sm cursor-grab active:cursor-grabbing select-none transition-opacity ${
              showChrome ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            <GripHorizontal className="w-3 h-3 text-stone-400" />
            <div className="flex items-center gap-1">
              {PEN_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  title="Text color"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => updateNote(note.id, { color: c }, true)}
                  style={{ backgroundColor: c }}
                  className={`w-2.5 h-2.5 rounded-full cursor-pointer ${
                    note.color === c ? 'ring-1 ring-offset-1 ring-stone-800' : ''
                  }`}
                />
              ))}
            </div>
            <div className="w-px h-3 bg-stone-200" />
            <div className="flex items-center gap-0.5">
              {TEXT_SIZES.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => updateNote(note.id, { fontSize: s.value }, true)}
                  className={`px-1 text-[10px] font-semibold rounded cursor-pointer ${
                    fontSize === s.value
                      ? 'bg-stone-900 text-white'
                      : 'text-stone-500 hover:bg-stone-100'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              title="Delete text"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => deleteNote(note.id)}
              className="p-0.5 text-stone-400 hover:text-rose-600 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}

        <textarea
          autoFocus={autoFocus}
          value={note.text}
          placeholder="Type text..."
          style={{ color: note.color, fontSize, height: note.height }}
          onFocus={() => {
            setFocused(true);
            pushHistorySnapshot();
          }}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            const el = e.currentTarget;
            const nextH = Math.max(36, el.scrollHeight);
            updateNote(
              note.id,
              { text: e.target.value, height: Math.max(note.height, nextH) },
              false
            );
          }}
          className="w-full resize-none bg-transparent px-1.5 py-1 font-medium leading-snug placeholder:text-stone-400/70 focus:outline-none overflow-hidden"
        />

        {interactive && (
          <div
            title="Drag to resize"
            onPointerDown={(e) => startDrag('resize', e)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className={`absolute right-0 bottom-0 w-3.5 h-3.5 cursor-nwse-resize flex items-end justify-end p-0.5 transition-opacity ${
              showChrome ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            <span className="w-1.5 h-1.5 border-r-2 border-b-2 border-stone-400" />
          </div>
        )}
      </div>
    );
  }

  // Colored Sticky Note Card
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: note.width,
        height: note.height,
        backgroundColor: note.color,
        transform: `translate(${screenX}px, ${screenY}px) scale(${camera.zoom})`,
        transformOrigin: '0 0',
      }}
      className={`rounded-[6px] border border-[#192821]/14 shadow-[0_3px_10px_rgba(25,40,33,0.08)] flex flex-col overflow-hidden transition-shadow ${
        interactive ? 'pointer-events-auto' : 'pointer-events-none'
      } ${
        selected
          ? 'ring-2 ring-[#3b624f] shadow-[0_6px_16px_rgba(59,98,79,0.16)]'
          : dragging
            ? 'shadow-lg ring-2 ring-[#3b624f]/60'
            : ''
      }`}
      onPointerDown={(e) => {
        if (interactive) {
          e.stopPropagation();
          setSelectedItems([{ type: 'note', id: note.id }]);
        }
      }}
    >
      {/* Drag Header */}
      <div
        onPointerDown={(e) => startDrag('move', e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="flex items-center justify-between px-2.5 py-1.5 bg-stone-900/[0.04] border-b border-stone-900/[0.06] cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-1">
          <GripHorizontal className="w-3.5 h-3.5 text-stone-400" />
          <div className="flex items-center gap-1 ml-1">
            {NOTE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                title="Change note color"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => updateNote(note.id, { color: c }, true)}
                style={{ backgroundColor: c }}
                className={`w-3 h-3 rounded-full border ${
                  note.color === c
                    ? 'border-stone-800 scale-110'
                    : 'border-stone-400/60 hover:scale-110'
                } transition-transform`}
              />
            ))}
          </div>
        </div>
        <button
          type="button"
          title="Delete note"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => deleteNote(note.id)}
          className="p-0.5 rounded text-stone-400 hover:text-rose-600 hover:bg-rose-500/10 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Editable Note Body */}
      <textarea
        autoFocus={autoFocus}
        value={note.text}
        placeholder="Write a study note, formula summary, or key takeaway..."
        onChange={(e) => updateNote(note.id, { text: e.target.value }, false)}
        onFocus={() => pushHistorySnapshot()}
        className="flex-1 w-full resize-none bg-transparent px-3 py-2 text-[14px] leading-relaxed text-stone-800 placeholder:text-stone-400/80 focus:outline-none"
      />

      {/* Resize Handle */}
      {interactive && (
        <div
          title="Drag to resize"
          onPointerDown={(e) => startDrag('resize', e)}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5"
        >
          <span className="w-2 h-2 border-r-2 border-b-2 border-stone-400/70 rounded-br-[2px]" />
        </div>
      )}
    </div>
  );
};
