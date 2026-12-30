import { create } from 'zustand';
import {
  CHAPTER_PALETTE,
  EMPTY_BOARD_CONTENT,
  HIGHLIGHTER_COLORS,
  NOTE_COLORS,
  PEN_COLORS,
  SHAPE_FILL_COLORS,
  type ArrowNode,
  type BoardContent,
  type BoardDocument,
  type BoardExportBundle,
  type BoardMeta,
  type Camera,
  type ChapterCheatSheet,
  type ChapterFrame,
  type PdfMeta,
  type PdfPageNode,
  type SelectionItem,
  type ShapeNode,
  type Stroke,
  type TextNote,
  type ToolType,
} from '../types/board';
import { storageRepo } from '../storage/indexedDbRepo';
import { clearCloudSyncMemoryCache } from '../storage/cloudSync';
import { clearAllPdfCaches, prewarmPdfDocuments } from '../pdf/pdfService';
import { useAuthStore } from './authStore';
import { clamp, createId } from '../utils/geometry';

const MAX_HISTORY = 60;
const MIN_ZOOM = 0.12;
const MAX_ZOOM = 4.0;

let contentSaveTimer: ReturnType<typeof setTimeout> | null = null;
let metaSaveTimer: ReturnType<typeof setTimeout> | null = null;
let cameraSaveTimer: ReturnType<typeof setTimeout> | null = null;
let hasPendingContentChanges = false;

export interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'error';
  text: string;
}

interface BoardState {
  initialized: boolean;
  view: 'home' | 'board' | 'shared';
  boards: BoardMeta[];
  boardPreviews: BoardDocument[];
  activeBoardId: string | null;
  title: string;
  createdAt: number;
  updatedAt: number;
  isPublic: boolean;
  shareToken: string | null;
  sharedOwnerId: string | null;
  reviewMode: boolean;
  camera: Camera;
  content: BoardContent;

  past: BoardContent[];
  future: BoardContent[];
  toasts: ToastMessage[];

  // Tool & UI state
  tool: ToolType;
  selectedItems: SelectionItem[];
  penColor: string;
  penSize: number;
  highlighterColor: string;
  highlighterSize: number;
  noteColor: string;
  arrowColor: string;
  shapeColor: string;
  shapeFillColor: string;
  shapeStrokeWidth: number;
  textColor: string;
  stylusOnlyDraw: boolean;
  sidebarOpen: boolean;
  saveStatus: 'saved' | 'saving' | 'error';

  // Lifecycle & navigation
  init: () => Promise<void>;
  refreshBoardPreviews: () => Promise<void>;
  reloadAfterCloudSync: () => Promise<void>;
  resetLocalWorkspace: () => Promise<void>;
  goHome: () => Promise<void>;
  openBoard: (boardId: string) => Promise<void>;
  openSharedBoard: (doc: BoardDocument, ownerId: string) => void;
  setActiveBoardSharing: (isPublic: boolean, shareToken: string | null) => void;
  setReviewMode: (enabled: boolean) => void;
  selectBoard: (boardId: string) => Promise<void>;
  createBoard: (title?: string, openImmediately?: boolean) => Promise<BoardDocument>;
  renameBoard: (title: string) => void;
  renameBoardById: (boardId: string, title: string) => Promise<void>;
  deleteBoard: (boardId: string) => Promise<void>;
  exportBoardById: (boardId: string) => Promise<BoardExportBundle>;
  exportActiveBoard: () => Promise<BoardExportBundle>;
  importBoardFromBundle: (
    bundle: BoardExportBundle,
    openImmediately?: boolean
  ) => Promise<BoardDocument>;

  // Toasts
  pushToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  dismissToast: (id: string) => void;

  // Camera
  setCamera: (camera: Camera) => void;
  panBy: (dx: number, dy: number) => void;
  zoomAt: (screenX: number, screenY: number, factor: number) => void;
  flyToRect: (
    x: number,
    y: number,
    width: number,
    height: number,
    viewportWidth: number,
    viewportHeight: number
  ) => void;
  focusChapter: (
    chapter: Pick<ChapterFrame, 'x' | 'y' | 'width' | 'height'>,
    viewportWidth: number,
    viewportHeight: number
  ) => void;
  focusPage: (
    page: Pick<PdfPageNode, 'x' | 'y' | 'width' | 'height' | 'chapterId'>,
    viewportWidth: number,
    viewportHeight: number,
    includeMargin?: boolean
  ) => void;
  fitAllContent: (viewportWidth: number, viewportHeight: number) => void;

  // Tools
  setTool: (tool: ToolType) => void;
  setSelectedItems: (items: SelectionItem[]) => void;
  clearSelection: () => void;
  deleteSelectedItems: () => void;
  duplicateSelectedItems: () => void;
  moveSelectedItemsBy: (dx: number, dy: number) => void;
  recolorSelectedStrokes: (color: string) => void;
  scaleSelectedItems: (factor: number, recordHistory?: boolean) => void;
  setPenColor: (color: string) => void;
  setPenSize: (size: number) => void;
  setHighlighterColor: (color: string) => void;
  setHighlighterSize: (size: number) => void;
  setNoteColor: (color: string) => void;
  setArrowColor: (color: string) => void;
  setShapeColor: (color: string) => void;
  setShapeFillColor: (color: string) => void;
  setShapeStrokeWidth: (width: number) => void;
  setTextColor: (color: string) => void;
  setStylusOnlyDraw: (enabled: boolean) => void;
  setSidebarOpen: (open: boolean) => void;

  // Content mutations (undoable)
  addStroke: (stroke: Stroke) => void;
  eraseItems: (strokeIds: string[], arrowIds: string[], shapeIds?: string[]) => void;
  addNote: (
    x: number,
    y: number,
    initialText?: string,
    variant?: 'sticky' | 'text'
  ) => string;
  addNotesBatch: (
    notes: TextNote[],
    chapterSizePatch?: { id: string; width: number; height: number }
  ) => void;
  updateNote: (
    id: string,
    patch: Partial<
      Pick<TextNote, 'x' | 'y' | 'width' | 'height' | 'text' | 'color' | 'fontSize'>
    >,
    recordHistory?: boolean
  ) => void;
  deleteNote: (id: string) => void;
  addArrow: (arrow: ArrowNode) => void;
  updateArrow: (
    id: string,
    patch: Partial<Pick<ArrowNode, 'from' | 'to' | 'color' | 'strokeWidth' | 'label'>>,
    recordHistory?: boolean
  ) => void;
  deleteArrow: (id: string) => void;
  addShape: (shape: ShapeNode) => void;
  updateShape: (
    id: string,
    patch: Partial<
      Pick<
        ShapeNode,
        | 'x'
        | 'y'
        | 'width'
        | 'height'
        | 'color'
        | 'fillColor'
        | 'strokeWidth'
        | 'label'
        | 'labelColor'
      >
    >,
    recordHistory?: boolean
  ) => void;
  deleteShape: (id: string) => void;

