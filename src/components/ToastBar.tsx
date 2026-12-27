import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useBoardStore } from '../store/boardStore';

export const ToastBar: React.FC = () => {
  const toasts = useBoardStore((s) => s.toasts);
  const dismissToast = useBoardStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] flex flex-col items-center gap-2 pointer-events-none max-w-[92vw]">
      {toasts.map((toast) => {
        const Icon =
          toast.tone === 'success'
            ? CheckCircle2
            : toast.tone === 'error'
              ? AlertCircle
              : Info;
        const iconColor =
          toast.tone === 'success'
            ? 'text-[#3b624f]'
            : toast.tone === 'error'
              ? 'text-rose-600'
              : 'text-[#3b624f]';

        return (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-center gap-2.5 pl-3.5 pr-2.5 py-2.5 rounded-[8px] bg-white border border-[#d8e0da] shadow-[0_8px_24px_rgba(25,40,33,0.12)] text-[12.5px] font-medium text-[#192821]"
          >
            <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="p-0.5 rounded text-[#83948b] hover:text-[#192821] cursor-pointer ml-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
