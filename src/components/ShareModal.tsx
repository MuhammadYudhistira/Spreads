import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Lock,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useBoardStore } from '../store/boardStore';
import { updateBoardShareSettings } from '../storage/cloudSync';
import { StudioDialog } from './StudioDialog';

interface ShareModalProps {
  open: boolean;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ open, onClose }) => {
  const user = useAuthStore((s) => s.user);
  const configured = useAuthStore((s) => s.configured);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);

  const activeBoardId = useBoardStore((s) => s.activeBoardId);
  const title = useBoardStore((s) => s.title);
  const camera = useBoardStore((s) => s.camera);
  const createdAt = useBoardStore((s) => s.createdAt);
  const updatedAt = useBoardStore((s) => s.updatedAt);
  const content = useBoardStore((s) => s.content);
  const isPublic = useBoardStore((s) => s.isPublic);
  const shareToken = useBoardStore((s) => s.shareToken);
  const setActiveBoardSharing = useBoardStore((s) => s.setActiveBoardSharing);
  const pushToast = useBoardStore((s) => s.pushToast);

  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shareUrl = shareToken
    ? `${window.location.origin}/?share=${shareToken}`
    : '';

  const handleToggleShare = async (nextPublic: boolean) => {
    if (!user || !activeBoardId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await updateBoardShareSettings(
        user.id,
        {
          id: activeBoardId,
          title,
          camera,
          createdAt,
          updatedAt,
          isPublic,
          shareToken,
          content,
        },
        nextPublic
      );
      setActiveBoardSharing(res.isPublic, res.shareToken);
      pushToast(
        res.isPublic ? 'Read-only share link is live' : 'Share link turned off',
        'success'
      );
    } catch (err) {
      console.error('Failed to update share settings:', err);
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Could not update share settings. Make sure you ran the latest supabase/schema.sql.';
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      pushToast('Share link copied to clipboard', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast('Could not copy automatically—select the URL to copy.', 'error');
    }
  };

  return (
    <StudioDialog
      open={open}
      title="Share study desk"
      description="Create a read-only link so friends can view your chapter spreads, highlights, and margin notes without signing in."
      onClose={onClose}
      footer={
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-[6px] bg-[#192821] hover:bg-[#2f5040] text-white text-xs font-semibold cursor-pointer"
        >
          Done
        </button>
      }
    >
      {!user ? (
        <div className="space-y-3.5 text-xs text-[#3f5248]">
          <div className="p-3.5 rounded-[8px] bg-[#f9f8f4] border border-[#e7ece8] leading-relaxed">
            Sign in with Google to publish a read-only share link via Supabase.
          </div>
          {configured && (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="w-full py-2.5 rounded-[7px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold cursor-pointer"
            >
              Sign in with Google
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {error && (
            <div className="p-3 rounded-[6px] bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {error}
            </div>
          )}

          {/* Toggle Row */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-[8px] bg-[#f9f8f4] border border-[#e7ece8]">
            <div className="flex items-start gap-2.5">
              {isPublic ? (
                <Globe className="w-4 h-4 text-[#3b624f] mt-0.5 shrink-0" />
              ) : (
                <Lock className="w-4 h-4 text-[#83948b] mt-0.5 shrink-0" />
              )}
              <div>
                <div className="text-xs font-semibold text-[#192821]">
                  {isPublic ? 'Public read-only link' : 'Private desk'}
                </div>
                <div className="text-[11.5px] text-[#576a60] mt-0.5">
                  {isPublic
                    ? 'Anyone with this link can view chapters and save their own copy.'
                    : 'Only visible to your signed-in account.'}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleToggleShare(!isPublic)}
              className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 disabled:opacity-50 ${
                isPublic ? 'bg-[#3b624f]' : 'bg-[#c8d4cc]'
              }`}
            >
              <span
                className={`block w-4.5 h-4.5 rounded-full bg-white shadow-xs transition-transform ${
                  isPublic ? 'translate-x-[22px]' : 'translate-x-[3px]'
                }`}
              />
            </button>
          </div>

          {saving && (
            <div className="flex items-center gap-2 text-xs text-[#576a60]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3b624f]" />
              Syncing latest notes &amp; PDFs for sharing...
            </div>
          )}

          {/* Copy Link Box */}
          {isPublic && shareUrl && (
            <div className="space-y-2">
              <label className="block text-[11.5px] font-medium text-[#576a60]">
                Share link
              </label>
              <div className="flex items-center gap-1.5">
                <div className="flex-1 flex items-center gap-2 px-2.5 h-9 rounded-[6px] bg-white border border-[#d8e0da] text-xs text-[#192821] overflow-hidden">
                  <Link2 className="w-3.5 h-3.5 text-[#83948b] shrink-0" />
                  <input
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 bg-transparent focus:outline-none truncate text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="flex items-center gap-1.5 px-3 h-9 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <a
                href={shareUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#3b624f] hover:underline"
              >
                Open read-only view in new tab
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      )}
    </StudioDialog>
  );
};
