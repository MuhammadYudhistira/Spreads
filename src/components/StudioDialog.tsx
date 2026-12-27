import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface StudioDialogProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
}

export const StudioDialog: React.FC<StudioDialogProps> = ({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  maxWidthClass = 'max-w-[440px]',
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#192821]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidthClass} bg-white rounded-[10px] border border-[#d8e0da] shadow-[0_18px_48px_rgba(25,40,33,0.16)] overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4 border-b border-[#e7ece8]">
          <div>
            <h2 className="font-editorial text-[21px] font-medium text-[#192821] leading-snug">
              {title}
            </h2>
            {description && (
              <p className="text-[12.5px] text-[#576a60] mt-1 leading-relaxed">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="p-1.5 rounded-[5px] text-[#83948b] hover:text-[#192821] hover:bg-[#f3f4f0] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-5">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-[#e7ece8] bg-[#f9f8f4]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
