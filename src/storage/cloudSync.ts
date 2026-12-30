import { supabase } from '../lib/supabase';
import {
  EMPTY_BOARD_CONTENT,
  type BoardContent,
  type BoardDocument,
  type Camera,
} from '../types/board';
import { storageRepo } from './indexedDbRepo';

export interface RemoteBoardRow {
  id: string;
  user_id: string;
  title: string;
  camera: Camera;
  content: BoardContent;
  is_public?: boolean;
  share_token?: string | null;
  created_at: number;
  updated_at: number;
}

const PDF_BUCKET = 'pdfs';
const MAX_CLOUD_PDF_BYTES = 50 * 1024 * 1024; // Supabase free-tier default object limit
const uploadedPdfKeys = new Set<string>();
const warnedPdfUploads = new Set<string>();

export type CloudPdfFailureReason =
  | 'unconfigured'
  | 'offline'
  | 'unauthenticated'
  | 'not_found'
  | 'error';

export interface CloudPdfDownloadResult {
  buffer: ArrayBuffer | null;
  reason?: CloudPdfFailureReason;
  errorMessage?: string;
}

const inFlightPdfDownloads = new Map<string, Promise<CloudPdfDownloadResult>>();
let cloudWarningHandler: ((message: string) => void) | null = null;

export function setCloudSyncWarningHandler(
  handler: ((message: string) => void) | null
): void {
  cloudWarningHandler = handler;
}

export function clearCloudSyncMemoryCache(): void {
  uploadedPdfKeys.clear();
  warnedPdfUploads.clear();
  inFlightPdfDownloads.clear();
}

function isBoardContentEmpty(content: BoardContent): boolean {
  return (
    content.chapters.length === 0 &&
    content.pages.length === 0 &&
    content.strokes.length === 0 &&
    content.notes.length === 0 &&
    content.arrows.length === 0 &&
    (content.shapes?.length ?? 0) === 0
  );
}

function isBoardEmptyStarter(doc: BoardDocument): boolean {
  return (
    isBoardContentEmpty(doc.content) &&
    (doc.title === 'My First Desk' || doc.title === 'My First Spread')
  );
}

export function remoteRowToBoardDoc(row: RemoteBoardRow): BoardDocument {
  return {
    id: row.id,
    title: row.title || 'Untitled desk',
    camera: row.camera ?? { x: 120, y: 120, zoom: 0.85 },
    createdAt: Number(row.created_at) || Date.now(),
    updatedAt: Number(row.updated_at) || Date.now(),
    isPublic: Boolean(row.is_public),
    shareToken: row.share_token ?? null,
    content: {
      ...structuredClone(EMPTY_BOARD_CONTENT),
      ...(row.content ?? {}),
      shapes: row.content?.shapes ?? [],
    },
  };
}

/**
 * Applies a single incoming Supabase Realtime INSERT/UPDATE/DELETE event
 * into local IndexedDB. Ignores echoes of our own writes.
 * Returns true if local state changed and UI should refresh.
 */
export async function applyRealtimeBoardEvent(
  eventType: 'INSERT' | 'UPDATE' | 'DELETE',
  newRow: Partial<RemoteBoardRow> | null,
  oldRow: Partial<RemoteBoardRow> | null
): Promise<boolean> {
  if (eventType === 'DELETE') {
    const deletedId = oldRow?.id;
    if (!deletedId) return false;
    const existing = await storageRepo.loadBoard(deletedId);
    if (!existing) return false;
    await storageRepo.deleteBoard(deletedId);
    return true;
  }

  if (!newRow || !newRow.id) return false;
  const remoteDoc = remoteRowToBoardDoc(newRow as RemoteBoardRow);
  const localDoc = await storageRepo.loadBoard(remoteDoc.id);

  // Skip echo of our own write (or older out-of-order event)
  if (localDoc && remoteDoc.updatedAt <= localDoc.updatedAt + 500) {
    return false;
  }

  await storageRepo.upsertBoardDocument(remoteDoc);
  return true;
}

