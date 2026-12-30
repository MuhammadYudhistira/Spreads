import { create } from 'zustand';
import type { RealtimeChannel, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  applyRealtimeBoardEvent,
  clearCloudSyncMemoryCache,
  deleteBoardFromCloud,
  pushBoardToCloud,
  syncAllBoardsWithCloud,
  type RemoteBoardRow,
} from '../storage/cloudSync';
import { storageRepo } from '../storage/indexedDbRepo';
import { clearAllPdfCaches, resetFailedPdfLoads } from '../pdf/pdfService';
import type { BoardDocument } from '../types/board';

export type SyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

const LAST_SYNCED_USER_KEY = 'spreads_last_auth_user_id';

let authSubscribed = false;
let cloudPushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPushDoc: BoardDocument | null = null;
const inFlightPushPromises = new Set<Promise<void>>();
let onSyncedCallback: (() => Promise<void> | void) | null = null;
let onResetLocalCallback: (() => Promise<void> | void) | null = null;
let realtimeChannel: RealtimeChannel | null = null;
let realtimeUserId: string | null = null;

function readLastSyncedUserId(): string | null {
  try {
    return typeof localStorage !== 'undefined'
      ? localStorage.getItem(LAST_SYNCED_USER_KEY)
      : null;
  } catch {
    return null;
  }
}

function writeLastSyncedUserId(userId: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (userId) localStorage.setItem(LAST_SYNCED_USER_KEY, userId);
    else localStorage.removeItem(LAST_SYNCED_USER_KEY);
  } catch {
    // Ignore storage quota / private mode issues
  }
}

function formatSyncError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object') {
    const e = err as {
      message?: string;
      details?: string;
      hint?: string;
      code?: string;
    };
    const parts = [e.message, e.details, e.hint].filter(Boolean);
    if (parts.length > 0) {
      return e.code ? `[${e.code}] ${parts.join(' — ')}` : parts.join(' — ');
    }
  }
  return 'Cloud sync failed';
}

interface AuthState {
  initialized: boolean;
  configured: boolean;
  user: User | null;
  signingIn: boolean;
  syncState: SyncState;
  realtimeConnected: boolean;
  lastSyncedAt: number | null;
  syncError: string | null;