  // Chapters & PDF spreads
  addBlankChapter: (x: number, y: number, title?: string) => ChapterFrame;
  updateChapter: (
    id: string,
    patch: Partial<Pick<ChapterFrame, 'title' | 'color' | 'x' | 'y' | 'width' | 'height'>>,
    recordHistory?: boolean
  ) => void;
  setChapterCheatSheet: (
    chapterId: string,
    cheatSheet: ChapterCheatSheet | undefined,
    minWidth?: number
  ) => void;
  updateChapterCheatSheet: (
    chapterId: string,
    patch: Partial<ChapterCheatSheet>,
    recordHistory?: boolean
  ) => void;
  moveChapterWithContents: (
    chapterId: string,
    dx: number,
    dy: number,
    recordHistory?: boolean
  ) => void;
  deleteChapter: (chapterId: string, removePages?: boolean) => void;
  addPdfSpread: (
    pdfMeta: PdfMeta,
    chapters: ChapterFrame[],
    pages: PdfPageNode[]
  ) => void;

  // History
  pushHistorySnapshot: (snapshot?: BoardContent) => void;
  undo: () => void;
  redo: () => void;
}

function scheduleCameraSave(boardId: string, camera: Camera) {
  if (cameraSaveTimer) clearTimeout(cameraSaveTimer);
  cameraSaveTimer = setTimeout(async () => {
    cameraSaveTimer = null;
    try {
      await storageRepo.saveBoardCamera(boardId, camera);
    } catch (err) {
      console.error('Failed to save board camera:', err);
    }
  }, 450);
}

function scheduleContentSave(
  boardId: string,
  content: BoardContent,
  setStatus: (s: 'saved' | 'saving' | 'error') => void
) {
  hasPendingContentChanges = true;
  setStatus('saving');
  if (contentSaveTimer) clearTimeout(contentSaveTimer);
  contentSaveTimer = setTimeout(async () => {
    contentSaveTimer = null;
    try {
      await storageRepo.saveBoardContent(boardId, content);
      hasPendingContentChanges = false;
      setStatus('saved');
    } catch (err) {
      console.error('Failed to save board content:', err);
      setStatus('error');
    }
  }, 300);
}

function scheduleMetaSave(meta: BoardMeta) {
  if (metaSaveTimer) clearTimeout(metaSaveTimer);
  metaSaveTimer = setTimeout(async () => {
    try {
      await storageRepo.saveBoardMeta(meta);
    } catch (err) {
      console.error('Failed to save board metadata:', err);
    }
  }, 450);
}