export async function uploadPdfBlobToCloud(
  userId: string,
  pdfId: string,
  fileNameHint?: string
): Promise<void> {
  if (!supabase) return;
  const storagePath = `${userId}/${pdfId}.pdf`;
  if (uploadedPdfKeys.has(storagePath)) return;

  const buffer = await storageRepo.getPdfBlob(pdfId);
  if (!buffer) return;

  if (buffer.byteLength > MAX_CLOUD_PDF_BYTES) {
    if (!warnedPdfUploads.has(pdfId)) {
      warnedPdfUploads.add(pdfId);
      const mb = Math.round(buffer.byteLength / (1024 * 1024));
      cloudWarningHandler?.(
        `"${fileNameHint || 'PDF'}" is ${mb} MB (over Supabase's 50 MB cloud limit). Chapters & notes still sync; relink the PDF on other devices.`
      );
    }
    return;
  }

  const { error } = await supabase.storage
    .from(PDF_BUCKET)
    .upload(storagePath, buffer, {
      contentType: 'application/pdf',
      upsert: false,
    });

  if (error) {
    // 409 / Already exists means this PDF is already safely stored in the cloud
    const msg = error.message?.toLowerCase() ?? '';
    if (!msg.includes('already exists') && !msg.includes('duplicate')) {
      if (
        (msg.includes('maximum allowed size') ||
          msg.includes('payload too large') ||
          msg.includes('413')) &&
        !warnedPdfUploads.has(pdfId)
      ) {
        warnedPdfUploads.add(pdfId);
        cloudWarningHandler?.(
          `"${fileNameHint || 'PDF'}" exceeded cloud upload size limit. Chapters & notes still sync; relink the PDF on other devices.`
        );
      }
      throw error;
    }
  }

  uploadedPdfKeys.add(storagePath);
}

export async function pushBoardToCloud(
  userId: string,
  doc: BoardDocument
): Promise<void> {
  if (!supabase) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  // 1. Always persist board JSON (chapters, cheat sheets, notes, strokes, PDF refs) FIRST
  // so study work is saved to Postgres within milliseconds even if a large PDF takes longer to upload.
  const { error } = await supabase.from('boards').upsert(
    {
      id: doc.id,
      user_id: userId,
      title: doc.title,
      camera: doc.camera,
      content: doc.content,
      is_public: Boolean(doc.isPublic),
      share_token: doc.shareToken ?? null,
      created_at: doc.createdAt,
      updated_at: doc.updatedAt,
    },
    { onConflict: 'id' }
  );

  if (error) {
    throw error;
  }

  // 2. Upload any newly added PDFs once (skipped if already uploaded or >50MB)
  for (const pdf of doc.content.pdfs) {
    try {
      await uploadPdfBlobToCloud(userId, pdf.id, pdf.fileName);
    } catch (err) {
      console.warn(`PDF upload deferred for ${pdf.fileName}:`, err);
    }
  }
}

export async function updateBoardShareSettings(
  userId: string,
  doc: BoardDocument,
  enablePublic: boolean
): Promise<{ isPublic: boolean; shareToken: string | null }> {
  if (!supabase) throw new Error('Supabase is not configured');

  const token =
    doc.shareToken ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

  const updatedDoc: BoardDocument = {
    ...doc,
    isPublic: enablePublic,
    shareToken: token,
    updatedAt: Date.now(),
  };

  await pushBoardToCloud(userId, updatedDoc);
  return { isPublic: enablePublic, shareToken: token };
}

export async function fetchSharedBoardByToken(
  shareToken: string
): Promise<{ doc: BoardDocument; ownerId: string } | null> {
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('boards')
    .select('*')
    .eq('share_token', shareToken)
    .eq('is_public', true)
    .maybeSingle();

  if (error) {
    throw error;
  }
  if (!data) return null;

  const row = data as RemoteBoardRow;
  return {
    doc: remoteRowToBoardDoc(row),
    ownerId: row.user_id,
  };
}

export async function deleteBoardFromCloud(
  userId: string,
  boardId: string,
  pdfIds: string[]
): Promise<void> {
  if (!supabase) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const { error } = await supabase
    .from('boards')
    .delete()
    .eq('id', boardId)
    .eq('user_id', userId);

  if (error) {
    throw error;
  }

  if (pdfIds.length > 0) {
    const paths = pdfIds.map((id) => `${userId}/${id}.pdf`);
    await supabase.storage.from(PDF_BUCKET).remove(paths);
    for (const p of paths) uploadedPdfKeys.delete(p);
  }
}

/**
 * Detailed cloud PDF download that distinguishes missing auth, offline state,
 * missing cloud object (e.g. >50MB file never uploaded), and network errors.
 */
