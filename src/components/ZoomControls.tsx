import React, { useEffect, useState } from 'react';
import { Keyboard, Maximize, Minus, Plus, X } from 'lucide-react';
import { useBoardStore } from '../store/boardStore';

interface ZoomControlsProps {
  viewport: { width: number; height: number };
}

const SHORTCUT_GROUPS = [
  {
    title: 'Drawing and shapes',
    items: [
      { keys: ['V'], label: 'Select and box-select' },
      { keys: ['S'], label: 'Lasso select' },
      { keys: ['H'], label: 'Pan desk' },
      { keys: ['R'], label: 'Rectangle' },
      { keys: ['D'], label: 'Diamond' },
      { keys: ['O'], label: 'Ellipse' },
      { keys: ['A'], label: 'Arrow' },
      { keys: ['L'], label: 'Straight line' },
      { keys: ['P'], label: 'Pen' },
      { keys: ['M'], label: 'Highlighter' },
      { keys: ['T'], label: 'Text' },
      { keys: ['N'], label: 'Sticky note' },
      { keys: ['E'], label: 'Eraser' },
    ],
  },
  {
    title: 'Navigation and editing',
    items: [
      { keys: ['Z', 'Drag'], label: 'Scrubby zoom at pen' },
      { keys: ['Space', 'Drag'], label: 'Hold to pan' },
      { keys: ['+', '-'], label: 'Zoom at cursor' },
      { keys: ['1'], label: 'Reset zoom to 100%' },
      { keys: ['Ctrl', '0'], label: 'Fit all content' },
      { keys: ['Scroll'], label: 'Zoom at cursor' },
      { keys: ['Shift', 'Drag'], label: 'Square, circle, or 45°' },
      { keys: ['Ctrl', 'Z'], label: 'Undo' },
      { keys: ['Ctrl', 'Y'], label: 'Redo' },
      { keys: ['Ctrl', 'D'], label: 'Duplicate selected' },
      { keys: ['Del'], label: 'Delete selected' },
    ],
  },
];

export const ZoomControls: React.FC<ZoomControlsProps> = ({ viewport }) => {
  const camera = useBoardStore((s) => s.camera);
  const view = useBoardStore((s) => s.view);
  const zoomAt = useBoardStore((s) => s.zoomAt);
  const setCamera = useBoardStore((s) => s.setCamera);
  const fitAllContent = useBoardStore((s) => s.fitAllContent);
  const [showShortcuts, setShowShortcuts] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isEditing) return;

      if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      } else if (e.key === 'Escape') {
        setShowShortcuts(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const percent = Math.round(camera.zoom * 100);

  return (
    <div
      className={`fixed top-3 right-3 md:top-auto md:bottom-3 md:right-3 z-30 flex-col items-end gap-2 ${
        view === 'shared' ? 'hidden md:flex' : 'flex'
      }`}
    >
      {/* Shortcuts Popover */}
      {showShortcuts && (
        <div className="w-[300px] rounded-[8px] bg-white border border-[#d8e0da] shadow-[0_8px_24px_rgba(25,40,33,0.10)] p-4 text-[#192821]">
          <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-[#e7ece8]">
            <span className="text-[13px] font-semibold text-[#192821]">
              Keyboard shortcuts
            </span>
            <button
              type="button"
              onClick={() => setShowShortcuts(false)}
              className="p-0.5 rounded text-[#83948b] hover:text-[#192821] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-3.5">
            {SHORTCUT_GROUPS.map((group) => (
              <div key={group.title} className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#576a60]">
                  {group.title}
                </div>
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between text-[12px]"
                  >
                    <span className="text-[#3f5248]">{item.label}</span>
                    <div className="flex items-center gap-1">
                      {item.keys.map((k, idx) => (
                        <React.Fragment key={k}>
                          {idx > 0 && (
                            <span className="text-[10px] text-[#83948b]">+</span>
                          )}
                          <kbd className="px-1.5 py-0.5 min-w-[22px] text-center text-[10.5px] font-medium bg-[#f3f4f0] border border-[#d8e0da] rounded-[4px] text-[#192821]">
                            {k}
                          </kbd>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Precision Status & Zoom Strip */}
      <div className="flex items-center gap-0.5 px-1 py-1 rounded-[8px] bg-white/95 backdrop-blur-md border border-[#d8e0da] shadow-[0_2px_8px_rgba(25,40,33,0.06)]">
        <button
          type="button"
          title="Keyboard shortcuts (?)"
          onClick={() => setShowShortcuts((v) => !v)}
          className={`hidden md:flex items-center gap-1.5 px-2.5 h-7 rounded-[5px] text-xs font-medium transition-colors cursor-pointer ${
            showShortcuts
              ? 'bg-[#192821] text-white'
              : 'text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821]'
          }`}
        >
          <Keyboard className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Shortcuts</span>
        </button>

        <div className="hidden md:block w-px h-4 bg-[#e7ece8] mx-0.5" />

        <button
          type="button"
          title="Zoom out"
          onClick={() => zoomAt(viewport.width / 2, viewport.height / 2, 0.8)}
          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          title="Reset zoom to 100%"
          onClick={() => setCamera({ ...camera, zoom: 1 })}
          className="px-2 h-7 rounded-[5px] text-xs font-semibold text-[#192821] hover:bg-[#f3f4f0] min-w-[46px] text-center tabular-nums cursor-pointer"
        >
          {percent}%
        </button>

        <button
          type="button"
          title="Zoom in"
          onClick={() => zoomAt(viewport.width / 2, viewport.height / 2, 1.25)}
          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-[#e7ece8] mx-0.5" />

        <button
          type="button"
          title="Fit all chapters in view (Ctrl+0)"
          onClick={() => fitAllContent(viewport.width, viewport.height)}
          className="w-7 h-7 rounded-[5px] flex items-center justify-center text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] cursor-pointer"
        >
          <Maximize className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