export const useBoardStore = create<BoardState>((set, get) => {
  const commitContent = (
    updater: (prev: BoardContent) => BoardContent,
    recordHistory = true
  ) => {
    const state = get();
    if (!state.activeBoardId) return;
    const nextContent = updater(state.content);
    const nextPast = recordHistory
      ? [...state.past.slice(-(MAX_HISTORY - 1)), state.content]
      : state.past;
    const now = Date.now();

    set({
      content: nextContent,
      past: nextPast,
      future: recordHistory ? [] : state.future,
      updatedAt: now,
    });

    scheduleContentSave(state.activeBoardId, nextContent, (saveStatus) =>
      set({ saveStatus })
    );

    useAuthStore.getState().scheduleCloudPush({
      id: state.activeBoardId,
      title: state.title,
      camera: state.camera,
      createdAt: state.createdAt,
      updatedAt: now,
      isPublic: state.isPublic,
      shareToken: state.shareToken,
      content: nextContent,
    });
  };

  return {
    initialized: false,
    view: 'home',
    boards: [],
    boardPreviews: [],
    activeBoardId: null,
    title: 'My First Desk',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    isPublic: false,
    shareToken: null,
    sharedOwnerId: null,
    reviewMode: false,
    camera: { x: 120, y: 120, zoom: 0.85 },
    content: structuredClone(EMPTY_BOARD_CONTENT),
    past: [],
    future: [],
    toasts: [],

    tool: 'pan',
    selectedItems: [],
    penColor: PEN_COLORS[0],
    penSize: 1.8,
    highlighterColor: HIGHLIGHTER_COLORS[0],
    highlighterSize: 22,
    noteColor: NOTE_COLORS[0],
    arrowColor: '#ea580c',
    shapeColor: PEN_COLORS[0],
    shapeFillColor: SHAPE_FILL_COLORS[0],
    shapeStrokeWidth: 2.4,
    textColor: PEN_COLORS[0],
    stylusOnlyDraw: false,
    sidebarOpen: true,
    saveStatus: 'saved',

    init: async () => {
      if (get().initialized) return;
      let boardPreviews = await storageRepo.listBoardsWithContent();

      if (boardPreviews.length === 0) {
        await storageRepo.createBoard('My First Desk');
        boardPreviews = await storageRepo.listBoardsWithContent();
      }

      const first = boardPreviews[0];
      const boards = boardPreviews.map(({ content: _c, ...meta }) => meta);

      set({
        initialized: true,
        view: 'home',
        boards,
        boardPreviews,
        activeBoardId: first.id,
        title: first.title,
        createdAt: first.createdAt,
        updatedAt: first.updatedAt,
        camera: first.camera,
        content: first.content,
        past: [],
        future: [],
        saveStatus: 'saved',
      });
    },

    refreshBoardPreviews: async () => {
      const boardPreviews = await storageRepo.listBoardsWithContent();
      const boards = boardPreviews.map(({ content: _c, ...meta }) => meta);
      set({ boardPreviews, boards });
    },

    reloadAfterCloudSync: async () => {
      let boardPreviews = await storageRepo.listBoardsWithContent();
      if (boardPreviews.length === 0) {
        await storageRepo.createBoard('My First Desk');
        boardPreviews = await storageRepo.listBoardsWithContent();
      }
      const boards = boardPreviews.map(({ content: _c, ...meta }) => meta);
      const state = get();

      if (state.view === 'board' && state.activeBoardId) {
        const updatedActive = boardPreviews.find((b) => b.id === state.activeBoardId);
        if (!updatedActive) {
          // Board was deleted or workspace switched to another account
          set({
            boards,
            boardPreviews,
            view: 'home',
            activeBoardId: boardPreviews[0]?.id ?? null,
            selectedItems: [],
          });
          return;
        }
        if (updatedActive.updatedAt > state.updatedAt + 500) {
          // Live-update content & title while preserving this device's own camera position!
          set({
            boards,
            boardPreviews,
            title: updatedActive.title,
            updatedAt: updatedActive.updatedAt,
            content: updatedActive.content,
          });
          return;
        }
      }

      const activeStillExists = boardPreviews.some(
        (b) => b.id === state.activeBoardId
      );
      if (!activeStillExists && boardPreviews[0]) {
        const first = boardPreviews[0];
        set({
          boards,
          boardPreviews,
          activeBoardId: first.id,
          title: first.title,
          createdAt: first.createdAt,
          updatedAt: first.updatedAt,
          camera: first.camera,
          content: first.content,
          past: [],
          future: [],
          selectedItems: [],
        });
        return;
      }

      set({ boards, boardPreviews });
    },

    resetLocalWorkspace: async () => {
      if (contentSaveTimer) {
        clearTimeout(contentSaveTimer);
        contentSaveTimer = null;
      }
      if (metaSaveTimer) {
        clearTimeout(metaSaveTimer);
        metaSaveTimer = null;
      }
      if (cameraSaveTimer) {
        clearTimeout(cameraSaveTimer);
        cameraSaveTimer = null;
      }
      hasPendingContentChanges = false;

      clearAllPdfCaches();
      clearCloudSyncMemoryCache();
      await storageRepo.clearAllData();
      const fresh = await storageRepo.createBoard('My First Desk');
      const boardPreviews = await storageRepo.listBoardsWithContent();
      const boards = boardPreviews.map(({ content: _c, ...meta }) => meta);

      set({
        view: 'home',
        boards,
        boardPreviews,
        activeBoardId: fresh.id,
        title: fresh.title,
        createdAt: fresh.createdAt,
        updatedAt: fresh.updatedAt,
        isPublic: false,
        shareToken: null,
        sharedOwnerId: null,
        reviewMode: false,
        camera: fresh.camera,
        content: fresh.content,
        past: [],
        future: [],
        selectedItems: [],
        saveStatus: 'saved',
      });
    },

    goHome: async () => {
      const state = get();
      if (state.activeBoardId) {
        if (cameraSaveTimer) {
          clearTimeout(cameraSaveTimer);
          cameraSaveTimer = null;
        }
        // Always persist latest camera locally WITHOUT bumping updatedAt
        try {
          await storageRepo.saveBoardCamera(state.activeBoardId, state.camera);
        } catch (err) {
          console.error('Failed to save camera on goHome:', err);
        }

        // Only flush content & push to cloud if there were actual unsaved edits
        // (never bump updatedAt or overwrite cloud just for opening & closing a desk!)
        const shouldFlushContent =
          contentSaveTimer !== null ||
          metaSaveTimer !== null ||
          hasPendingContentChanges;

        if (shouldFlushContent) {
          if (contentSaveTimer) {
            clearTimeout(contentSaveTimer);
            contentSaveTimer = null;
          }
          if (metaSaveTimer) {
            clearTimeout(metaSaveTimer);
            metaSaveTimer = null;
          }
          hasPendingContentChanges = false;
          const now = Math.max(state.updatedAt, Date.now());
          try {
            await storageRepo.saveBoardContent(state.activeBoardId, state.content);
            await storageRepo.saveBoardMeta({
              id: state.activeBoardId,
              title: state.title,
              camera: state.camera,
              createdAt: state.createdAt,
              updatedAt: now,
              isPublic: state.isPublic,
              shareToken: state.shareToken,
            });
            void useAuthStore.getState().flushCloudPush({
              id: state.activeBoardId,
              title: state.title,
              camera: state.camera,
              createdAt: state.createdAt,
              updatedAt: now,
              isPublic: state.isPublic,
              shareToken: state.shareToken,
              content: state.content,
            });
          } catch (err) {
            console.error('Failed to flush active board:', err);
          }
        }
      }
      const boardPreviews = await storageRepo.listBoardsWithContent();
      const boards = boardPreviews.map(({ content: _c, ...meta }) => meta);
      set({
        view: 'home',
        selectedItems: [],
        boardPreviews,
        boards,
        saveStatus: 'saved',
      });
    },

    openBoard: async (boardId: string) => {
      await get().selectBoard(boardId);
      set({ view: 'board', selectedItems: [], reviewMode: false, sharedOwnerId: null });
    },

    openSharedBoard: (doc: BoardDocument, ownerId: string) => {
      set({
        view: 'shared',
        activeBoardId: doc.id,
        title: doc.title,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
        isPublic: true,
        shareToken: doc.shareToken ?? null,
        sharedOwnerId: ownerId,
        reviewMode: true,
        camera: doc.camera,
        content: doc.content,
        past: [],
        future: [],
        selectedItems: [],
        saveStatus: 'saved',
      });
    },

    setActiveBoardSharing: (isPublic, shareToken) => {
      const state = get();
      if (!state.activeBoardId) return;
      const now = Date.now();
      const updatedMeta: BoardMeta = {
        id: state.activeBoardId,
        title: state.title,
        camera: state.camera,
        createdAt: state.createdAt,
        updatedAt: now,
        isPublic,
        shareToken,
      };
      set({
        isPublic,
        shareToken,
        updatedAt: now,
        boards: state.boards.map((b) =>
          b.id === state.activeBoardId ? { ...b, isPublic, shareToken, updatedAt: now } : b
        ),
        boardPreviews: state.boardPreviews.map((b) =>
          b.id === state.activeBoardId ? { ...b, isPublic, shareToken, updatedAt: now } : b
        ),
      });
      scheduleMetaSave(updatedMeta);
    },

    setReviewMode: (reviewMode) =>
      set((state) => ({
        reviewMode,
        selectedItems: reviewMode ? [] : state.selectedItems,
      })),

    selectBoard: async (boardId: string) => {
      const doc = await storageRepo.loadBoard(boardId);
      if (!doc) return;
      if (doc.content.pdfs.length > 0) {
        prewarmPdfDocuments(doc.content.pdfs.map((p) => p.id));
      }
      const boards = await storageRepo.listBoards();
      set({
        boards,
        activeBoardId: doc.id,
        title: doc.title,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
        isPublic: Boolean(doc.isPublic),
        shareToken: doc.shareToken ?? null,
        camera: doc.camera,
        content: doc.content,
        past: [],
        future: [],
        selectedItems: [],
        saveStatus: 'saved',
      });
    },

    createBoard: async (title = 'Untitled desk', openImmediately = true) => {
      const doc = await storageRepo.createBoard(title);
      useAuthStore.getState().scheduleCloudPush(doc);
      const boardPreviews = await storageRepo.listBoardsWithContent();
      const boards = boardPreviews.map(({ content: _c, ...meta }) => meta);
      set({
        boards,
        boardPreviews,
        ...(openImmediately
          ? {
              view: 'board' as const,
              activeBoardId: doc.id,
              title: doc.title,
              createdAt: doc.createdAt,
              updatedAt: doc.updatedAt,
              camera: doc.camera,
              content: doc.content,
              past: [],
              future: [],
              selectedItems: [],
              saveStatus: 'saved' as const,
            }
          : {}),
      });
      return doc;
    },

    renameBoard: (title: string) => {
      const state = get();
      if (!state.activeBoardId) return;
      const clean = title.trim() || 'Untitled desk';
      const now = Date.now();
      const updatedMeta: BoardMeta = {
        id: state.activeBoardId,
        title: clean,
        camera: state.camera,
        createdAt: state.createdAt,
        updatedAt: now,
        isPublic: state.isPublic,
        shareToken: state.shareToken,
      };
      set({
        title: clean,
        updatedAt: now,
        boards: state.boards.map((b) =>
          b.id === state.activeBoardId ? { ...b, title: clean, updatedAt: now } : b
        ),
        boardPreviews: state.boardPreviews.map((b) =>
          b.id === state.activeBoardId ? { ...b, title: clean, updatedAt: now } : b
        ),
      });
      scheduleMetaSave(updatedMeta);
      useAuthStore.getState().scheduleCloudPush({
        ...updatedMeta,
        content: state.content,
      });
    },

    renameBoardById: async (boardId: string, title: string) => {
      const clean = title.trim() || 'Untitled desk';
      const doc = await storageRepo.loadBoard(boardId);
      if (!doc) return;
      const now = Date.now();
      const { content: _c, ...meta } = doc;
      await storageRepo.saveBoardMeta({ ...meta, title: clean, updatedAt: now });
      useAuthStore.getState().scheduleCloudPush({
        ...doc,
        title: clean,
        updatedAt: now,
      });
      const boardPreviews = await storageRepo.listBoardsWithContent();
      const boards = boardPreviews.map(({ content: _content, ...m }) => m);
      set((state) => ({
        boards,
        boardPreviews,
        ...(state.activeBoardId === boardId ? { title: clean } : {}),
      }));
    },

    deleteBoard: async (boardId: string) => {
      const existing = await storageRepo.loadBoard(boardId);
      const pdfIds = existing?.content.pdfs.map((p) => p.id) ?? [];
      await storageRepo.deleteBoard(boardId);
      void useAuthStore.getState().cloudDeleteBoard(boardId, pdfIds);
      const boardPreviews = await storageRepo.listBoardsWithContent();
      const boards = boardPreviews.map(({ content: _c, ...meta }) => meta);

      if (boardPreviews.length === 0) {
        set({
          boards: [],
          boardPreviews: [],
          activeBoardId: null,
          view: 'home',
          content: structuredClone(EMPTY_BOARD_CONTENT),
          past: [],
          future: [],
        });
        return;
      }

      if (get().activeBoardId === boardId) {
        const first = boardPreviews[0];
        set({
          boards,
          boardPreviews,
          activeBoardId: first.id,
          title: first.title,
          createdAt: first.createdAt,
          updatedAt: first.updatedAt,
          camera: first.camera,
          content: first.content,
          past: [],
          future: [],
        });
      } else {
        set({ boards, boardPreviews });
      }
    },

    exportBoardById: async (boardId: string) => {
      return storageRepo.exportBoardBundle(boardId);
    },

    exportActiveBoard: async () => {
      const id = get().activeBoardId;
      if (!id) throw new Error('No active board');
      return storageRepo.exportBoardBundle(id);
    },

    importBoardFromBundle: async (
      bundle: BoardExportBundle,
      openImmediately = true
    ) => {
      const imported = await storageRepo.importBoardBundle(bundle);
      useAuthStore.getState().scheduleCloudPush(imported);
      const boardPreviews = await storageRepo.listBoardsWithContent();
      const boards = boardPreviews.map(({ content: _c, ...meta }) => meta);
      set({
        boards,
        boardPreviews,
        ...(openImmediately
          ? {
              view: 'board' as const,
              activeBoardId: imported.id,
              title: imported.title,
              createdAt: imported.createdAt,
              updatedAt: imported.updatedAt,
              camera: imported.camera,
              content: imported.content,
              past: [],
              future: [],
              selectedItems: [],
              saveStatus: 'saved' as const,
            }
          : {}),
      });
      return imported;
    },

    pushToast: (text, tone = 'info') => {
      const id = createId();
      set((state) => ({
        toasts: [...state.toasts.slice(-3), { id, text, tone }],
      }));
      setTimeout(() => {
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      }, 3600);
    },

    dismissToast: (id) =>
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      })),

    setCamera: (camera: Camera) => {
      const state = get();
      const clamped: Camera = {
        x: camera.x,
        y: camera.y,
        zoom: clamp(camera.zoom, MIN_ZOOM, MAX_ZOOM),
      };
      set({ camera: clamped });
      if (state.activeBoardId && state.view === 'board') {
        scheduleCameraSave(state.activeBoardId, clamped);
      }
    },

    panBy: (dx: number, dy: number) => {
      const { camera, setCamera } = get();
      setCamera({ x: camera.x + dx, y: camera.y + dy, zoom: camera.zoom });
    },

    zoomAt: (screenX: number, screenY: number, factor: number) => {
      const { camera, setCamera } = get();
      const nextZoom = clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = nextZoom / camera.zoom;
      const nextX = screenX - (screenX - camera.x) * ratio;
      const nextY = screenY - (screenY - camera.y) * ratio;
      setCamera({ x: nextX, y: nextY, zoom: nextZoom });
    },

    flyToRect: (x, y, width, height, viewportWidth, viewportHeight) => {
      const padding = 80;
      const availW = Math.max(200, viewportWidth - padding * 2);
      const availH = Math.max(200, viewportHeight - padding * 2);
      const zoom = clamp(
        Math.min(availW / Math.max(width, 1), availH / Math.max(height, 1)),
        0.18,
        1.25
      );
      const cx = x + width / 2;
      const cy = y + height / 2;
      get().setCamera({
        x: viewportWidth / 2 - cx * zoom,
        y: viewportHeight / 2 - cy * zoom,
        zoom,
      });
    },

    focusChapter: (chapter, viewportWidth, _viewportHeight) => {
      const { sidebarOpen, setCamera } = get();
      const sidebarW = sidebarOpen && viewportWidth >= 768 ? 264 : 0;
      const topClearance = 122; // clears floating drafting toolbar + chapter header tab
      const sidePad = 36;
      const usableW = Math.max(280, viewportWidth - sidebarW - sidePad * 2);

      // Focus cleanly at 100% reading scale (scale down slightly only on narrow phones)
      const zoom = viewportWidth < 640 ? clamp(usableW / Math.max(chapter.width, 560), 0.5, 1.0) : 1.0;

      // Center horizontally if the chapter fits inside usable width; otherwise align left edge cleanly
      const scaledW = chapter.width * zoom;
      const camX =
        scaledW <= usableW
          ? sidebarW + sidePad + (usableW - scaledW) / 2 - chapter.x * zoom
          : sidebarW + sidePad - chapter.x * zoom;

      // Anchor to the top of the chapter so Page 1 & the chapter title are immediately in view
      const camY = topClearance - chapter.y * zoom;

      setCamera({
        x: camX,
        y: camY,
        zoom,
      });
    },

    focusPage: (page, viewportWidth, viewportHeight, includeMargin = false) => {
      const { sidebarOpen, content, setCamera } = get();
      const isMobile = viewportWidth < 768;
      const sidebarW = sidebarOpen && !isMobile ? 264 : 0;
      const topClearance = isMobile ? 64 : 112;
      const bottomClearance = isMobile ? 116 : 64;
      const sidePad = isMobile ? 14 : 36;

      const availW = Math.max(220, viewportWidth - sidebarW - sidePad * 2);
      const availH = Math.max(220, viewportHeight - topClearance - bottomClearance);

      let targetW = page.width;
      if (includeMargin) {
        const parentChapter = page.chapterId
          ? content.chapters.find((c) => c.id === page.chapterId)
          : undefined;
        // Include side margin next to the page (up to chapter's right edge or +360px)
        const marginExtra = parentChapter
          ? clamp(parentChapter.x + parentChapter.width - (page.x + page.width) - 20, 220, 420)
          : 340;
        targetW = page.width + marginExtra;
      }

      const zoom = clamp(
        Math.min(availW / Math.max(targetW, 1), availH / Math.max(page.height, 1)),
        0.22,
        1.4
      );

      const scaledW = targetW * zoom;
      const scaledH = page.height * zoom;

      const camX =
        sidebarW + sidePad + (availW - scaledW) / 2 - page.x * zoom;
      const camY =
        topClearance + Math.max(0, (availH - scaledH) / 2) - page.y * zoom;

      setCamera({
        x: camX,
        y: camY,
        zoom,
      });
    },

    fitAllContent: (viewportWidth, viewportHeight) => {
      const { content, flyToRect, setCamera } = get();
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      const expand = (x1: number, y1: number, x2: number, y2: number) => {
        if (x1 < minX) minX = x1;
        if (y1 < minY) minY = y1;
        if (x2 > maxX) maxX = x2;
        if (y2 > maxY) maxY = y2;
      };

      for (const c of content.chapters) expand(c.x, c.y, c.x + c.width, c.y + c.height);
      for (const p of content.pages) expand(p.x, p.y, p.x + p.width, p.y + p.height);
      for (const n of content.notes) expand(n.x, n.y, n.x + n.width, n.y + n.height);
      for (const s of content.strokes) expand(s.bbox.minX, s.bbox.minY, s.bbox.maxX, s.bbox.maxY);
      for (const sh of content.shapes ?? []) {
        expand(
          Math.min(sh.x, sh.x + sh.width),
          Math.min(sh.y, sh.y + sh.height),
          Math.max(sh.x, sh.x + sh.width),
          Math.max(sh.y, sh.y + sh.height)
        );
      }

      if (!Number.isFinite(minX)) {
        setCamera({ x: 120, y: 120, zoom: 0.85 });
        return;
      }

      flyToRect(minX, minY, maxX - minX, maxY - minY, viewportWidth, viewportHeight);
    },

    setTool: (tool) =>
      set((state) => ({
        tool,
        reviewMode: false,
        selectedItems:
          tool === 'select' || tool === 'lasso' ? state.selectedItems : [],
      })),
    setSelectedItems: (selectedItems) => set({ selectedItems }),
    clearSelection: () => set({ selectedItems: [] }),

    deleteSelectedItems: () => {
      const items = get().selectedItems;
      if (items.length === 0) return;

      const shapeIds = new Set(items.filter((i) => i.type === 'shape').map((i) => i.id));
      const arrowIds = new Set(items.filter((i) => i.type === 'arrow').map((i) => i.id));
      const strokeIds = new Set(items.filter((i) => i.type === 'stroke').map((i) => i.id));
      const noteIds = new Set(items.filter((i) => i.type === 'note').map((i) => i.id));

      commitContent((prev) => ({
        ...prev,
        shapes: (prev.shapes ?? []).filter((sh) => !shapeIds.has(sh.id)),
        arrows: prev.arrows.filter((a) => !arrowIds.has(a.id)),
        strokes: prev.strokes.filter((s) => !strokeIds.has(s.id)),
        notes: prev.notes.filter((n) => !noteIds.has(n.id)),
      }));
      set({ selectedItems: [] });
    },

    duplicateSelectedItems: () => {
      const state = get();
      const items = state.selectedItems;
      if (items.length === 0) return;

      const shapeSet = new Set(items.filter((i) => i.type === 'shape').map((i) => i.id));
      const arrowSet = new Set(items.filter((i) => i.type === 'arrow').map((i) => i.id));
      const strokeSet = new Set(items.filter((i) => i.type === 'stroke').map((i) => i.id));
      const noteSet = new Set(items.filter((i) => i.type === 'note').map((i) => i.id));

      const offset = 28;
      const newSelection: SelectionItem[] = [];
      const newShapes: ShapeNode[] = [];
      const newArrows: ArrowNode[] = [];
      const newStrokes: Stroke[] = [];
      const newNotes: TextNote[] = [];

      for (const sh of state.content.shapes ?? []) {
        if (!shapeSet.has(sh.id)) continue;
        const id = createId();
        newShapes.push({ ...sh, id, x: sh.x + offset, y: sh.y + offset });
        newSelection.push({ type: 'shape', id });
      }
      for (const a of state.content.arrows) {
        if (!arrowSet.has(a.id)) continue;
        const id = createId();
        newArrows.push({
          ...a,
          id,
          from: { x: a.from.x + offset, y: a.from.y + offset },
          to: { x: a.to.x + offset, y: a.to.y + offset },
        });
        newSelection.push({ type: 'arrow', id });
      }
      for (const s of state.content.strokes) {
        if (!strokeSet.has(s.id)) continue;
        const id = createId();
        newStrokes.push({
          ...s,
          id,
          points: s.points.map(([px, py, pr]) => [px + offset, py + offset, pr]),
          bbox: {
            minX: s.bbox.minX + offset,
            minY: s.bbox.minY + offset,
            maxX: s.bbox.maxX + offset,
            maxY: s.bbox.maxY + offset,
          },
        });
        newSelection.push({ type: 'stroke', id });
      }
      for (const n of state.content.notes) {
        if (!noteSet.has(n.id)) continue;
        const id = createId();
        newNotes.push({ ...n, id, x: n.x + offset, y: n.y + offset });
        newSelection.push({ type: 'note', id });
      }

      if (newSelection.length === 0) return;

      commitContent((prev) => ({
        ...prev,
        shapes: [...(prev.shapes ?? []), ...newShapes],
        arrows: [...prev.arrows, ...newArrows],
        strokes: [...prev.strokes, ...newStrokes],
        notes: [...prev.notes, ...newNotes],
      }));
      set({ selectedItems: newSelection });
    },

    moveSelectedItemsBy: (dx, dy) => {
      const items = get().selectedItems;
      if (items.length === 0 || (dx === 0 && dy === 0)) return;

      const shapeSet = new Set(items.filter((i) => i.type === 'shape').map((i) => i.id));
      const arrowSet = new Set(items.filter((i) => i.type === 'arrow').map((i) => i.id));
      const strokeSet = new Set(items.filter((i) => i.type === 'stroke').map((i) => i.id));
      const noteSet = new Set(items.filter((i) => i.type === 'note').map((i) => i.id));

      commitContent(
        (prev) => ({
          ...prev,
          shapes: (prev.shapes ?? []).map((sh) =>
            shapeSet.has(sh.id) ? { ...sh, x: sh.x + dx, y: sh.y + dy } : sh
          ),
          arrows: prev.arrows.map((a) =>
            arrowSet.has(a.id)
              ? {
                  ...a,
                  from: { x: a.from.x + dx, y: a.from.y + dy },
                  to: { x: a.to.x + dx, y: a.to.y + dy },
                }
              : a
          ),
          strokes: prev.strokes.map((s) =>
            strokeSet.has(s.id)
              ? {
                  ...s,
                  points: s.points.map(([px, py, pr]) => [px + dx, py + dy, pr]),
                  bbox: {
                    minX: s.bbox.minX + dx,
                    minY: s.bbox.minY + dy,
                    maxX: s.bbox.maxX + dx,
                    maxY: s.bbox.maxY + dy,
                  },
                }
              : s
          ),
          notes: prev.notes.map((n) =>
            noteSet.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n
          ),
        }),
        false
      );
    },

    recolorSelectedStrokes: (color) => {
      const strokeIds = new Set(
        get()
          .selectedItems.filter((i) => i.type === 'stroke')
          .map((i) => i.id)
      );
      if (strokeIds.size === 0) return;
      commitContent((prev) => ({
        ...prev,
        strokes: prev.strokes.map((s) =>
          strokeIds.has(s.id) ? { ...s, color } : s
        ),
      }));
    },

    scaleSelectedItems: (factor, recordHistory = true) => {
      const state = get();
      const items = state.selectedItems;
      if (items.length === 0 || factor <= 0.1) return;

      const shapeSet = new Set(items.filter((i) => i.type === 'shape').map((i) => i.id));
      const arrowSet = new Set(items.filter((i) => i.type === 'arrow').map((i) => i.id));
      const strokeSet = new Set(items.filter((i) => i.type === 'stroke').map((i) => i.id));

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const expand = (x1: number, y1: number, x2: number, y2: number) => {
        if (x1 < minX) minX = x1;
        if (y1 < minY) minY = y1;
        if (x2 > maxX) maxX = x2;
        if (y2 > maxY) maxY = y2;
      };

      for (const s of state.content.strokes) {
        if (strokeSet.has(s.id)) expand(s.bbox.minX, s.bbox.minY, s.bbox.maxX, s.bbox.maxY);
      }
      for (const sh of state.content.shapes ?? []) {
        if (shapeSet.has(sh.id)) {
          expand(
            Math.min(sh.x, sh.x + sh.width),
            Math.min(sh.y, sh.y + sh.height),
            Math.max(sh.x, sh.x + sh.width),
            Math.max(sh.y, sh.y + sh.height)
          );
        }
      }
      for (const a of state.content.arrows) {
        if (arrowSet.has(a.id)) {
          expand(
            Math.min(a.from.x, a.to.x),
            Math.min(a.from.y, a.to.y),
            Math.max(a.from.x, a.to.x),
            Math.max(a.from.y, a.to.y)
          );
        }
      }
      if (!Number.isFinite(minX)) return;

      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;

      commitContent(
        (prev) => ({
          ...prev,
          strokes: prev.strokes.map((s) => {
            if (!strokeSet.has(s.id)) return s;
            const nextSize = clamp(s.size * factor, 0.5, 42);
            const nextPts = s.points.map(
              ([px, py, pr]) =>
                [cx + (px - cx) * factor, cy + (py - cy) * factor, pr] as [
                  number,
                  number,
                  number,
                ]
            );
            let sMinX = Infinity;
            let sMinY = Infinity;
            let sMaxX = -Infinity;
            let sMaxY = -Infinity;
            for (const [px, py] of nextPts) {
              if (px < sMinX) sMinX = px;
              if (py < sMinY) sMinY = py;
              if (px > sMaxX) sMaxX = px;
              if (py > sMaxY) sMaxY = py;
            }
            const pad = Math.max(nextSize * 1.8, 4);
            return {
              ...s,
              size: nextSize,
              points: nextPts,
              bbox: {
                minX: sMinX - pad,
                minY: sMinY - pad,
                maxX: sMaxX + pad,
                maxY: sMaxY + pad,
              },
            };
          }),
          shapes: (prev.shapes ?? []).map((sh) => {
            if (!shapeSet.has(sh.id)) return sh;
            return {
              ...sh,
              x: cx + (sh.x - cx) * factor,
              y: cy + (sh.y - cy) * factor,
              width: sh.width * factor,
              height: sh.height * factor,
            };
          }),
          arrows: prev.arrows.map((a) => {
            if (!arrowSet.has(a.id)) return a;
            return {
              ...a,
              from: {
                x: cx + (a.from.x - cx) * factor,
                y: cy + (a.from.y - cy) * factor,
              },
              to: {
                x: cx + (a.to.x - cx) * factor,
                y: cy + (a.to.y - cy) * factor,
              },
            };
          }),
        }),
        recordHistory
      );
    },
    setPenColor: (penColor) => set({ penColor }),
    setPenSize: (penSize) => set({ penSize }),
    setHighlighterColor: (highlighterColor) => set({ highlighterColor }),
    setHighlighterSize: (highlighterSize) => set({ highlighterSize }),
    setNoteColor: (noteColor) => set({ noteColor }),
    setArrowColor: (arrowColor) => set({ arrowColor }),
    setShapeColor: (shapeColor) => set({ shapeColor }),
    setShapeFillColor: (shapeFillColor) => set({ shapeFillColor }),
    setShapeStrokeWidth: (shapeStrokeWidth) => set({ shapeStrokeWidth }),
    setTextColor: (textColor) => set({ textColor }),
    setStylusOnlyDraw: (stylusOnlyDraw) => set({ stylusOnlyDraw }),
    setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

    addStroke: (stroke) => {
      commitContent((prev) => ({
        ...prev,
        strokes: [...prev.strokes, stroke],
      }));
    },

    eraseItems: (strokeIds, arrowIds, shapeIds = []) => {
      if (strokeIds.length === 0 && arrowIds.length === 0 && shapeIds.length === 0) return;
      const strokeSet = new Set(strokeIds);
      const arrowSet = new Set(arrowIds);
      const shapeSet = new Set(shapeIds);
      commitContent((prev) => ({
        ...prev,
        strokes: prev.strokes.filter((s) => !strokeSet.has(s.id)),
        arrows: prev.arrows.filter((a) => !arrowSet.has(a.id)),
        shapes: (prev.shapes ?? []).filter((sh) => !shapeSet.has(sh.id)),
      }));
    },

    addNote: (x, y, initialText = '', variant = 'sticky') => {
      const id = createId();
      const isText = variant === 'text';
      const note: TextNote = {
        id,
        x,
        y,
        width: isText ? 220 : 240,
        height: isText ? 48 : 150,
        text: initialText,
        color: isText ? get().textColor : get().noteColor,
        variant,
        fontSize: isText ? 18 : 14,
      };
      commitContent((prev) => ({
        ...prev,
        notes: [...prev.notes, note],
      }));
      return id;
    },

    addNotesBatch: (notes, chapterSizePatch) => {
      if (notes.length === 0) return;
      commitContent((prev) => ({
        ...prev,
        notes: [...prev.notes, ...notes],
        chapters: chapterSizePatch
          ? prev.chapters.map((c) =>
              c.id === chapterSizePatch.id
                ? {
                    ...c,
                    width: Math.max(c.width, chapterSizePatch.width),
                    height: Math.max(c.height, chapterSizePatch.height),
                  }
                : c
            )
          : prev.chapters,
      }));
    },

    updateNote: (id, patch, recordHistory = false) => {
      commitContent(
        (prev) => ({
          ...prev,
          notes: prev.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)),
        }),
        recordHistory
      );
    },

    deleteNote: (id) => {
      commitContent((prev) => ({
        ...prev,
        notes: prev.notes.filter((n) => n.id !== id),
      }));
    },

    addArrow: (arrow) => {
      commitContent((prev) => ({
        ...prev,
        arrows: [...prev.arrows, arrow],
      }));
    },

    updateArrow: (id, patch, recordHistory = false) => {
      commitContent(
        (prev) => ({
          ...prev,
          arrows: prev.arrows.map((a) => (a.id === id ? { ...a, ...patch } : a)),
        }),
        recordHistory
      );
    },

    deleteArrow: (id) => {
      commitContent((prev) => ({
        ...prev,
        arrows: prev.arrows.filter((a) => a.id !== id),
      }));
    },

    addShape: (shape) => {
      commitContent((prev) => ({
        ...prev,
        shapes: [...(prev.shapes ?? []), shape],
      }));
    },

    updateShape: (id, patch, recordHistory = false) => {
      commitContent(
        (prev) => ({
          ...prev,
          shapes: (prev.shapes ?? []).map((sh) =>
            sh.id === id ? { ...sh, ...patch } : sh
          ),
        }),
        recordHistory
      );
    },

    deleteShape: (id) => {
      commitContent((prev) => ({
        ...prev,
        shapes: (prev.shapes ?? []).filter((sh) => sh.id !== id),
      }));
    },

    addBlankChapter: (x, y, title) => {
      const count = get().content.chapters.length;
      const chapter: ChapterFrame = {
        id: createId(),
        title: title?.trim() || `Section ${count + 1}`,
        color: CHAPTER_PALETTE[count % CHAPTER_PALETTE.length],
        x,
        y,
        width: 960,
        height: 760,
      };
      commitContent((prev) => ({
        ...prev,
        chapters: [...prev.chapters, chapter],
      }));
      return chapter;
    },

    updateChapter: (id, patch, recordHistory = false) => {
      commitContent(
        (prev) => ({
          ...prev,
          chapters: prev.chapters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        }),
        recordHistory
      );
    },

    setChapterCheatSheet: (chapterId, cheatSheet, minWidth) => {
      commitContent((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) =>
          c.id === chapterId
            ? {
                ...c,
                cheatSheet,
                width: minWidth ? Math.max(c.width, minWidth) : c.width,
              }
            : c
        ),
      }));
    },

    updateChapterCheatSheet: (chapterId, patch, recordHistory = false) => {
      commitContent(
        (prev) => ({
          ...prev,
          chapters: prev.chapters.map((c) =>
            c.id === chapterId && c.cheatSheet
              ? { ...c, cheatSheet: { ...c.cheatSheet, ...patch } }
              : c
          ),
        }),
        recordHistory
      );
    },

    moveChapterWithContents: (chapterId, dx, dy, recordHistory = false) => {
      commitContent((prev) => {
        const ch = prev.chapters.find((c) => c.id === chapterId);
        if (!ch) return prev;

        const frameMinX = ch.x;
        const frameMinY = ch.y;
        const frameMaxX = ch.x + ch.width;
        const frameMaxY = ch.y + ch.height;

        const isInside = (x: number, y: number) =>
          x >= frameMinX && x <= frameMaxX && y >= frameMinY && y <= frameMaxY;

        return {
          ...prev,
          chapters: prev.chapters.map((c) =>
            c.id === chapterId ? { ...c, x: c.x + dx, y: c.y + dy } : c
          ),
          pages: prev.pages.map((p) =>
            p.chapterId === chapterId ||
            isInside(p.x + p.width / 2, p.y + p.height / 2)
              ? { ...p, x: p.x + dx, y: p.y + dy }
              : p
          ),
          notes: prev.notes.map((n) =>
            isInside(n.x + n.width / 2, n.y + n.height / 2)
              ? { ...n, x: n.x + dx, y: n.y + dy }
              : n
          ),
          strokes: prev.strokes.map((s) => {
            const cx = (s.bbox.minX + s.bbox.maxX) / 2;
            const cy = (s.bbox.minY + s.bbox.maxY) / 2;
            if (!isInside(cx, cy)) return s;
            return {
              ...s,
              points: s.points.map(([px, py, pr]) => [px + dx, py + dy, pr]),
              bbox: {
                minX: s.bbox.minX + dx,
                minY: s.bbox.minY + dy,
                maxX: s.bbox.maxX + dx,
                maxY: s.bbox.maxY + dy,
              },
            };
          }),
          arrows: prev.arrows.map((a) => {
            const fromIn = isInside(a.from.x, a.from.y);
            const toIn = isInside(a.to.x, a.to.y);
            if (!fromIn && !toIn) return a;
            return {
              ...a,
              from: fromIn ? { x: a.from.x + dx, y: a.from.y + dy } : a.from,
              to: toIn ? { x: a.to.x + dx, y: a.to.y + dy } : a.to,
            };
          }),
          shapes: (prev.shapes ?? []).map((sh) => {
            const cx = sh.x + sh.width / 2;
            const cy = sh.y + sh.height / 2;
            if (!isInside(cx, cy)) return sh;
            return { ...sh, x: sh.x + dx, y: sh.y + dy };
          }),
        };
      }, recordHistory);
    },

    deleteChapter: (chapterId, removePages = false) => {
      commitContent((prev) => ({
        ...prev,
        chapters: prev.chapters.filter((c) => c.id !== chapterId),
        pages: removePages
          ? prev.pages.filter((p) => p.chapterId !== chapterId)
          : prev.pages.map((p) =>
              p.chapterId === chapterId ? { ...p, chapterId: undefined } : p
            ),
      }));
    },

    addPdfSpread: (pdfMeta, chapters, pages) => {
      commitContent((prev) => ({
        ...prev,
        pdfs: [...prev.pdfs, pdfMeta],
        chapters: [...prev.chapters, ...chapters],
        pages: [...prev.pages, ...pages],
      }));
    },

    pushHistorySnapshot: (snapshot) => {
      const state = get();
      const snap = snapshot ?? state.content;
      set({
        past: [...state.past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
      });
    },

    undo: () => {
      const state = get();
      if (state.past.length === 0 || !state.activeBoardId) return;
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const now = Date.now();
      set({
        content: previous,
        past: nextPast,
        future: [state.content, ...state.future.slice(0, MAX_HISTORY - 1)],
        updatedAt: now,
      });
      scheduleContentSave(state.activeBoardId, previous, (saveStatus) =>
        set({ saveStatus })
      );
      useAuthStore.getState().scheduleCloudPush({
        id: state.activeBoardId,
        title: state.title,
        camera: state.camera,
        createdAt: state.createdAt,
        updatedAt: now,
        isPublic: state.isPublic,
        shareToken: state.shareToken,
        content: previous,
      });
    },

    redo: () => {
      const state = get();
      if (state.future.length === 0 || !state.activeBoardId) return;
      const next = state.future[0];
      const nextFuture = state.future.slice(1);
      const now = Date.now();
      set({
        content: next,
        past: [...state.past, state.content],
        future: nextFuture,
        updatedAt: now,
      });
      scheduleContentSave(state.activeBoardId, next, (saveStatus) =>
        set({ saveStatus })
      );
      useAuthStore.getState().scheduleCloudPush({
        id: state.activeBoardId,
        title: state.title,
        camera: state.camera,
        createdAt: state.createdAt,
        updatedAt: now,
        isPublic: state.isPublic,
        shareToken: state.shareToken,
        content: next,
      });
    },
  };
});
