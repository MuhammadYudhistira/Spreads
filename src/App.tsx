import React, { useEffect, useState } from 'react';
import { FileUp } from 'lucide-react';
import { useBoardStore } from './store/boardStore';
import { useAuthStore } from './store/authStore';
import {
  fetchSharedBoardByToken,
  setCloudSyncWarningHandler,
} from './storage/cloudSync';
import { setActiveSharedOwnerId } from './pdf/pdfService';
import { HomePage } from './components/HomePage';
import { WhiteboardCanvas } from './components/WhiteboardCanvas';
import { Toolbar } from './components/Toolbar';
import { ChapterSidebar } from './components/ChapterSidebar';
import { PdfImportModal } from './components/PdfImportModal';
import { ExportModal } from './components/ExportModal';
import { ShareModal } from './components/ShareModal';
import { SummarizeChapterModal } from './components/SummarizeChapterModal';
import { CheatSheetDrawer } from './components/CheatSheetDrawer';
import { SharedDeskBanner } from './components/SharedDeskBanner';
import type { ChapterFrame } from './types/board';
import { MobileReviewBar } from './components/MobileReviewBar';
import { ZoomControls } from './components/ZoomControls';
import { ToastBar } from './components/ToastBar';

export const App: React.FC = () => {
  const init = useBoardStore((s) => s.init);
  const reloadAfterCloudSync = useBoardStore((s) => s.reloadAfterCloudSync);
  const resetLocalWorkspace = useBoardStore((s) => s.resetLocalWorkspace);
  const initialized = useBoardStore((s) => s.initialized);
  const view = useBoardStore((s) => s.view);
  const openBoard = useBoardStore((s) => s.openBoard);
  const openSharedBoard = useBoardStore((s) => s.openSharedBoard);
  const goHome = useBoardStore((s) => s.goHome);
  const focusChapter = useBoardStore((s) => s.focusChapter);
  const setSidebarOpen = useBoardStore((s) => s.setSidebarOpen);
  const pushToast = useBoardStore((s) => s.pushToast);
  const initAuth = useAuthStore((s) => s.initAuth);

  const [viewport, setViewport] = useState({ width: 1200, height: 800 });
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [chapterToSummarize, setChapterToSummarize] =
    useState<ChapterFrame | null>(null);
  const [cheatSheetDrawerChapterId, setCheatSheetDrawerChapterId] =
    useState<string | null>(null);
  const [droppedFile, setDroppedFile] = useState<File | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [loadingShared, setLoadingShared] = useState(false);

  useEffect(() => {
    const shareToken = new URLSearchParams(window.location.search).get('share');
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }

    setCloudSyncWarningHandler((message) => {
      pushToast(message, 'info');
    });

    void init().then(async () => {
      void initAuth(
        () => reloadAfterCloudSync(),
        () => resetLocalWorkspace()
      );

      if (shareToken) {
        setLoadingShared(true);
        try {
          const shared = await fetchSharedBoardByToken(shareToken);
          if (shared) {
            setActiveSharedOwnerId(shared.ownerId);
            openSharedBoard(shared.doc, shared.ownerId);
            if (shared.doc.content.chapters.length > 0) {
              focusChapter(
                shared.doc.content.chapters[0],
                window.innerWidth,
                window.innerHeight
              );
            }
          } else {
            pushToast('This shared link is unavailable or was turned off.', 'error');
            window.history.replaceState({}, '', window.location.pathname);
          }
        } catch (err) {
          console.error('Failed to open shared desk:', err);
          pushToast('Could not load shared desk.', 'error');
        } finally {
          setLoadingShared(false);
        }
      }
    });
  }, [
    focusChapter,
    init,
    initAuth,
    openSharedBoard,
    pushToast,
    reloadAfterCloudSync,
    resetLocalWorkspace,
    setSidebarOpen,
  ]);

  // Clear shared PDF owner context whenever leaving shared view
  useEffect(() => {
    if (view !== 'shared') {
      setActiveSharedOwnerId(null);
    }
  }, [view]);

  const handleOpenBoardWithPdfPrompt = async (
    boardId: string,
    file: File | null = null
  ) => {
    await openBoard(boardId);
    setDroppedFile(file);
    setPdfModalOpen(true);
  };

  const handleExitShared = () => {
    setActiveSharedOwnerId(null);
    window.history.replaceState({}, '', window.location.pathname);
    void goHome();
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (view !== 'board') return;
    if (Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      setIsDraggingFile(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (view !== 'board') return;
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (
      file &&
      (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))
    ) {
      setDroppedFile(file);
      setPdfModalOpen(true);
    }
  };

  if (!initialized || loadingShared) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#f9f8f4] text-[#576a60] text-sm">
        {loadingShared ? 'Opening shared study desk...' : 'Opening Spreads...'}
      </div>
    );
  }

  if (view === 'home') {
    return (
      <>
        <HomePage onOpenBoardWithPdfPrompt={handleOpenBoardWithPdfPrompt} />
        <ToastBar />
      </>
    );
  }

  return (
    <main
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative w-full h-full overflow-hidden bg-[#f3f4f0]"
    >
      <WhiteboardCanvas
        onViewportSizeChange={setViewport}
        onRequestPdfImport={() => {
          setDroppedFile(null);
          setPdfModalOpen(true);
        }}
        onSummarizeChapter={(ch) => setChapterToSummarize(ch)}
        onOpenCheatSheet={(ch) => setCheatSheetDrawerChapterId(ch.id)}
      />

      {view === 'shared' ? (
        <SharedDeskBanner onExitShared={handleExitShared} />
      ) : (
        <Toolbar
          onOpenPdfImport={() => {
            setDroppedFile(null);
            setPdfModalOpen(true);
          }}
        />
      )}

      <ChapterSidebar
        viewport={viewport}
        onOpenPdfImport={() => {
          setDroppedFile(null);
          setPdfModalOpen(true);
        }}
        onOpenExport={() => setExportModalOpen(true)}
        onOpenShare={() => setShareModalOpen(true)}
        onSummarizeChapter={(ch) => setChapterToSummarize(ch)}
        onOpenCheatSheet={(ch) => setCheatSheetDrawerChapterId(ch.id)}
        onExitShared={handleExitShared}
      />

      <MobileReviewBar
        viewport={viewport}
        onOpenCheatSheet={(ch) => setCheatSheetDrawerChapterId(ch.id)}
      />

      <ZoomControls viewport={viewport} />

      {view === 'board' && (
        <>
          <PdfImportModal
            open={pdfModalOpen}
            initialFile={droppedFile}
            viewport={viewport}
            onClose={() => {
              setPdfModalOpen(false);
              setDroppedFile(null);
            }}
          />
          <ExportModal
            open={exportModalOpen}
            onClose={() => setExportModalOpen(false)}
          />
          <ShareModal
            open={shareModalOpen}
            onClose={() => setShareModalOpen(false)}
          />
          <SummarizeChapterModal
            chapter={chapterToSummarize}
            onClose={() => setChapterToSummarize(null)}
            onSaved={(chapterId, openInReader) => {
              if (openInReader) setCheatSheetDrawerChapterId(chapterId);
            }}
          />
        </>
      )}

      <CheatSheetDrawer
        chapterId={cheatSheetDrawerChapterId}
        onClose={() => setCheatSheetDrawerChapterId(null)}
        onRegenerate={(ch) => setChapterToSummarize(ch)}
      />

      <ToastBar />

      {/* Full-window PDF drag-and-drop overlay */}
      {isDraggingFile && (
        <div
          onDragLeave={() => setIsDraggingFile(false)}
          className="fixed inset-0 z-50 bg-[#3b624f]/12 backdrop-blur-[2px] border-2 border-dashed border-[#3b624f] flex items-center justify-center pointer-events-none"
        >
          <div className="bg-white border border-[#d8e0da] rounded-[8px] shadow-[0_8px_24px_rgba(25,40,33,0.12)] px-6 py-4 flex items-center gap-3">
            <FileUp className="w-5 h-5 text-[#3b624f]" />
            <span className="text-sm font-semibold text-[#192821]">
              Drop PDF to split into chapter sheets
            </span>
          </div>
        </div>
      )}
    </main>
  );
};

export default App;
