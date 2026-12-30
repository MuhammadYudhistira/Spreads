import type {
  BoardContent,
  BoardDocument,
  BoardExportBundle,
  BoardMeta,
} from '../types/board';

/**
 * Storage boundary designed for local-first persistence (IndexedDB) today
 * and drop-in cloud sync (e.g. Supabase Postgres + Storage) in v2.
 */
export interface StorageRepository {
  listBoards(): Promise<BoardMeta[]>;
  listBoardsWithContent(): Promise<BoardDocument[]>;
  loadBoard(boardId: string): Promise<BoardDocument | null>;
  createBoard(title: string): Promise<BoardDocument>;
  saveBoardMeta(meta: BoardMeta): Promise<void>;
  saveBoardCamera(boardId: string, camera: BoardMeta['camera']): Promise<void>;
  saveBoardContent(boardId: string, content: BoardContent): Promise<void>;
  upsertBoardDocument(doc: BoardDocument): Promise<void>;
  deleteBoard(boardId: string): Promise<void>;

  savePdfBlob(
    pdfId: string,
    boardId: string,
    fileName: string,
    data: ArrayBuffer
  ): Promise<void>;
  getPdfBlob(pdfId: string): Promise<ArrayBuffer | null>;
  deletePdfBlobsForBoard(boardId: string): Promise<void>;

  savePageThumbnail(
    pdfId: string,
    pageNumber: number,
    blob: Blob
  ): Promise<void>;
  getPageThumbnail(pdfId: string, pageNumber: number): Promise<Blob | null>;

  exportBoardBundle(boardId: string): Promise<BoardExportBundle>;
  importBoardBundle(bundle: BoardExportBundle): Promise<BoardDocument>;
  clearAllData(): Promise<void>;
}
