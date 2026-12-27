import React, { useState } from 'react';
import { FileImage, FileText, Layers, Loader2 } from 'lucide-react';
import { useBoardStore } from '../store/boardStore';
import {
  exportAnnotatedPdf,
  exportAsPng,
  exportSpreadSheetsPdf,
} from '../export/exportService';
import { StudioDialog } from './StudioDialog';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
}

type ExportFormat = 'annotated-pdf' | 'spread-pdf' | 'png';

export const ExportModal: React.FC<ExportModalProps> = ({ open, onClose }) => {
  const title = useBoardStore((s) => s.title);
  const content = useBoardStore((s) => s.content);
  const pushToast = useBoardStore((s) => s.pushToast);

  const [format, setFormat] = useState<ExportFormat>(
    content.pages.length > 0 ? 'annotated-pdf' : 'png'
  );
  const [scope, setScope] = useState<string>('all');
  const [exporting, setExporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const handleExport = async () => {
    setExporting(true);
    setStatusMsg('Preparing export...');
    try {
      if (format === 'png') {
        await exportAsPng(title, content, scope);
      } else if (format === 'annotated-pdf') {
        await exportAnnotatedPdf(title, content, scope, setStatusMsg);
      } else {
        await exportSpreadSheetsPdf(title, content, scope, setStatusMsg);
      }
      pushToast('Export downloaded', 'success');
      onClose();
    } catch (err) {
      console.error('Export failed:', err);
      pushToast('Could not export this desk. Try exporting a single chapter.', 'error');
    } finally {
      setExporting(false);
      setStatusMsg('');
    }
  };

  return (
    <StudioDialog
      open={open}
      title="Export notes & PDF"
      description="Download a chapter or your entire desk as a printable PDF or high-resolution image."
      onClose={() => {
        if (!exporting) onClose();
      }}
      maxWidthClass="max-w-[480px]"
      footer={
        <>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="px-3.5 py-2 rounded-[6px] text-xs font-medium text-[#3f5248] hover:bg-[#e7ece8] cursor-pointer disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="flex items-center gap-2 px-4 py-2 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
          >
            {exporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {exporting ? statusMsg || 'Exporting...' : 'Download'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Format Cards */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-[#192821]">
            Format
          </label>
          <div className="space-y-2">
            <button
              type="button"
              disabled={content.pages.length === 0}
              onClick={() => setFormat('annotated-pdf')}
              className={`w-full flex items-start gap-3 p-3 rounded-[8px] border text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                format === 'annotated-pdf'
                  ? 'border-[#3b624f] bg-[#ebf3ee]/60'
                  : 'border-[#d8e0da] hover:border-[#83948b]'
              }`}
            >
              <FileText className="w-4 h-4 text-[#3b624f] mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-[#192821]">
                  Annotated PDF (.pdf)
                </div>
                <div className="text-[11.5px] text-[#576a60] mt-0.5">
                  Original textbook pages with your handwriting &amp; highlights layered on top. Keeps original PDF text crisp.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFormat('spread-pdf')}
              className={`w-full flex items-start gap-3 p-3 rounded-[8px] border text-left transition-colors cursor-pointer ${
                format === 'spread-pdf'
                  ? 'border-[#3b624f] bg-[#ebf3ee]/60'
                  : 'border-[#d8e0da] hover:border-[#83948b]'
              }`}
            >
              <Layers className="w-4 h-4 text-[#3b624f] mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-[#192821]">
                  Chapter Study Sheets (.pdf)
                </div>
                <div className="text-[11.5px] text-[#576a60] mt-0.5">
                  Exports full chapter sheets including all side-margin handwriting, sticky notes, and diagrams.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFormat('png')}
              className={`w-full flex items-start gap-3 p-3 rounded-[8px] border text-left transition-colors cursor-pointer ${
                format === 'png'
                  ? 'border-[#3b624f] bg-[#ebf3ee]/60'
                  : 'border-[#d8e0da] hover:border-[#83948b]'
              }`}
            >
              <FileImage className="w-4 h-4 text-[#3b624f] mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-[#192821]">
                  High-Resolution Image (.png)
                </div>
                <div className="text-[11.5px] text-[#576a60] mt-0.5">
                  Single crisp image of a chapter or the whole desk—easy to drop into Notion, Anki, or chat.
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Scope Selector */}
        {content.chapters.length > 0 && (
          <div>
            <label
              htmlFor="export-scope"
              className="block text-xs font-semibold text-[#192821] mb-1.5"
            >
              Scope
            </label>
            <select
              id="export-scope"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              className="w-full px-3 py-2 rounded-[6px] bg-white border border-[#d8e0da] text-xs font-medium text-[#192821] focus:outline-none focus:border-[#3b624f] cursor-pointer"
            >
              <option value="all">Entire desk ({content.chapters.length} chapters)</option>
              {content.chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                  {ch.pageStart && ch.pageEnd ? ` (p. ${ch.pageStart}–${ch.pageEnd})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </StudioDialog>
  );
};