  initAuth: (
    onSynced?: () => Promise<void> | void,
    onResetLocal?: () => Promise<void> | void
  ) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleIdToken: (idToken: string, rawNonce: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  syncNow: (silent?: boolean) => Promise<{ pulled: number; pushed: number } | null>;
  scheduleCloudPush: (doc: BoardDocument) => void;
  flushCloudPush: (doc: BoardDocument) => Promise<void>;
  cloudDeleteBoard: (boardId: string, pdfIds: string[]) => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => {
  const stopRealtime = () => {
    if (supabase && realtimeChannel) {
      void supabase.removeChannel(realtimeChannel);
    }
    realtimeChannel = null;
    realtimeUserId = null;
    set({ realtimeConnected: false });
  };

  const startRealtimeForUser = (userId: string) => {
    if (!supabase) return;
    if (realtimeChannel && realtimeUserId === userId) return;

    stopRealtime();
    realtimeUserId = userId;

    realtimeChannel = supabase
      .channel(`spreads-boards-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'boards',
          filter: `user_id=eq.${userId}`,
        },
        async (payload) => {
          try {
            const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
            const changed = await applyRealtimeBoardEvent(
              eventType,
              (payload.new as Partial<RemoteBoardRow>) || null,
              (payload.old as Partial<RemoteBoardRow>) || null
            );
            if (changed && onSyncedCallback) {
              await onSyncedCallback();
              set({ lastSyncedAt: Date.now(), syncState: 'synced' });
            }
          } catch (err) {
            console.warn('Realtime update apply failed:', err);
          }
        }
      )
      .subscribe((status) => {
        set({ realtimeConnected: status === 'SUBSCRIBED' });
      });
  };

  return {
    initialized: false,
    configured: isSupabaseConfigured,
    user: null,
    signingIn: false,
    syncState: 'idle',
    realtimeConnected: false,
    lastSyncedAt: null,
    syncError: null,

    initAuth: async (onSynced, onResetLocal) => {
      if (onSynced) {
        onSyncedCallback = onSynced;
      }
      if (onResetLocal) {
        onResetLocalCallback = onResetLocal;
      }

      if (!supabase) {
        set({
          initialized: true,
          configured: false,
          user: null,
          syncState: 'idle',
          realtimeConnected: false,
        });
        return;
      }

      const { data } = await supabase.auth.getSession();
      const initialUser = data.session?.user ?? null;
      set({
        initialized: true,
        configured: true,
        user: initialUser,
        syncState:
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle',
      });

      if (initialUser) {
        resetFailedPdfLoads();
        startRealtimeForUser(initialUser.id);
        void get().syncNow(true);
      }

      if (!authSubscribed) {
        authSubscribed = true;

        supabase.auth.onAuthStateChange((event, session) => {
          const nextUser = session?.user ?? null;
          set({
            user: nextUser,
            signingIn: false,
            syncError: null,
            ...(nextUser ? {} : { syncState: 'idle', lastSyncedAt: null }),
          });
          if (nextUser) {
            resetFailedPdfLoads();
            startRealtimeForUser(nextUser.id);
            if (
              event === 'SIGNED_IN' ||
              event === 'TOKEN_REFRESHED' ||
              event === 'INITIAL_SESSION'
            ) {
              void get().syncNow(true);
            }
          } else {
            stopRealtime();
          }
        });

        if (typeof window !== 'undefined') {
          window.addEventListener('online', () => {
            resetFailedPdfLoads();
            const u = get().user;
            if (u) {
              startRealtimeForUser(u.id);
              void get().syncNow(true);
            }
          });
          window.addEventListener('offline', () => {
            if (get().user) {
              set({ syncState: 'offline', realtimeConnected: false });
            }
          });
          // Safety net: mobile browsers pause WebSockets in background, so sync on tab return
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              const state = get();
              const staleMs = state.lastSyncedAt
                ? Date.now() - state.lastSyncedAt
                : Infinity;
              if (state.user && staleMs > 6000) {
                void state.syncNow(true);
              }
            }
          });
        }
      }
    },

    signInWithGoogle: async () => {
      if (!supabase) return;
      set({ signingIn: true, syncError: null });
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) {
        set({ signingIn: false, syncError: error.message });
      }
    },

    signInWithGoogleIdToken: async (idToken: string, rawNonce: string) => {
      if (!supabase) return false;
      set({ signingIn: true, syncError: null });
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: idToken,
        nonce: rawNonce,
      });
      if (error) {
        set({ signingIn: false, syncError: formatSyncError(error) });
        return false;
      }
      set({ signingIn: false, syncError: null });
      return true;
    },

    signOut: async () => {
      if (!supabase) return;
      const currentUser = get().user;
      if (cloudPushTimer) {
        clearTimeout(cloudPushTimer);
        cloudPushTimer = null;
      }
      // Wait for any already-running cloud push AND flush any pending debounced edit
      // before signing out & clearing local storage so recent imports/cheat sheets are never lost.
      if (inFlightPushPromises.size > 0) {
        await Promise.allSettled(Array.from(inFlightPushPromises));
      }
      if (
        currentUser &&
        pendingPushDoc &&
        (typeof navigator === 'undefined' || navigator.onLine)
      ) {
        const docToFlush = pendingPushDoc;
        pendingPushDoc = null;
        try {
          await pushBoardToCloud(currentUser.id, docToFlush);
        } catch (err) {
          console.warn('Could not flush final edit before sign out:', err);
        }
      } else {
        pendingPushDoc = null;
      }

      stopRealtime();
      await supabase.auth.signOut();
      writeLastSyncedUserId(null);

      // Clear local IndexedDB & PDF caches so the next account starts completely isolated
      if (onResetLocalCallback) {
        await onResetLocalCallback();
      } else {
        clearAllPdfCaches();
        clearCloudSyncMemoryCache();
        await storageRepo.clearAllData();
      }

      set({
        user: null,
        syncState: 'idle',
        realtimeConnected: false,
        lastSyncedAt: null,
        syncError: null,
      });
    },

    syncNow: async () => {
      const user = get().user;
      if (!supabase || !user) return null;

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        set({ syncState: 'offline' });
        return null;
      }

      set({ syncState: 'syncing', syncError: null });
      try {
        // Safety net: if a different Google account signed in without a clean sign-out,
        // wipe the previous account's local desks & PDFs before syncing so nothing leaks across accounts.
        const prevUserId = readLastSyncedUserId();
        if (prevUserId && prevUserId !== user.id) {
          clearAllPdfCaches();
          clearCloudSyncMemoryCache();
          await storageRepo.clearAllData();
        }
        writeLastSyncedUserId(user.id);

        const result = await syncAllBoardsWithCloud(user.id);
        if (onSyncedCallback) {
          await onSyncedCallback();
        }
        set({
          syncState: 'synced',
          lastSyncedAt: Date.now(),
          syncError: null,
        });
        return result;
      } catch (err) {
        const msg = formatSyncError(err);
        console.error('Cloud sync failed:', err);
        set({ syncState: 'error', syncError: msg });
        return null;
      }
    },

    scheduleCloudPush: (doc) => {
      const user = get().user;
      if (!supabase || !user) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        set({ syncState: 'offline' });
        return;
      }

      pendingPushDoc = doc;
      set({ syncState: 'syncing' });
      if (cloudPushTimer) clearTimeout(cloudPushTimer);
      cloudPushTimer = setTimeout(() => {
        cloudPushTimer = null;
        pendingPushDoc = null;
        const currentUser = get().user;
        if (!currentUser) return;
        const job = pushBoardToCloud(currentUser.id, doc)
          .then(() => {
            set({
              syncState: 'synced',
              lastSyncedAt: Date.now(),
              syncError: null,
            });
          })
          .catch((err) => {
            const msg = formatSyncError(err);
            console.error('Background board push failed:', err);
            set({ syncState: 'error', syncError: msg });
          })
          .finally(() => {
            inFlightPushPromises.delete(job);
          });
        inFlightPushPromises.add(job);
      }, 900);
    },

    flushCloudPush: async (doc) => {
      const user = get().user;
      if (!supabase || !user) return;
      if (cloudPushTimer) {
        clearTimeout(cloudPushTimer);
        cloudPushTimer = null;
      }
      pendingPushDoc = null;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        set({ syncState: 'offline' });
        return;
      }
      set({ syncState: 'syncing' });
      const job = pushBoardToCloud(user.id, doc)
        .then(() => {
          set({ syncState: 'synced', lastSyncedAt: Date.now(), syncError: null });
        })
        .catch((err) => {
          const msg = formatSyncError(err);
          console.error('Flush cloud push failed:', err);
          set({ syncState: 'error', syncError: msg });
        })
        .finally(() => {
          inFlightPushPromises.delete(job);
        });
      inFlightPushPromises.add(job);
      await job;
    },

    cloudDeleteBoard: async (boardId, pdfIds) => {
      const user = get().user;
      if (!supabase || !user) return;
      try {
        await deleteBoardFromCloud(user.id, boardId, pdfIds);
        set({ syncState: 'synced', lastSyncedAt: Date.now(), syncError: null });
      } catch (err) {
        console.error('Cloud board delete failed:', err);
      }
    },
  };
});
