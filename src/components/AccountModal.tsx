import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Loader2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { googleClientId, isGoogleGsiConfigured } from '../lib/supabase';
import { useAuthStore } from '../store/authStore';
import { useBoardStore } from '../store/boardStore';
import { StudioDialog } from './StudioDialog';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            nonce?: string;
            callback: (response: { credential?: string }) => void;
            use_fedcm_for_prompt?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              type?: 'standard' | 'icon';
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              width?: number;
            }
          ) => void;
        };
      };
    };
  }
}

let gsiLoadPromise: Promise<void> | null = null;

function loadGoogleGsiScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gsiLoadPromise) return gsiLoadPromise;

  gsiLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gsiLoadPromise = null;
      reject(new Error('Failed to load Google Sign-In script'));
    };
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

async function createNoncePair(): Promise<{ rawNonce: string; hashedNonce: string }> {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const rawNonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const encoded = new TextEncoder().encode(rawNonce);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const hashedNonce = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  return { rawNonce, hashedNonce };
}

const GoogleMark: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.29V6.61H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76Z"
    />
  </svg>
);

export const AccountModal: React.FC<AccountModalProps> = ({ open, onClose }) => {
  const configured = useAuthStore((s) => s.configured);
  const user = useAuthStore((s) => s.user);
  const signingIn = useAuthStore((s) => s.signingIn);
  const syncState = useAuthStore((s) => s.syncState);
  const realtimeConnected = useAuthStore((s) => s.realtimeConnected);
  const lastSyncedAt = useAuthStore((s) => s.lastSyncedAt);
  const syncError = useAuthStore((s) => s.syncError);

  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const signInWithGoogleIdToken = useAuthStore((s) => s.signInWithGoogleIdToken);
  const signOut = useAuthStore((s) => s.signOut);
  const syncNow = useAuthStore((s) => s.syncNow);
  const pushToast = useBoardStore((s) => s.pushToast);

  const gsiContainerRef = useRef<HTMLDivElement | null>(null);
  const [gsiReady, setGsiReady] = useState(false);
  const [gsiFailed, setGsiFailed] = useState(false);

  // Mount direct Google Identity Services button (shows spreads.nuvrastudio.space instead of *.supabase.co!)
  useEffect(() => {
    if (!open || user || !configured || !isGoogleGsiConfigured || !googleClientId) {
      setGsiReady(false);
      return;
    }

    let cancelled = false;
    setGsiFailed(false);

    void (async () => {
      try {
        const [{ rawNonce, hashedNonce }] = await Promise.all([
          createNoncePair(),
          loadGoogleGsiScript(),
        ]);
        if (cancelled) return;

        const gsi = window.google?.accounts?.id;
        const container = gsiContainerRef.current;
        if (!gsi || !container) return;

        container.innerHTML = '';
        gsi.initialize({
          client_id: googleClientId,
          nonce: hashedNonce,
          use_fedcm_for_prompt: true,
          callback: async (response) => {
            if (!response.credential) return;
            const ok = await signInWithGoogleIdToken(response.credential, rawNonce);
            if (ok) {
              pushToast('Signed in with Google', 'success');
              onClose();
            }
          },
        });

        gsi.renderButton(container, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          width: Math.min(388, container.clientWidth || 360),
        });
        setGsiReady(true);
      } catch (err) {
        console.warn('Google GSI button failed to load, falling back to redirect OAuth:', err);
        if (!cancelled) setGsiFailed(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [configured, onClose, open, pushToast, signInWithGoogleIdToken, user]);

  const handleManualSync = async () => {
    const res = await syncNow();
    if (res) {
      pushToast('Desks synced with cloud', 'success');
    } else if (useAuthStore.getState().syncError) {
      pushToast('Cloud sync failed. Check your connection.', 'error');
    }
  };

  const handleSignOut = async () => {
    await signOut();
    pushToast('Signed out. Your synced desks remain safely in your cloud account.', 'info');
    onClose();
  };

  const avatarUrl =
    (user?.user_metadata?.avatar_url as string | undefined) ||
    (user?.user_metadata?.picture as string | undefined);
  const displayName =
    (user?.user_metadata?.full_name as string | undefined) ||
    (user?.user_metadata?.name as string | undefined) ||
    user?.email ||
    'Account';
  const initial = displayName.charAt(0).toUpperCase();

  const useDirectGsi = isGoogleGsiConfigured && !gsiFailed;

  return (
    <StudioDialog
      open={open}
      title={user ? 'Cloud sync & account' : 'Sync across your devices'}
      description={
        user
          ? 'Your desks and PDFs stay cached locally and sync automatically via Supabase.'
          : 'Sign in with Google to keep your study desks and textbook PDFs synced between laptop and phone.'
      }
      onClose={onClose}
      footer={
        user ? (
          <>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] text-xs font-medium text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
            <button
              type="button"
              disabled={syncState === 'syncing'}
              onClick={handleManualSync}
              className="flex items-center gap-1.5 px-4 py-2 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`}
              />
              {syncState === 'syncing' ? 'Syncing...' : 'Sync now'}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-[6px] text-xs font-medium text-[#3f5248] hover:bg-[#e7ece8] cursor-pointer"
          >
            Continue locally
          </button>
        )
      }
    >
      {user ? (
        <div className="space-y-4">
          {/* User Profile Card */}
          <div className="flex items-center gap-3 p-3.5 rounded-[8px] bg-[#f9f8f4] border border-[#e7ece8]">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full border border-[#d8e0da] object-cover shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-[#3b624f] text-white font-semibold text-sm flex items-center justify-center shrink-0">
                {initial}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#192821] truncate">
                {displayName}
              </div>
              <div className="text-xs text-[#576a60] truncate">{user.email}</div>
            </div>
          </div>

          {/* Sync Status Row */}
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-[8px] bg-white border border-[#d8e0da] text-xs">
            <span className="flex items-center gap-2 font-medium text-[#192821]">
              {syncState === 'syncing' ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#3b624f]" />
              ) : syncState === 'offline' ? (
                <CloudOff className="w-4 h-4 text-amber-600" />
              ) : syncState === 'error' ? (
                <CloudOff className="w-4 h-4 text-rose-600" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#3b624f]" />
              )}
              {syncState === 'syncing'
                ? 'Syncing desks and PDFs...'
                : syncState === 'offline'
                  ? 'Offline — changes queued locally'
                  : syncState === 'error'
                    ? 'Sync error'
                    : realtimeConnected
                      ? 'Live realtime sync active'
                      : 'All desks synced'}
            </span>
            {lastSyncedAt && (
              <span className="text-[11px] text-[#83948b] tabular-nums">
                {new Date(lastSyncedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>

          {syncError && (
            <div className="p-3 rounded-[6px] bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {syncError}
            </div>
          )}
        </div>
      ) : configured ? (
        <div className="space-y-4">
          {syncError && (
            <div className="p-3 rounded-[6px] bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {syncError}
            </div>
          )}

          {useDirectGsi ? (
            <div className="space-y-2.5">
              <div className="relative min-h-[44px] flex items-center justify-center">
                <div
                  ref={gsiContainerRef}
                  className="w-full flex justify-center"
                />
                {(!gsiReady || signingIn) && (
                  <div className="absolute inset-0 flex items-center justify-center gap-2 rounded-[6px] bg-[#f9f8f4] border border-[#d8e0da] text-xs font-medium text-[#576a60]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#3b624f]" />
                    {signingIn ? 'Signing in...' : 'Loading Google Sign-In...'}
                  </div>
                )}
              </div>

              <div className="text-center">
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void signInWithGoogle()}
                  className="text-[11.5px] text-[#576a60] hover:text-[#192821] hover:underline cursor-pointer"
                >
                  Trouble with popup? Use redirect sign-in
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void signInWithGoogle()}
              className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-[8px] bg-white hover:bg-[#f3f4f0] border border-[#d8e0da] shadow-[0_1px_2px_rgba(25,40,33,0.06)] text-[13.5px] font-semibold text-[#192821] transition-colors disabled:opacity-50 cursor-pointer"
            >
              {signingIn ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#3b624f]" />
              ) : (
                <GoogleMark />
              )}
              {signingIn ? 'Redirecting to Google...' : 'Continue with Google'}
            </button>
          )}

          <p className="text-[12px] text-[#576a60] leading-relaxed">
            Spreads stays local-first: handwriting saves instantly to this device even
            without Wi-Fi, and syncs in the background when you’re online.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5 text-xs text-[#3f5248] leading-relaxed">
          <div className="flex items-start gap-2.5 p-3 rounded-[8px] bg-[#ebf3ee] border border-[#c4dccd] text-[#2f5040]">
            <Cloud className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Supabase isn’t connected yet. Spreads works 100% locally until you add
              your project credentials.
            </span>
          </div>

          <ol className="list-decimal pl-5 space-y-1.5">
            <li>
              Create a free project at <strong>supabase.com</strong> and run{' '}
              <code className="px-1.5 py-0.5 rounded bg-[#f3f4f0] border border-[#d8e0da] text-[#192821]">
                supabase/schema.sql
              </code>{' '}
              in the SQL Editor.
            </li>
            <li>
              Enable <strong>Google</strong> in <em>Authentication → Providers</em>{' '}
              and add your domain to Redirect URLs.
            </li>
            <li>
              Copy{' '}
              <code className="px-1 py-0.5 rounded bg-[#f3f4f0]">.env.example</code>{' '}
              to <code className="px-1 py-0.5 rounded bg-[#f3f4f0]">.env</code> with
              your Supabase URL, publishable key, and optional Google Client ID.
            </li>
          </ol>
        </div>
      )}
    </StudioDialog>
  );
};