export async function downloadPdfFromCloudDetailed(
  pdfId: string,
  boardIdHint = 'synced',
  ownerUserIdOverride?: string | null
): Promise<CloudPdfDownloadResult> {
  if (!supabase) return { buffer: null, reason: 'unconfigured' };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { buffer: null, reason: 'offline' };
  }

  const cacheKey = `${ownerUserIdOverride ?? 'self'}:${pdfId}`;
  const existingJob = inFlightPdfDownloads.get(cacheKey);
  if (existingJob) return existingJob;

  const job = (async (): Promise<CloudPdfDownloadResult> => {
    let userId = ownerUserIdOverride ?? null;
    if (!userId) {
      const { data: sessionData } = await supabase.auth.getSession();
      userId = sessionData.session?.user?.id ?? null;
    }
    if (!userId) {
      return { buffer: null, reason: 'unauthenticated' };
    }

    const storagePath = `${userId}/${pdfId}.pdf`;
    const { data, error } = await supabase.storage
      .from(PDF_BUCKET)
      .download(storagePath);

    if (error || !data) {
      const errMsg = error?.message ?? '';
      const lower = errMsg.toLowerCase();
      const statusCode = (error as { statusCode?: string | number } | null)
        ?.statusCode;
      const isMissing =
        statusCode === 400 ||
        statusCode === 404 ||
        statusCode === '400' ||
        statusCode === '404' ||
        lower.includes('not found') ||
        lower.includes('no such') ||
        lower.includes('object not found');
      return {
        buffer: null,
        reason: isMissing ? 'not_found' : 'error',
        errorMessage: errMsg || undefined,
      };
    }

    const buffer = await data.arrayBuffer();
    if (!ownerUserIdOverride) {
      await storageRepo.savePdfBlob(pdfId, boardIdHint, `${pdfId}.pdf`, buffer);
      uploadedPdfKeys.add(storagePath);
    }
    return { buffer };
  })()
    .catch((err) => {
      console.warn('Could not fetch PDF from cloud storage:', err);
      return {
        buffer: null,
        reason: 'error' as const,
        errorMessage: err instanceof Error ? err.message : undefined,
      };
    })
    .finally(() => {
      inFlightPdfDownloads.delete(cacheKey);
    });

  inFlightPdfDownloads.set(cacheKey, job);
  return job;
}

/**
 * Lazily downloads a textbook PDF from Supabase Storage the first time
 * a synced desk (or a friend's shared public desk) is opened on another device.
 */
export async function downloadPdfFromCloudIfAvailable(
  pdfId: string,
  boardIdHint = 'synced',
  ownerUserIdOverride?: string | null
): Promise<ArrayBuffer | null> {
  const res = await downloadPdfFromCloudDetailed(
    pdfId,
    boardIdHint,
    ownerUserIdOverride
  );
  return res.buffer;
}

/**
 * Bidirectional merge between local IndexedDB and Supabase Postgres.
 * Last-write-wins per board based on `updatedAt`.
 */
export async function syncAllBoardsWithCloud(
  userId: string
): Promise<{ pulled: number; pushed: number }> {
  if (!supabase) return { pulled: 0, pushed: 0 };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { pulled: 0, pushed: 0 };
  }

  const [localBoards, remoteRes] = await Promise.all([
    storageRepo.listBoardsWithContent(),
    supabase
      .from('boards')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false }),
  ]);

  if (remoteRes.error) {
    throw remoteRes.error;
  }

  const remoteRows = (remoteRes.data ?? []) as RemoteBoardRow[];
  const remoteMap = new Map<string, BoardDocument>();
  for (const row of remoteRows) {
    remoteMap.set(row.id, remoteRowToBoardDoc(row));
  }

  const localMap = new Map<string, BoardDocument>();
  for (const doc of localBoards) {
    localMap.set(doc.id, doc);
  }

  let pulled = 0;
  let pushed = 0;

  // 1. Pull remote-only, newer remote, or non-empty remote boards when local copy is unexpectedly empty
  for (const [id, remoteDoc] of remoteMap.entries()) {
    const localDoc = localMap.get(id);
    const localEmptyWhileRemotePopulated =
      Boolean(localDoc) &&
      isBoardContentEmpty(localDoc!.content) &&
      !isBoardContentEmpty(remoteDoc.content);

    if (
      !localDoc ||
      remoteDoc.updatedAt > localDoc.updatedAt + 1000 ||
      localEmptyWhileRemotePopulated
    ) {
      await storageRepo.upsertBoardDocument(remoteDoc);
      localMap.set(id, remoteDoc);
      pulled++;
    }
  }

  // 2. Push local-only or newer local boards up to Supabase
  for (const [id, localDoc] of localMap.entries()) {
    const remoteDoc = remoteMap.get(id);

    // Avoid polluting an existing cloud account with a fresh empty starter desk from a new device
    if (!remoteDoc && remoteMap.size > 0 && isBoardEmptyStarter(localDoc)) {
      await storageRepo.deleteBoard(id);
      continue;
    }

    // Safety guard: never overwrite a populated cloud desk with a completely empty local copy during sync
    if (
      remoteDoc &&
      isBoardContentEmpty(localDoc.content) &&
      !isBoardContentEmpty(remoteDoc.content)
    ) {
      continue;
    }

    if (!remoteDoc || localDoc.updatedAt > remoteDoc.updatedAt + 1000) {
      await pushBoardToCloud(userId, localDoc);
      pushed++;
    }
  }

  return { pulled, pushed };
}
