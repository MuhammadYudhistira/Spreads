import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  FileText,
  FolderPlus,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
} from 'lucide-react';
import { useBoardStore } from '../store/boardStore';
import type { ChapterFrame } from '../types/board';
import { screenToWorld } from '../utils/geometry';
import { SpreadsLogo } from './SpreadsLogo';

interface ChapterSidebarProps {
  viewport: { width: number; height: number };
  onOpenPdfImport: () => void;
}

export const ChapterSidebar: React.FC<ChapterSidebarProps> = ({
  viewport,
  onOpenPdfImport,
}) => {
  const sidebarOpen = useBoardStore((s) => s.sidebarOpen);
  const setSidebarOpen = useBoardStore((s) => s.setSidebarOpen);

  const title = useBoardStore((s) => s.title);
  const camera = useBoardStore((s) => s.camera);
  const content = useBoardStore((s) => s.content);
  const saveStatus = useBoardStore((s) => s.saveStatus);

  const goHome = useBoardStore((s) => s.goHome);
  const renameBoard = useBoardStore((s) => s.renameBoard);
  const exportActiveBoard = useBoardStore((s) => s.exportActiveBoard);
  const focusChapter = useBoardStore((s) => s.focusChapter);
  const addBlankChapter = useBoardStore((s) => s.addBlankChapter);
  const pushToast = useBoardStore((s) => s.pushToast);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(title);
  const [exporting, setExporting] = useState(false);

  const jumpToChapter = (ch: ChapterFrame) => {
    focusChapter(ch, viewport.width, viewport.height);
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const handleAddBlankSection = () => {
    const center = screenToWorld(viewport.width / 2, viewport.height / 2, camera);
    const ch = addBlankChapter(center.x - 420, center.y - 320);
    focusChapter(ch, viewport.width, viewport.height);
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const bundle = await exportActiveBoard();
      const blob = new Blob([JSON.stringify(bundle)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = title.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase() || 'spread';
      a.download = `${safeName}.spreads.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast(`Backed up "${title}"`, 'success');
    } catch (err) {
      console.error('Export failed:', err);
      pushToast('Could not export desk backup.', 'error');
    } finally {
      setExporting(false);
    }
  };

  if (!sidebarOpen) {
    return (
      <div className="fixed top-3 left-3 z-30 flex items-center gap-1 p-1 rounded-[8px] bg-white border border-[#d8e0da] shadow-[0_2px_8px_rgba(25,40,33,0.06)]">
        <button
          type="button"
          title="Back to all desks"
          onClick={() => goHome()}
          className="flex items-center gap-1.5 px-2.5 h-8 rounded-[5px] text-xs font-medium text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Desks</span>
        </button>
        <div className="w-px h-4 bg-[#e7ece8]" />
        <button
          type="button"
          title="Open chapter binder"
          onClick={() => setSidebarOpen(true)}
          className="flex items-center justify-center w-8 h-8 rounded-[5px] text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] transition-colors cursor-pointer"
        >
          <PanelLeftOpen className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <aside className="fixed top-0 left-0 bottom-0 z-30 w-[264px] max-w-[82vw] flex flex-col bg-white border-r border-[#d8e0da]">
      {/* Top Bar: Logo + Back to Home + Collapse */}
      <div className="flex items-center justify-between px-3 h-[54px] border-b border-[#e7ece8] shrink-0">
        <button
          type="button"
          title="Back to all desks"
          onClick={() => goHome()}
          className="flex items-center gap-2 px-2 py-1.5 rounded-[5px] hover:bg-[#f3f4f0] transition-colors cursor-pointer group"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#576a60] group-hover:text-[#192821] transition-colors" />
          <SpreadsLogo size={20} />
        </button>
        <button
          type="button"
          title="Hide binder"
          onClick={() => setSidebarOpen(false)}
          className="p-1.5 rounded-[5px] text-[#576a60] hover:text-[#192821] hover:bg-[#f3f4f0] transition-colors cursor-pointer"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* Current Desk Title (no switcher here — switch desks via Home) */}
      <div className="px-4 py-3 border-b border-[#e7ece8] shrink-0">
        {editingTitle ? (
          <div className="flex items-center gap-1">
            <input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => {
                renameBoard(titleDraft);
                setEditingTitle(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  renameBoard(titleDraft);
                  setEditingTitle(false);
                } else if (e.key === 'Escape') {
                  setEditingTitle(false);
                }
              }}
              className="flex-1 text-sm font-medium text-[#192821] bg-[#f3f4f0] border border-[#3b624f] rounded-[5px] px-2 py-1 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                renameBoard(titleDraft);
                setEditingTitle(false);
              }}
              className="p-1.5 rounded-[5px] bg-[#192821] text-white cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <h1
              onDoubleClick={() => {
                setTitleDraft(title);
                setEditingTitle(true);
              }}
              title="Double-click to rename this desk"
              className="font-editorial text-[19px] font-medium text-[#192821] truncate leading-tight"
            >
              {title}
            </h1>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                title="Rename desk"
                onClick={() => {
                  setTitleDraft(title);
                  setEditingTitle(true);
                }}
                className="p-1 rounded-[5px] text-[#83948b] hover:text-[#192821] hover:bg-[#f3f4f0] cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={exporting}
                title="Back up desk (.spreads.json)"
                onClick={handleExport}
                className="p-1 rounded-[5px] text-[#83948b] hover:text-[#192821] hover:bg-[#f3f4f0] cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Chapter Index Tabs */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-[12px] font-semibold text-[#576a60]">
            Chapters
          </span>
          <button
            type="button"
            title="Add blank chapter section"
            onClick={handleAddBlankSection}
            className="flex items-center gap-1 text-[11.5px] font-medium text-[#576a60] hover:text-[#192821] px-1.5 py-0.5 rounded-[5px] hover:bg-[#f3f4f0] transition-colors cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Add section
          </button>
        </div>

        {content.chapters.length === 0 ? (
          <div className="rounded-[6px] border border-dashed border-[#c8d4cc] bg-[#f9f8f4] p-4">
            <p className="text-[12.5px] text-[#576a60] leading-relaxed">
              Open a PDF to break it into indexed chapter sheets, or add a blank section.
            </p>
            <button
              type="button"
              onClick={onOpenPdfImport}
              className="mt-3 w-full py-1.5 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Open a PDF
            </button>
          </div>
        ) : (
          <div className="space-y-0.5">
            {content.chapters.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => jumpToChapter(ch)}
                className="w-full flex items-center gap-2.5 pl-2 pr-2.5 py-2 rounded-[6px] hover:bg-[#f3f4f0] text-left transition-colors group cursor-pointer"
              >
                <span
                  style={{ backgroundColor: ch.color }}
                  className="w-[3px] h-5 rounded-xs shrink-0"
                />
                <span className="flex-1 min-w-0 text-[13px] font-medium text-[#1f3128] group-hover:text-[#192821] truncate">
                  {ch.title}
                </span>
                {ch.pageStart && ch.pageEnd ? (
                  <span className="text-[11px] text-[#83948b] tabular-nums shrink-0">
                    {ch.pageStart}–{ch.pageEnd}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        )}

        {/* Open Books List */}
        {content.pdfs.length > 0 && (
          <div className="pt-3 border-t border-[#e7ece8]">
            <div className="px-1 mb-1.5 text-[12px] font-semibold text-[#576a60]">
              Open books
            </div>
            <div className="space-y-1">
              {content.pdfs.map((pdf) => (
                <div
                  key={pdf.id}
                  className="flex items-center gap-2 px-2 py-1.5 rounded-[5px] bg-[#f9f8f4] border border-[#e7ece8] text-xs text-[#2d4036]"
                >
                  <FileText className="w-3.5 h-3.5 text-[#3b624f] shrink-0" />
                  <span className="truncate flex-1" title={pdf.fileName}>
                    {pdf.fileName}
                  </span>
                  <span className="text-[11px] text-[#83948b] tabular-nums shrink-0">
                    {pdf.pageCount}p
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer Status Rule */}
      <div className="px-4 py-2.5 border-t border-[#e7ece8] flex items-center justify-between text-[11px] text-[#576a60] bg-[#f9f8f4]">
        <span className="flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              saveStatus === 'saved'
                ? 'bg-emerald-600'
                : saveStatus === 'saving'
                  ? 'bg-[#3b624f] animate-pulse'
                  : 'bg-rose-600'
            }`}
          />
          {saveStatus === 'saved'
            ? 'Saved on this device'
            : saveStatus === 'saving'
              ? 'Saving...'
              : 'Save failed'}
        </span>
        <span className="tabular-nums text-[#83948b]">
          {content.strokes.length} strokes
        </span>
      </div>
    </aside>
  );
};
