import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookMarked,
  BookOpen,
  Check,
  Download,
  FileDown,
  FileText,
  FolderPlus,
  Link2,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  RefreshCw,
  Share2,
  Sparkles,
} from 'lucide-react';
import { useBoardStore } from '../store/boardStore';
import { useAuthStore } from '../store/authStore';
import {
  getPdfLoadStatus,
  registerPdfBuffer,
  resetFailedPdfLoads,
  subscribePdfStatus,
} from '../pdf/pdfService';
import { storageRepo } from '../storage/indexedDbRepo';
import { uploadPdfBlobToCloud } from '../storage/cloudSync';
import type { ChapterFrame } from '../types/board';
import { screenToWorld } from '../utils/geometry';
import { SpreadsLogo } from './SpreadsLogo';

interface ChapterSidebarProps {
  viewport: { width: number; height: number };
  onOpenPdfImport: () => void;
  onOpenExport: () => void;
  onOpenShare: () => void;
  onSummarizeChapter?: (chapter: ChapterFrame) => void;
  onOpenCheatSheet?: (chapter: ChapterFrame) => void;
  onExitShared?: () => void;
}

export const ChapterSidebar: React.FC<ChapterSidebarProps> = ({
  viewport,
  onOpenPdfImport,
  onOpenExport,
  onOpenShare,
  onSummarizeChapter,
  onOpenCheatSheet,
  onExitShared,
}) => {
  const sidebarOpen = useBoardStore((s) => s.sidebarOpen);
  const setSidebarOpen = useBoardStore((s) => s.setSidebarOpen);

  const view = useBoardStore((s) => s.view);
  const activeBoardId = useBoardStore((s) => s.activeBoardId);
  const title = useBoardStore((s) => s.title);
  const isPublic = useBoardStore((s) => s.isPublic);
  const reviewMode = useBoardStore((s) => s.reviewMode);
  const camera = useBoardStore((s) => s.camera);
  const content = useBoardStore((s) => s.content);
  const saveStatus = useBoardStore((s) => s.saveStatus);
  const authUser = useAuthStore((s) => s.user);
  const syncState = useAuthStore((s) => s.syncState);

  const goHome = useBoardStore((s) => s.goHome);
  const renameBoard = useBoardStore((s) => s.renameBoard);
  const exportActiveBoard = useBoardStore((s) => s.exportActiveBoard);
  const focusChapter = useBoardStore((s) => s.focusChapter);
  const addBlankChapter = useBoardStore((s) => s.addBlankChapter);
  const setReviewMode = useBoardStore((s) => s.setReviewMode);
  const pushToast = useBoardStore((s) => s.pushToast);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(title);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [, setPdfStatusTick] = useState(0);
  const relinkTargetRef = useRef<{ pdfId: string; fileName: string } | null>(null);
  const relinkInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return subscribePdfStatus(() => {
      setPdfStatusTick((t) => t + 1);
    });
  }, []);

  const handleTriggerRelinkPdf = (pdfId: string, fileName: string) => {
    relinkTargetRef.current = { pdfId, fileName };
    if (relinkInputRef.current) {
      relinkInputRef.current.value = '';
      relinkInputRef.current.click();
    }
  };

  const handleRelinkFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    const target = relinkTargetRef.current;
    if (!file || !target || !activeBoardId) return;

    try {
      const buffer = await file.arrayBuffer();
      await storageRepo.savePdfBlob(
        target.pdfId,
        activeBoardId,
        target.fileName || file.name,
        buffer
      );
      registerPdfBuffer(target.pdfId, buffer);
      pushToast(`Restored "${target.fileName || file.name}"`, 'success');

      if (authUser) {
        void uploadPdfBlobToCloud(
          authUser.id,
          target.pdfId,
          target.fileName || file.name
        ).catch((err) => {
          console.warn('Could not upload relinked PDF to cloud:', err);
        });
      }
    } catch (err) {
      console.error('Failed to relink PDF:', err);
      pushToast('Could not read that PDF file.', 'error');
    } finally {
      relinkTargetRef.current = null;
    }
  };

  const isSharedView = view === 'shared';

  const handleBackHome = () => {
    if (isSharedView && onExitShared) {
      onExitShared();
    } else {
      void goHome();
    }
  };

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

  const handleExportJsonBackup = async () => {
    setExportingBackup(true);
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
      setExportingBackup(false);
    }
  };

  if (!sidebarOpen) {
    return (
      <div className="fixed top-3 left-3 z-30 flex items-center gap-1 p-1 rounded-[8px] bg-white border border-[#d8e0da] shadow-[0_2px_8px_rgba(25,40,33,0.06)]">
        <button
          type="button"
          title="Back to all desks"
          onClick={handleBackHome}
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
          onClick={handleBackHome}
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

      {/* Current Desk Title + Quick Desk Actions */}
      <div className="px-4 py-3 border-b border-[#e7ece8] space-y-2.5 shrink-0">
        {editingTitle && !isSharedView ? (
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
                if (isSharedView) return;
                setTitleDraft(title);
                setEditingTitle(true);
              }}
              title={isSharedView ? title : 'Double-click to rename this desk'}
              className="font-editorial text-[19px] font-medium text-[#192821] truncate leading-tight"
            >
              {title}
            </h1>
            {!isSharedView && (
              <button
                type="button"
                title="Rename desk"
                onClick={() => {
                  setTitleDraft(title);
                  setEditingTitle(true);
                }}
                className="p-1 rounded-[5px] text-[#83948b] hover:text-[#192821] hover:bg-[#f3f4f0] cursor-pointer shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Action Strip: Review Mode, Export PDF/PNG, Share Link, JSON Backup */}
        {!isSharedView && (
          <div className="grid grid-cols-4 gap-1">
            <button
              type="button"
              title="Toggle clean chapter Review / Reader mode"
              onClick={() => {
                setReviewMode(!reviewMode);
              }}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[6px] border text-[10.5px] font-medium transition-colors cursor-pointer ${
                reviewMode
                  ? 'bg-[#ebf3ee] border-[#c4dccd] text-[#2f5040]'
                  : 'bg-[#f9f8f4] border-[#e7ece8] text-[#3f5248] hover:bg-[#f3f4f0]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Read</span>
            </button>

            <button
              type="button"
              title="Export annotated PDF or PNG"
              onClick={onOpenExport}
              className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[6px] border bg-[#f9f8f4] border-[#e7ece8] text-[#3f5248] hover:bg-[#f3f4f0] text-[10.5px] font-medium transition-colors cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>

            <button
              type="button"
              title={isPublic ? 'Shared link is active' : 'Share read-only link'}
              onClick={onOpenShare}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[6px] border text-[10.5px] font-medium transition-colors cursor-pointer ${
                isPublic
                  ? 'bg-[#ebf3ee] border-[#c4dccd] text-[#2f5040]'
                  : 'bg-[#f9f8f4] border-[#e7ece8] text-[#3f5248] hover:bg-[#f3f4f0]'
              }`}
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>

            <button
              type="button"
              disabled={exportingBackup}
              title="Download .spreads.json backup"
              onClick={() => void handleExportJsonBackup()}
              className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-[6px] border bg-[#f9f8f4] border-[#e7ece8] text-[#3f5248] hover:bg-[#f3f4f0] text-[10.5px] font-medium transition-colors cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Backup</span>
            </button>
          </div>
        )}
      </div>

      {/* Chapter Index Tabs */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-[12px] font-semibold text-[#576a60]">
            Chapters
          </span>
          {!isSharedView && (
            <button
              type="button"
              title="Add blank chapter section"
              onClick={handleAddBlankSection}
              className="flex items-center gap-1 text-[11.5px] font-medium text-[#576a60] hover:text-[#192821] px-1.5 py-0.5 rounded-[5px] hover:bg-[#f3f4f0] transition-colors cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Add section
            </button>
          )}
        </div>

        {content.chapters.length === 0 ? (
          <div className="rounded-[6px] border border-dashed border-[#c8d4cc] bg-[#f9f8f4] p-4">
            <p className="text-[12.5px] text-[#576a60] leading-relaxed">
              {isSharedView
                ? 'This shared desk has no chapter frames.'
                : 'Open a PDF to break it into indexed chapter sheets, or add a blank section.'}
            </p>
            {!isSharedView && (
              <button
                type="button"
                onClick={onOpenPdfImport}
                className="mt-3 w-full py-1.5 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Open a PDF
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-0.5">
            {content.chapters.map((ch) => {
              const hasPages = content.pages.some((p) => p.chapterId === ch.id);
              return (
                <div
                  key={ch.id}
                  className="flex items-center gap-1 rounded-[6px] hover:bg-[#f3f4f0] transition-colors group"
                >
                  <button
                    type="button"
                    onClick={() => jumpToChapter(ch)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 pl-2 pr-1.5 py-2 text-left cursor-pointer"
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
                  {ch.cheatSheet && onOpenCheatSheet ? (
                    <button
                      type="button"
                      title="Open chapter cheat sheet & self-quiz"
                      onClick={() => {
                        onOpenCheatSheet(ch);
                        if (window.innerWidth < 768) {
                          setSidebarOpen(false);
                        }
                      }}
                      className="mr-1.5 p-1.5 rounded-[5px] text-[#3b624f] bg-[#ebf3ee]/70 hover:bg-[#dcebe1] hover:text-[#192821] transition-colors cursor-pointer shrink-0"
                    >
                      <BookMarked className="w-3.5 h-3.5" />
                    </button>
                  ) : !isSharedView && hasPages && onSummarizeChapter ? (
                    <button
                      type="button"
                      title="Generate AI chapter cheat sheet"
                      onClick={() => {
                        onSummarizeChapter(ch);
                        if (window.innerWidth < 768) {
                          setSidebarOpen(false);
                        }
                      }}
                      className="mr-1.5 p-1.5 rounded-[5px] text-[#576a60] opacity-70 sm:opacity-0 sm:group-hover:opacity-100 hover:opacity-100 hover:bg-[#ebf3ee] hover:text-[#2f5040] transition-all cursor-pointer shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {/* Open Books List */}
        {content.pdfs.length > 0 && (
          <div className="pt-3 border-t border-[#e7ece8]">
            <input
              ref={relinkInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => void handleRelinkFileChange(e)}
              className="hidden"
            />
            <div className="px-1 mb-1.5 text-[12px] font-semibold text-[#576a60]">
              Open books
            </div>
            <div className="space-y-1.5">
              {content.pdfs.map((pdf) => {
                const status = getPdfLoadStatus(pdf.id);
                const isMissing =
                  status === 'missing_auth' ||
                  status === 'missing_cloud' ||
                  status === 'offline' ||
                  status === 'error';
                const isDownloading = status === 'downloading';

                return (
                  <div
                    key={pdf.id}
                    className={`px-2 py-1.5 rounded-[5px] border text-xs ${
                      isMissing
                        ? 'bg-amber-50/70 border-amber-200 text-[#2d4036]'
                        : 'bg-[#f9f8f4] border-[#e7ece8] text-[#2d4036]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {isDownloading ? (
                        <Loader2 className="w-3.5 h-3.5 text-[#3b624f] animate-spin shrink-0" />
                      ) : (
                        <FileText
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isMissing ? 'text-amber-600' : 'text-[#3b624f]'
                          }`}
                        />
                      )}
                      <span className="truncate flex-1" title={pdf.fileName}>
                        {pdf.fileName}
                      </span>
                      <span className="text-[11px] text-[#83948b] tabular-nums shrink-0">
                        {pdf.pageCount}p
                      </span>
                    </div>

                    {isDownloading && (
                      <div className="mt-1 text-[10.5px] text-[#576a60]">
                        Downloading from cloud...
                      </div>
                    )}

                    {isMissing && !isSharedView && (
                      <div className="mt-1.5 flex items-center justify-between gap-1.5">
                        <span className="text-[10.5px] text-amber-800 truncate">
                          {status === 'missing_auth'
                            ? 'Sign in or relink file'
                            : status === 'offline'
                              ? 'Offline — not cached'
                              : 'Missing on this device'}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            title="Retry loading PDF"
                            onClick={() => resetFailedPdfLoads(pdf.id)}
                            className="p-1 rounded-[4px] border border-amber-300 bg-white hover:bg-amber-50 text-amber-900 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            title="Re-attach local PDF file without losing chapters or notes"
                            onClick={() =>
                              handleTriggerRelinkPdf(pdf.id, pdf.fileName)
                            }
                            className="flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] bg-[#192821] hover:bg-[#2a3f35] text-white text-[10.5px] font-medium cursor-pointer"
                          >
                            <Link2 className="w-3 h-3" />
                            Relink
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Footer Status Rule */}
      <div className="px-4 py-2.5 border-t border-[#e7ece8] flex items-center justify-between text-[11px] text-[#576a60] bg-[#f9f8f4]">
        <span className="flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              isSharedView
                ? 'bg-[#7aaf91]'
                : saveStatus === 'error' || (authUser && syncState === 'error')
                  ? 'bg-rose-600'
                  : saveStatus === 'saving' || (authUser && syncState === 'syncing')
                    ? 'bg-[#7aaf91] animate-pulse'
                    : authUser && syncState === 'offline'
                      ? 'bg-amber-500'
                      : 'bg-[#3b624f]'
            }`}
          />
          {isSharedView
            ? 'Shared read-only view'
            : saveStatus === 'saving'
              ? 'Saving...'
              : saveStatus === 'error'
                ? 'Save failed'
                : authUser
                  ? syncState === 'syncing'
                    ? 'Syncing...'
                    : syncState === 'offline'
                      ? 'Saved offline'
                      : syncState === 'error'
                        ? 'Local only (sync error)'
                        : 'Saved & synced'
                  : 'Saved on this device'}
        </span>
        <span className="tabular-nums text-[#83948b]">
          {content.strokes.length} strokes
        </span>
      </div>
    </aside>
  );
};
