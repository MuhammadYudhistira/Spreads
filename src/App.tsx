import React, { useEffect, useState } from 'react';
import { FileUp } from 'lucide-react';
import { useBoardStore } from './store/boardStore';
import { HomePage } from './components/HomePage';
import { WhiteboardCanvas } from './components/WhiteboardCanvas';
import { Toolbar } from './components/Toolbar';
import { ChapterSidebar } from './components/ChapterSidebar';
import { PdfImportModal } from './components/PdfImportModal';
import { ZoomControls } from './components/ZoomControls';
import { ToastBar } from './components/ToastBar';

export const App: React.FC = () => {
  const init = useBoardStore((s) => s.init);
  const initialized = useBoardStore((s) => s.initialized);
  const view = useBoardStore((s) => s.view);
  const openBoard = useBoardStore((s) => s.openBoard);

  const [viewport, setViewport] = useState({ width: 1200, height: 800 });
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [droppedFile, setDroppedFile] = useState<File | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  useEffect(() => {
    init();
  }, [init]);

  const handleOpenBoardWithPdfPrompt = async (
    boardId: string,
    file: File | null = null
  ) => {
    await openBoard(boardId);
    setDroppedFile(file);
    setPdfModalOpen(true);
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

  if (!initialized) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#f9f8f4] text-[#576a60] text-sm">
        Opening Spreads...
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
      />

      <Toolbar
        onOpenPdfImport={() => {
          setDroppedFile(null);
          setPdfModalOpen(true);
        }}
      />

      <ChapterSidebar
        viewport={viewport}
        onOpenPdfImport={() => {
          setDroppedFile(null);
          setPdfModalOpen(true);
        }}
      />

      <ZoomControls viewport={viewport} />

      <PdfImportModal
        open={pdfModalOpen}
        initialFile={droppedFile}
        viewport={viewport}
        onClose={() => {
          setPdfModalOpen(false);
          setDroppedFile(null);
        }}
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
