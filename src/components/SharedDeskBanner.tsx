import React, { useState } from 'react';
import { CopyPlus, Eye, Home, Loader2 } from 'lucide-react';
import { useBoardStore } from '../store/boardStore';
import { downloadPdfFromCloudIfAvailable } from '../storage/cloudSync';
import { storageRepo } from '../storage/indexedDbRepo';
import { createId } from '../utils/geometry';
import { SpreadsLogo } from './SpreadsLogo';

interface SharedDeskBannerProps {
  onExitShared: () => void;
}

export const SharedDeskBanner: React.FC<SharedDeskBannerProps> = ({
  onExitShared,
}) => {
  const title = useBoardStore((s) => s.title);
  const content = useBoardStore((s) => s.content);
  const camera = useBoardStore((s) => s.camera);
  const sharedOwnerId = useBoardStore((s) => s.sharedOwnerId);
  const openBoard = useBoardStore((s) => s.openBoard);
  const refreshBoardPreviews = useBoardStore((s) => s.refreshBoardPreviews);
  const pushToast = useBoardStore((s) => s.pushToast);

  const [copying, setCopying] = useState(false);

  const handleSaveCopy = async () => {
    setCopying(true);
    try {
      const newBoardId = createId();
      const pdfIdMap = new Map<string, string>();
      for (const pdf of content.pdfs) {
        pdfIdMap.set(pdf.id, createId());
      }

      // Download and copy referenced PDFs into viewer's own local IndexedDB
      for (const pdf of content.pdfs) {
        const buf = await downloadPdfFromCloudIfAvailable(
          pdf.id,
          newBoardId,
          sharedOwnerId
        );
        if (buf) {
          await storageRepo.savePdfBlob(
            pdfIdMap.get(pdf.id)!,
            newBoardId,
            pdf.fileName,
            buf
          );
        }
      }

      const now = Date.now();
      await storageRepo.upsertBoardDocument({
        id: newBoardId,
        title: `${title} (Copy)`,
        camera,
        createdAt: now,
        updatedAt: now,
        isPublic: false,
        shareToken: null,
        content: {
          ...content,
          chapters: content.chapters.map((c) => ({
            ...c,
            pdfId: c.pdfId ? pdfIdMap.get(c.pdfId) ?? c.pdfId : undefined,
          })),
          pages: content.pages.map((p) => ({
            ...p,
            pdfId: pdfIdMap.get(p.pdfId) ?? p.pdfId,
          })),
          pdfs: content.pdfs.map((p) => ({
            ...p,
            id: pdfIdMap.get(p.id) ?? p.id,
          })),
        },
      });

      await refreshBoardPreviews();
      window.history.replaceState({}, '', window.location.pathname);
      await openBoard(newBoardId);
      pushToast('Saved an editable copy to your desks', 'success');
    } catch (err) {
      console.error('Could not save copy of shared desk:', err);
      pushToast('Could not save a local copy.', 'error');
    } finally {
      setCopying(false);
    }
  };

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-30 max-w-[94vw]">
      <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-[10px] bg-white/95 backdrop-blur-md border border-[#d8e0da] shadow-[0_6px_20px_rgba(25,40,33,0.09)]">
        <SpreadsLogo size={20} showWordmark={false} />
        <div className="min-w-0 flex items-center gap-2">
          <span className="font-editorial text-[15px] font-medium text-[#192821] truncate max-w-[180px] sm:max-w-[260px]">
            {title}
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-[#ebf3ee] border border-[#c4dccd] text-[10.5px] font-semibold text-[#2f5040] shrink-0">
            <Eye className="w-3 h-3" />
            Read-only
          </span>
        </div>

        <div className="w-px h-5 bg-[#e7ece8]" />

        <button
          type="button"
          disabled={copying}
          onClick={() => void handleSaveCopy()}
          className="flex items-center gap-1.5 px-2.5 h-8 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shrink-0"
        >
          {copying ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <CopyPlus className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">Save a copy</span>
        </button>

        <button
          type="button"
          onClick={onExitShared}
          className="flex items-center gap-1 px-2.5 h-8 rounded-[6px] border border-[#d8e0da] bg-white hover:bg-[#f3f4f0] text-xs font-medium text-[#192821] cursor-pointer shrink-0"
        >
          <Home className="w-3.5 h-3.5 text-[#576a60]" />
          <span className="hidden md:inline">My desks</span>
        </button>
      </div>
    </div>
  );
};
