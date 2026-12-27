import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Cloud,
  Download,
  FileUp,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useBoardStore } from '../store/boardStore';
import { useAuthStore } from '../store/authStore';
import { prewarmPdfDocuments } from '../pdf/pdfService';
import type { BoardDocument, BoardExportBundle } from '../types/board';
import { BoardPreview } from './BoardPreview';
import { StudioDialog } from './StudioDialog';
import { SpreadsLogo } from './SpreadsLogo';
import { AccountModal } from './AccountModal';

interface HomePageProps {
  onOpenBoardWithPdfPrompt: (boardId: string, file?: File | null) => Promise<void>;
}

const QUICK_SUBJECTS = [
  'Calculus',
  'Physics',
  'Biology',
  'Computer science',
  'History',
  'Exam review',
];

type LibraryFilter = 'all' | 'with-pdf' | 'freehand';

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export const HomePage: React.FC<HomePageProps> = ({
  onOpenBoardWithPdfPrompt,
}) => {
  const boardPreviews = useBoardStore((s) => s.boardPreviews);
  const openBoard = useBoardStore((s) => s.openBoard);
  const createBoard = useBoardStore((s) => s.createBoard);
  const renameBoardById = useBoardStore((s) => s.renameBoardById);
  const deleteBoard = useBoardStore((s) => s.deleteBoard);
  const exportBoardById = useBoardStore((s) => s.exportBoardById);
  const importBoardFromBundle = useBoardStore((s) => s.importBoardFromBundle);
  const pushToast = useBoardStore((s) => s.pushToast);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [draggingPdf, setDraggingPdf] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const authUser = useAuthStore((s) => s.user);
  const syncState = useAuthStore((s) => s.syncState);
  const userAvatar =
    (authUser?.user_metadata?.avatar_url as string | undefined) ||
    (authUser?.user_metadata?.picture as string | undefined);
  const userInitial = (
    (authUser?.user_metadata?.full_name as string | undefined) ||
    authUser?.email ||
    'U'
  )
    .charAt(0)
    .toUpperCase();

  // Create Desk Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [openPdfAfterCreate, setOpenPdfAfterCreate] = useState(false);

  // Rename Desk Modal
  const [renameTarget, setRenameTarget] = useState<BoardDocument | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Delete Desk Modal
  const [deleteTarget, setDeleteTarget] = useState<BoardDocument | null>(null);

  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const quickPdfInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (!isEditing && e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const featuredBoard = boardPreviews.length > 0 ? boardPreviews[0] : null;
  const totalPages = useMemo(
    () => boardPreviews.reduce((acc, b) => acc + b.content.pages.length, 0),
    [boardPreviews]
  );
  const totalChapters = useMemo(
    () => boardPreviews.reduce((acc, b) => acc + b.content.chapters.length, 0),
    [boardPreviews]
  );

  const filteredBoards = useMemo(() => {
    const q = query.trim().toLowerCase();
    return boardPreviews.filter((b) => {
      if (filter === 'with-pdf' && b.content.pdfs.length === 0) return false;
      if (filter === 'freehand' && b.content.pdfs.length > 0) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.content.chapters.some((c) => c.title.toLowerCase().includes(q)) ||
        b.content.pdfs.some((p) => p.fileName.toLowerCase().includes(q))
      );
    });
  }, [boardPreviews, filter, query]);

  const showSpotlight =
    Boolean(featuredBoard) && filter === 'all' && query.trim().length === 0;

  // Exclude featured board from the secondary grid when spotlight is showing (if >1 desks)
  const gridBoards = useMemo(() => {
    if (showSpotlight && featuredBoard && filteredBoards.length > 1) {
      return filteredBoards.filter((b) => b.id !== featuredBoard.id);
    }
    return showSpotlight ? [] : filteredBoards;
  }, [featuredBoard, filteredBoards, showSpotlight]);

  const startDeskFromPdfFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      pushToast('Drop a PDF file (.pdf) to start a book desk.', 'error');
      return;
    }
    const baseName = file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim();
    const created = await createBoard(baseName || 'New book desk', false);
    await onOpenBoardWithPdfPrompt(created.id, file);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTitle.trim() || 'Untitled desk';
    setCreateOpen(false);
    setNewTitle('');

    if (openPdfAfterCreate) {
      const created = await createBoard(clean, false);
      setOpenPdfAfterCreate(false);
      await onOpenBoardWithPdfPrompt(created.id, null);
    } else {
      await createBoard(clean, true);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    await renameBoardById(renameTarget.id, renameDraft);
    pushToast('Desk renamed', 'success');
    setRenameTarget(null);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    const name = deleteTarget.title;
    await deleteBoard(deleteTarget.id);
    setDeleteTarget(null);
    pushToast(`Deleted "${name}"`, 'info');
  };

  const handleBackupBoard = async (board: BoardDocument) => {
    try {
      const bundle = await exportBoardById(board.id);
      const blob = new Blob([JSON.stringify(bundle)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName =
        board.title.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase() || 'spread';
      a.download = `${safeName}.spreads.json`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast(`Backed up "${board.title}"`, 'success');
    } catch (err) {
      console.error('Backup failed:', err);
      pushToast('Could not back up this desk.', 'error');
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const bundle = JSON.parse(text) as BoardExportBundle;
      if (!bundle || bundle.version !== 1 || !bundle.board) {
        throw new Error('Invalid backup');
      }
      const imported = await importBoardFromBundle(bundle, false);
      pushToast(`Restored "${imported.title}"`, 'success');
    } catch (err) {
      console.error('Restore failed:', err);
      pushToast(
        'That file is not a valid Spreads backup (.spreads.json).',
        'error'
      );
    }
  };

  return (
    <div
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes('Files')) {
          e.preventDefault();
          setDraggingPdf(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingPdf(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingPdf(false);
        const file = e.dataTransfer.files?.[0];
        if (file) startDeskFromPdfFile(file);
      }}
      style={{
        backgroundImage:
          'radial-gradient(820px 380px at 86% -4%, rgba(122, 175, 145, 0.16), transparent 72%), radial-gradient(circle, rgba(25, 40, 33, 0.075) 1px, transparent 1px)',
        backgroundSize: '100% 100%, 24px 24px',
      }}
      className="relative w-full max-w-full h-full overflow-y-auto overflow-x-hidden touch-pan-y bg-[#f9f8f4] text-[#192821]"
    >
      {/* Modern Floating Frosted Studio Header */}
      <div className="sticky top-0 z-20 pt-3 sm:pt-3.5 px-3 sm:px-6 pointer-events-none">
        <header className="pointer-events-auto max-w-[1140px] w-full min-w-0 mx-auto h-[54px] sm:h-[58px] px-2.5 sm:px-4 rounded-[14px] bg-white/86 backdrop-blur-xl border border-[#d8e0da]/90 shadow-[0_6px_24px_rgba(25,40,33,0.06),0_1px_2px_rgba(25,40,33,0.04)] flex items-center justify-between gap-2 sm:gap-3">
          {/* Brand */}
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setFilter('all');
            }}
            className="flex items-center pl-0.5 sm:pl-1 rounded-[8px] focus-visible:outline-2 focus-visible:outline-[#3b624f] cursor-pointer shrink-0"
          >
            <SpreadsLogo size={22} className="sm:hidden" />
            <SpreadsLogo size={26} className="hidden sm:inline-flex" />
          </button>

          {/* Center Command Search */}
          <div className="relative flex-1 max-w-[380px] hidden md:block">
            <Search className="w-3.5 h-3.5 text-[#83948b] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search desks, chapters, or PDFs"
              className="w-full h-9 pl-9 pr-9 rounded-[9px] bg-[#f3f4f0]/80 hover:bg-[#f3f4f0] focus:bg-white border border-transparent focus:border-[#3b624f]/50 text-[12.5px] text-[#192821] placeholder:text-[#7c8e84] focus:outline-none transition-colors"
            />
            {query ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-[#83948b] hover:text-[#192821] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-medium text-[#83948b] bg-white border border-[#d8e0da] rounded-[4px]">
                /
              </kbd>
            )}
          </div>

          {/* Action Cluster */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              title="Restore a .spreads.json backup"
              onClick={() => restoreInputRef.current?.click()}
              className="hidden sm:flex items-center gap-1.5 px-2.5 h-9 rounded-[9px] text-[#3f5248] hover:text-[#192821] hover:bg-[#f3f4f0] text-xs font-medium transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Restore</span>
            </button>
            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,.spreads.json"
              onChange={handleRestoreBackup}
              className="hidden"
            />

            <button
              type="button"
              title="Open a PDF"
              onClick={() => quickPdfInputRef.current?.click()}
              className="hidden min-[360px]:flex items-center justify-center sm:justify-start gap-1.5 w-8 sm:w-auto sm:px-3 h-8 sm:h-9 rounded-[9px] bg-[#ebf3ee] hover:bg-[#dcebe2] border border-[#c4dccd] text-[#2f5040] text-xs font-semibold transition-colors cursor-pointer"
            >
              <FileUp className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Open PDF</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setNewTitle('');
                setOpenPdfAfterCreate(false);
                setCreateOpen(true);
              }}
              className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 h-8 sm:h-9 rounded-[9px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold shadow-[0_1px_2px_rgba(25,40,33,0.18)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>
                New<span className="hidden sm:inline"> desk</span>
              </span>
            </button>

            <div className="w-px h-5 bg-[#e7ece8] mx-0.5 hidden sm:block" />

            {/* Google Account / Cloud Sync Trigger */}
            {authUser ? (
              <button
                type="button"
                title={
                  syncState === 'syncing'
                    ? 'Syncing with Supabase...'
                    : syncState === 'offline'
                      ? 'Offline (local changes saved)'
                      : 'Cloud sync active'
                }
                onClick={() => setAccountOpen(true)}
                className="relative flex items-center gap-1.5 pl-0.5 pr-1.5 sm:pl-1 sm:pr-2 h-8 sm:h-9 rounded-[9px] hover:bg-[#f3f4f0] transition-colors cursor-pointer"
              >
                {userAvatar ? (
                  <img
                    src={userAvatar}
                    alt="Account"
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 sm:w-7 sm:h-7 rounded-full border border-[#d8e0da] object-cover"
                  />
                ) : (
                  <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[#3b624f] text-white text-xs font-semibold flex items-center justify-center">
                    {userInitial}
                  </span>
                )}
                <span
                  className={`w-2 h-2 rounded-full ${
                    syncState === 'syncing'
                      ? 'bg-[#7aaf91] animate-pulse'
                      : syncState === 'offline'
                        ? 'bg-amber-500'
                        : syncState === 'error'
                          ? 'bg-rose-500'
                          : 'bg-[#3b624f]'
                  }`}
                />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAccountOpen(true)}
                className="flex items-center gap-1 sm:gap-1.5 px-2.5 h-8 sm:h-9 rounded-[9px] border border-[#d8e0da] bg-white hover:bg-[#f3f4f0] text-[#192821] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <Cloud className="w-3.5 h-3.5 text-[#3b624f] shrink-0" />
                <span>Sign in</span>
              </button>
            )}
          </div>
        </header>
      </div>

      {/* Hidden Quick-PDF File Input */}
      <input
        ref={quickPdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) startDeskFromPdfFile(file);
        }}
        className="hidden"
      />

      <main className="max-w-[1140px] w-full mx-auto px-3 sm:px-6 pt-6 sm:pt-8 pb-12 space-y-8 sm:space-y-9">
        {/* Clean Editorial Studio Intro */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-editorial text-[32px] sm:text-[38px] font-medium leading-[1.1] tracking-[-0.02em] text-[#192821]">
              Your study studio
            </h1>
            <p className="text-[13.5px] text-[#576a60] mt-1.5 leading-relaxed">
              Drop a textbook PDF anywhere to start a desk, or pick up where you left off.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-[#576a60] tabular-nums shrink-0">
            <span className="px-2.5 py-1 rounded-[7px] bg-white/85 border border-[#d8e0da]">
              {boardPreviews.length}{' '}
              {boardPreviews.length === 1 ? 'desk' : 'desks'}
            </span>
            {totalChapters > 0 && (
              <span className="px-2.5 py-1 rounded-[7px] bg-white/85 border border-[#d8e0da]">
                {totalChapters} {totalChapters === 1 ? 'chapter' : 'chapters'}
              </span>
            )}
            {totalPages > 0 && (
              <span className="px-2.5 py-1 rounded-[7px] bg-white/85 border border-[#d8e0da]">
                {totalPages} pages
              </span>
            )}
          </div>
        </section>

        {/* Empty Library Welcome */}
        {boardPreviews.length === 0 ? (
          <section className="bg-white rounded-[12px] border border-[#d8e0da] shadow-[0_12px_32px_rgba(25,40,33,0.06)] p-8 sm:p-10 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
            <div className="md:col-span-6 space-y-4">
              <h2 className="font-editorial text-[28px] font-medium leading-[1.2] text-[#192821]">
                Place your first textbook on the desk
              </h2>
              <p className="text-[14px] text-[#576a60] leading-relaxed">
                Drop any PDF to split it into chapter sheets—using bookmarks, Table of
                Contents text, or image OCR—with plenty of room beside every page for
                stylus notes and diagrams.
              </p>
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => quickPdfInputRef.current?.click()}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-[7px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-[13px] font-semibold cursor-pointer"
                >
                  <FileUp className="w-4 h-4" />
                  Choose a PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewTitle('');
                    setOpenPdfAfterCreate(false);
                    setCreateOpen(true);
                  }}
                  className="px-4 py-2.5 rounded-[7px] bg-white border border-[#d8e0da] hover:bg-[#f3f4f0] text-[#192821] text-[13px] font-medium cursor-pointer"
                >
                  Create blank desk
                </button>
              </div>
            </div>
            <div className="md:col-span-6 rounded-[8px] overflow-hidden border border-[#e7ece8]">
              <BoardPreview
                variant="hero"
                content={{
                  chapters: [],
                  pages: [],
                  strokes: [],
                  notes: [],
                  arrows: [],
                  shapes: [],
                  pdfs: [],
                }}
              />
            </div>
          </section>
        ) : (
          <>
            {/* Featured "Continue Studying" Hero Desk */}
            {showSpotlight && featuredBoard && (
              <section
                onMouseEnter={() => {
                  if (featuredBoard.content.pdfs.length > 0) {
                    prewarmPdfDocuments(featuredBoard.content.pdfs.map((p) => p.id));
                  }
                }}
                onClick={() => openBoard(featuredBoard.id)}
                className="group grid grid-cols-1 lg:grid-cols-12 bg-white rounded-[12px] border border-[#d8e0da] hover:border-[#3b624f] shadow-[0_10px_32px_rgba(25,40,33,0.06)] hover:shadow-[0_16px_44px_rgba(59,98,79,0.10)] transition-all overflow-hidden cursor-pointer"
              >
                {/* Live High-Res Miniature Whiteboard Canvas */}
                <div className="lg:col-span-7 min-w-0 relative border-b lg:border-b-0 lg:border-r border-[#e7ece8]">
                  <BoardPreview content={featuredBoard.content} variant="hero" />

                  <div className="absolute top-3.5 left-3.5 right-3.5 flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 rounded-[5px] bg-white/95 backdrop-blur-xs border border-[#d8e0da] text-[11px] font-semibold text-[#192821] shadow-2xs">
                      Continue studying
                    </span>
                    <span className="px-2 py-1 rounded-[5px] bg-white/90 backdrop-blur-xs border border-[#e7ece8] text-[11px] text-[#576a60] tabular-nums">
                      Edited {formatRelativeTime(featuredBoard.updatedAt)}
                    </span>
                  </div>
                </div>

                {/* Editorial Desk Summary & Chapter Index */}
                <div className="lg:col-span-5 min-w-0 p-5 sm:p-7 flex flex-col justify-between gap-5">
                  <div className="space-y-4 min-w-0">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="font-editorial text-[24px] sm:text-[28px] font-medium leading-[1.18] text-[#192821] group-hover:text-[#3b624f] transition-colors break-words min-w-0">
                        {featuredBoard.title}
                      </h2>
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-0.5 shrink-0"
                      >
                        <button
                          type="button"
                          title="Rename desk"
                          onClick={() => {
                            setRenameTarget(featuredBoard);
                            setRenameDraft(featuredBoard.title);
                          }}
                          className="p-1.5 rounded-[5px] text-[#83948b] hover:text-[#192821] hover:bg-[#f3f4f0] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Back up desk"
                          onClick={() => handleBackupBoard(featuredBoard)}
                          className="p-1.5 rounded-[5px] text-[#83948b] hover:text-[#192821] hover:bg-[#f3f4f0] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete desk"
                          onClick={() => setDeleteTarget(featuredBoard)}
                          className="p-1.5 rounded-[5px] text-[#83948b] hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Miniature Chapter Index Preview */}
                    {featuredBoard.content.chapters.length > 0 ? (
                      <div className="space-y-1.5">
                        <div className="text-[11.5px] font-medium text-[#576a60]">
                          Chapters on this desk
                        </div>
                        <div className="space-y-1">
                          {featuredBoard.content.chapters.slice(0, 4).map((ch) => (
                            <div
                              key={ch.id}
                              className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-[6px] bg-[#f9f8f4] border border-[#e7ece8]"
                            >
                              <span
                                style={{ backgroundColor: ch.color }}
                                className="w-[3px] h-4 rounded-xs shrink-0"
                              />
                              <span className="text-xs font-medium text-[#1f3128] truncate flex-1">
                                {ch.title}
                              </span>
                              {ch.pageStart && ch.pageEnd && (
                                <span className="text-[11px] text-[#83948b] tabular-nums shrink-0">
                                  p. {ch.pageStart}–{ch.pageEnd}
                                </span>
                              )}
                            </div>
                          ))}
                          {featuredBoard.content.chapters.length > 4 && (
                            <div className="text-[11px] text-[#576a60] pl-2 pt-0.5 tabular-nums">
                              +{featuredBoard.content.chapters.length - 4} more chapters
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <p className="text-[13px] text-[#576a60] leading-relaxed">
                        This desk is open and ready. Resume writing or drop a textbook PDF
                        inside to break it down by chapter.
                      </p>
                    )}
                  </div>

                  {/* Stats + Primary Resume CTA */}
                  <div className="space-y-4 pt-3 border-t border-[#e7ece8]">
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="rounded-[6px] bg-[#f9f8f4] px-2.5 py-2 border border-[#e7ece8]">
                        <div className="text-[15px] font-semibold text-[#192821] tabular-nums">
                          {featuredBoard.content.chapters.length}
                        </div>
                        <div className="text-[11px] text-[#576a60]">Chapters</div>
                      </div>
                      <div className="rounded-[6px] bg-[#f9f8f4] px-2.5 py-2 border border-[#e7ece8]">
                        <div className="text-[15px] font-semibold text-[#192821] tabular-nums">
                          {featuredBoard.content.pages.length}
                        </div>
                        <div className="text-[11px] text-[#576a60]">Pages</div>
                      </div>
                      <div className="rounded-[6px] bg-[#f9f8f4] px-2.5 py-2 border border-[#e7ece8]">
                        <div className="text-[15px] font-semibold text-[#192821] tabular-nums">
                          {featuredBoard.content.strokes.length +
                            featuredBoard.content.notes.length}
                        </div>
                        <div className="text-[11px] text-[#576a60]">Marks</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openBoard(featuredBoard.id);
                      }}
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-[7px] bg-[#3b624f] group-hover:bg-[#2f5040] text-white text-[13px] font-semibold transition-colors cursor-pointer"
                    >
                      Open desk
                      <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Desks Library Grid Section */}
            <section className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <h2 className="font-editorial text-[22px] font-medium text-[#192821]">
                    {showSpotlight && boardPreviews.length > 1
                      ? 'Other study desks'
                      : 'All study desks'}
                  </h2>
                  {totalChapters > 0 && (
                    <span className="text-xs text-[#576a60] tabular-nums">
                      {totalChapters} total chapters
                    </span>
                  )}
                </div>

                {/* Filter Tabs + Search */}
                <div className="flex flex-wrap items-center gap-2">
                  {boardPreviews.length > 1 && (
                    <div className="flex items-center p-0.5 rounded-[7px] bg-white border border-[#d8e0da]">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'with-pdf', label: 'With books' },
                          { id: 'freehand', label: 'Blank & notes' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFilter(tab.id)}
                          className={`px-2.5 py-1 rounded-[5px] text-xs font-medium transition-colors cursor-pointer ${
                            filter === tab.id
                              ? 'bg-[#192821] text-white'
                              : 'text-[#576a60] hover:text-[#192821]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {boardPreviews.length >= 2 && (
                    <div className="relative md:hidden w-full sm:w-auto">
                      <Search className="w-3.5 h-3.5 text-[#83948b] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search desks"
                        className="pl-8 pr-3 h-8 w-full sm:w-[180px] rounded-[7px] bg-white border border-[#d8e0da] text-xs text-[#192821] placeholder:text-[#83948b] focus:outline-none focus:border-[#3b624f]"
                      />
                    </div>
                  )}
                </div>
              </div>

              {filteredBoards.length === 0 ? (
                <div className="rounded-[10px] bg-white border border-[#d8e0da] p-8 text-center">
                  <p className="text-sm font-medium text-[#192821]">
                    No desks match your filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setFilter('all');
                    }}
                    className="mt-3 text-xs font-semibold text-[#3b624f] hover:underline cursor-pointer"
                  >
                    Show all desks
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {gridBoards.map((board) => {
                    const chapterCount = board.content.chapters.length;
                    const pageCount = board.content.pages.length;
                    const noteCount = board.content.notes.length;
                    const strokeCount = board.content.strokes.length;

                    return (
                      <article
                        key={board.id}
                        onMouseEnter={() => {
                          if (board.content.pdfs.length > 0) {
                            prewarmPdfDocuments(board.content.pdfs.map((p) => p.id));
                          }
                        }}
                        onClick={() => openBoard(board.id)}
                        className="group relative min-w-0 flex flex-col bg-white rounded-[10px] border border-[#d8e0da] hover:border-[#3b624f] shadow-[0_2px_10px_rgba(25,40,33,0.04)] hover:shadow-[0_12px_28px_rgba(25,40,33,0.09)] transition-all overflow-hidden cursor-pointer"
                      >
                        <div className="relative border-b border-[#e7ece8]">
                          <BoardPreview content={board.content} variant="card" />

                          {pageCount > 0 && (
                            <span className="absolute bottom-2.5 left-2.5 flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-white/92 backdrop-blur-xs border border-[#d8e0da] text-[10.5px] font-medium text-[#192821] tabular-nums">
                              <BookOpen className="w-3 h-3 text-[#3b624f]" />
                              {pageCount} pages
                            </span>
                          )}
                        </div>

                        {/* Hover Actions */}
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute top-2.5 right-2.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity bg-white/95 backdrop-blur-xs border border-[#d8e0da] rounded-[6px] p-1 shadow-xs"
                        >
                          <button
                            type="button"
                            title="Rename desk"
                            onClick={() => {
                              setRenameTarget(board);
                              setRenameDraft(board.title);
                            }}
                            className="p-1.5 rounded-[4px] text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Back up desk"
                            onClick={() => handleBackupBoard(board)}
                            className="p-1.5 rounded-[4px] text-[#3f5248] hover:bg-[#f3f4f0] hover:text-[#192821] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Delete desk"
                            onClick={() => setDeleteTarget(board)}
                            className="p-1.5 rounded-[4px] text-[#3f5248] hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Card Details */}
                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="font-editorial text-[19px] font-medium text-[#192821] group-hover:text-[#3b624f] transition-colors truncate">
                                {board.title}
                              </h3>
                              <span className="text-[11px] text-[#83948b] shrink-0 pt-1 tabular-nums">
                                {formatRelativeTime(board.updatedAt)}
                              </span>
                            </div>

                            {chapterCount > 0 && (
                              <div className="flex items-center gap-1 mt-2">
                                {board.content.chapters.slice(0, 9).map((ch) => (
                                  <span
                                    key={ch.id}
                                    title={ch.title}
                                    style={{ backgroundColor: ch.color }}
                                    className="h-1.5 flex-1 max-w-[24px] rounded-[1px]"
                                  />
                                ))}
                                {chapterCount > 9 && (
                                  <span className="text-[10px] text-[#83948b] ml-0.5 tabular-nums">
                                    +{chapterCount - 9}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-3 text-[11.5px] text-[#576a60] tabular-nums pt-2.5 border-t border-[#e7ece8]">
                            <span className="flex items-center gap-1">
                              <Layers className="w-3 h-3 text-[#83948b]" />
                              {chapterCount} {chapterCount === 1 ? 'chapter' : 'chapters'}
                            </span>
                            {noteCount > 0 && (
                              <span>
                                {noteCount} {noteCount === 1 ? 'note' : 'notes'}
                              </span>
                            )}
                            {strokeCount > 0 && (
                              <span>{strokeCount} strokes</span>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}

                  {/* Create New Desk Card */}
                  {!query.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewTitle('');
                        setOpenPdfAfterCreate(false);
                        setCreateOpen(true);
                      }}
                      className="group flex flex-col items-center justify-center gap-2.5 min-h-[250px] rounded-[10px] border border-dashed border-[#c8d4cc] bg-white/60 hover:bg-white hover:border-[#3b624f] text-[#576a60] hover:text-[#3b624f] transition-all cursor-pointer p-6"
                    >
                      <div className="w-11 h-11 rounded-[8px] bg-white border border-[#d8e0da] group-hover:border-[#3b624f] group-hover:bg-[#ebf3ee] flex items-center justify-center transition-colors">
                        <Plus className="w-5 h-5" />
                      </div>
                      <span className="text-[14px] font-semibold text-[#192821] group-hover:text-[#3b624f]">
                        New study desk
                      </span>
                      <span className="text-[12px] text-[#83948b] text-center max-w-[200px]">
                        Start a blank sheet or import a textbook PDF
                      </span>
                    </button>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Full-Window Drop PDF Overlay on Home Page */}
      {draggingPdf && (
        <div
          onDragLeave={() => setDraggingPdf(false)}
          className="fixed inset-0 z-50 bg-[#3b624f]/10 backdrop-blur-[2px] border-2 border-dashed border-[#3b624f] flex items-center justify-center pointer-events-none"
        >
          <div className="bg-white border border-[#d8e0da] rounded-[10px] shadow-[0_12px_36px_rgba(25,40,33,0.14)] px-6 py-4 flex items-center gap-3">
            <FileUp className="w-5 h-5 text-[#3b624f]" />
            <span className="text-sm font-semibold text-[#192821]">
              Drop PDF to create a new desk and split chapters
            </span>
          </div>
        </div>
      )}

      {/* Create Desk Modal */}
      <StudioDialog
        open={createOpen}
        title="Create a new study desk"
        description="Name your desk by subject or textbook. You can spread multiple PDFs onto the same desk."
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-3.5 py-2 rounded-[6px] text-xs font-medium text-[#3f5248] hover:bg-[#e7ece8]/80 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-desk-form"
              className="px-4 py-2 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold cursor-pointer"
            >
              {openPdfAfterCreate ? 'Create and open PDF' : 'Create desk'}
            </button>
          </>
        }
      >
        <form id="create-desk-form" onSubmit={handleCreateSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="new-desk-name"
              className="block text-xs font-semibold text-[#192821] mb-1.5"
            >
              Desk name
            </label>
            <input
              id="new-desk-name"
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Calculus II, Biology 101"
              className="w-full px-3 py-2 rounded-[6px] bg-white border border-[#d8e0da] text-sm text-[#192821] placeholder:text-[#83948b] focus:outline-none focus:border-[#3b624f]"
            />
          </div>

          <div>
            <span className="block text-[11.5px] font-medium text-[#576a60] mb-2">
              Quick ideas
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_SUBJECTS.map((subj) => (
                <button
                  key={subj}
                  type="button"
                  onClick={() => setNewTitle(subj)}
                  className={`px-2.5 py-1 rounded-[5px] text-xs font-medium border transition-colors cursor-pointer ${
                    newTitle === subj
                      ? 'bg-[#ebf3ee] border-[#3b624f] text-[#3b624f]'
                      : 'bg-[#f9f8f4] border-[#e7ece8] text-[#3f5248] hover:border-[#c8d4cc]'
                  }`}
                >
                  {subj}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2.5 pt-1 text-xs text-[#192821] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={openPdfAfterCreate}
              onChange={(e) => setOpenPdfAfterCreate(e.target.checked)}
              className="accent-[#3b624f] w-3.5 h-3.5"
            />
            Open a PDF immediately after creating this desk
          </label>
        </form>
      </StudioDialog>

      {/* Rename Desk Modal */}
      <StudioDialog
        open={Boolean(renameTarget)}
        title="Rename desk"
        onClose={() => setRenameTarget(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setRenameTarget(null)}
              className="px-3.5 py-2 rounded-[6px] text-xs font-medium text-[#3f5248] hover:bg-[#e7ece8]/80 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="rename-desk-form"
              className="px-4 py-2 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold cursor-pointer"
            >
              Save name
            </button>
          </>
        }
      >
        <form id="rename-desk-form" onSubmit={handleRenameSubmit}>
          <label
            htmlFor="rename-desk-input"
            className="block text-xs font-semibold text-[#192821] mb-1.5"
          >
            Desk name
          </label>
          <input
            id="rename-desk-input"
            autoFocus
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            className="w-full px-3 py-2 rounded-[6px] bg-white border border-[#d8e0da] text-sm text-[#192821] focus:outline-none focus:border-[#3b624f]"
          />
        </form>
      </StudioDialog>

      {/* Delete Desk Confirmation Modal */}
      <StudioDialog
        open={Boolean(deleteTarget)}
        title="Delete this desk?"
        description={
          deleteTarget
            ? `"${deleteTarget.title}" and all PDFs, strokes, and notes inside it will be permanently removed from this device.`
            : undefined
        }
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="px-3.5 py-2 rounded-[6px] text-xs font-medium text-[#3f5248] hover:bg-[#e7ece8]/80 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteConfirm}
              className="px-4 py-2 rounded-[6px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
            >
              Delete desk
            </button>
          </>
        }
      >
        {deleteTarget && (
          <div className="rounded-[6px] bg-[#f9f8f4] border border-[#e7ece8] p-3 text-xs text-[#576a60] flex items-center justify-between tabular-nums">
            <span>{deleteTarget.content.chapters.length} chapters</span>
            <span>{deleteTarget.content.pages.length} PDF pages</span>
            <span>{deleteTarget.content.strokes.length} strokes</span>
          </div>
        )}
      </StudioDialog>
      {/* Account & Google OAuth Cloud Sync Modal */}
      <AccountModal open={accountOpen} onClose={() => setAccountOpen(false)} />
    </div>
  );
};
