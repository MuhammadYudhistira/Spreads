import Dexie, { type Table } from 'dexie';
import {
  EMPTY_BOARD_CONTENT,
  type BoardContent,
  type BoardDocument,
  type BoardExportBundle,
  type BoardMeta,
} from '../types/board';
import { createId } from '../utils/geometry';
import type { StorageRepository } from './repository';

interface BoardContentRow {
  boardId: string;
  content: BoardContent;
}

interface PdfBlobRow {
  id: string;
  boardId: string;
  fileName: string;
  data: ArrayBuffer;
  createdAt: number;
}

interface PdfThumbnailRow {
  key: string; // `${pdfId}:${pageNumber}`
  pdfId: string;
  pageNumber: number;
  blob: Blob;
}

class SpreadsDexieDB extends Dexie {
  boards!: Table<BoardMeta, string>;
  boardContents!: Table<BoardContentRow, string>;
  pdfBlobs!: Table<PdfBlobRow, string>;
  pdfThumbnails!: Table<PdfThumbnailRow, string>;

  constructor() {
    super('SpreadsDB');
    this.version(1).stores({
      boards: 'id, updatedAt',
      boardContents: 'boardId',
      pdfBlobs: 'id, boardId',
    });
    this.version(2).stores({
      boards: 'id, updatedAt',
      boardContents: 'boardId',
      pdfBlobs: 'id, boardId',
      pdfThumbnails: 'key, pdfId',
    });
  }
}

const db = new SpreadsDexieDB();

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(''));
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export class IndexedDbRepository implements StorageRepository {
  async listBoards(): Promise<BoardMeta[]> {
    return db.boards.orderBy('updatedAt').reverse().toArray();
  }

  async listBoardsWithContent(): Promise<BoardDocument[]> {
    const metas = await db.boards.orderBy('updatedAt').reverse().toArray();
    const contents = await db.boardContents.toArray();
    const contentMap = new Map(contents.map((c) => [c.boardId, c.content]));
    return metas.map((meta) => {
      const raw = contentMap.get(meta.id);
      return {
        ...meta,
        content: {
          ...structuredClone(EMPTY_BOARD_CONTENT),
          ...(raw ?? {}),
          shapes: raw?.shapes ?? [],
        },
      };
    });
  }

  async loadBoard(boardId: string): Promise<BoardDocument | null> {
    const meta = await db.boards.get(boardId);
    if (!meta) return null;
    const contentRow = await db.boardContents.get(boardId);
    return {
      ...meta,
      content: {
        ...structuredClone(EMPTY_BOARD_CONTENT),
        ...(contentRow?.content ?? {}),
        shapes: contentRow?.content?.shapes ?? [],
      },
    };
  }

  async createBoard(title: string): Promise<BoardDocument> {
    const now = Date.now();
    const doc: BoardDocument = {
      id: createId(),
      title: title.trim() || 'Untitled Spread',
      camera: { x: 120, y: 120, zoom: 0.85 },
      createdAt: now,
      updatedAt: now,
      content: structuredClone(EMPTY_BOARD_CONTENT),
    };

    const { content, ...meta } = doc;
    await db.transaction('rw', db.boards, db.boardContents, async () => {
      await db.boards.put(meta);
      await db.boardContents.put({ boardId: doc.id, content });
    });

    return doc;
  }

  async saveBoardMeta(meta: BoardMeta): Promise<void> {
    await db.boards.put({
      ...meta,
      updatedAt: meta.updatedAt || Date.now(),
    });
  }

  async saveBoardCamera(boardId: string, camera: BoardMeta['camera']): Promise<void> {
    // Save camera position locally without bumping updatedAt (panning/zooming is not a content edit)
    await db.boards.update(boardId, { camera });
  }

  async saveBoardContent(boardId: string, content: BoardContent): Promise<void> {
    const now = Date.now();
    await db.transaction('rw', db.boards, db.boardContents, async () => {
      await db.boardContents.put({ boardId, content });
      await db.boards.update(boardId, { updatedAt: now });
    });
  }

  async upsertBoardDocument(doc: BoardDocument): Promise<void> {
    const { content, ...meta } = doc;
    await db.transaction('rw', db.boards, db.boardContents, async () => {
      await db.boards.put(meta);
      await db.boardContents.put({
        boardId: doc.id,
        content: {
          ...structuredClone(EMPTY_BOARD_CONTENT),
          ...content,
          shapes: content.shapes ?? [],
        },
      });
    });
  }

  async deleteBoard(boardId: string): Promise<void> {
    await db.transaction(
      'rw',
      db.boards,
      db.boardContents,
      db.pdfBlobs,
      db.pdfThumbnails,
      async () => {
        const pdfIds = await db.pdfBlobs
          .where('boardId')
          .equals(boardId)
          .primaryKeys();
        await db.boards.delete(boardId);
        await db.boardContents.delete(boardId);
        await db.pdfBlobs.where('boardId').equals(boardId).delete();
        if (pdfIds.length > 0) {
          await db.pdfThumbnails.where('pdfId').anyOf(pdfIds).delete();
        }
      }
    );
  }

  async savePdfBlob(
    pdfId: string,
    boardId: string,
    fileName: string,
    data: ArrayBuffer
  ): Promise<void> {
    await db.pdfBlobs.put({
      id: pdfId,
      boardId,
      fileName,
      data,
      createdAt: Date.now(),
    });
  }

  async getPdfBlob(pdfId: string): Promise<ArrayBuffer | null> {
    const row = await db.pdfBlobs.get(pdfId);
    return row ? row.data : null;
  }

  async deletePdfBlobsForBoard(boardId: string): Promise<void> {
    const pdfIds = await db.pdfBlobs
      .where('boardId')
      .equals(boardId)
      .primaryKeys();
    await db.pdfBlobs.where('boardId').equals(boardId).delete();
    if (pdfIds.length > 0) {
      await db.pdfThumbnails.where('pdfId').anyOf(pdfIds).delete();
    }
  }

  async savePageThumbnail(
    pdfId: string,
    pageNumber: number,
    blob: Blob
  ): Promise<void> {
    await db.pdfThumbnails.put({
      key: `${pdfId}:${pageNumber}`,
      pdfId,
      pageNumber,
      blob,
    });
  }

  async getPageThumbnail(
    pdfId: string,
    pageNumber: number
  ): Promise<Blob | null> {
    const row = await db.pdfThumbnails.get(`${pdfId}:${pageNumber}`);
    return row ? row.blob : null;
  }

  async exportBoardBundle(boardId: string): Promise<BoardExportBundle> {
    const board = await this.loadBoard(boardId);
    if (!board) throw new Error('Board not found');
    const blobs = await db.pdfBlobs.where('boardId').equals(boardId).toArray();

    return {
      version: 1,
      exportedAt: Date.now(),
      board,
      pdfs: blobs.map((b) => ({
        id: b.id,
        fileName: b.fileName,
        base64: arrayBufferToBase64(b.data),
      })),
    };
  }

  async importBoardBundle(bundle: BoardExportBundle): Promise<BoardDocument> {
    const now = Date.now();
    const newBoardId = createId();

    // Remap PDF IDs so importing the same backup twice never collides
    const pdfIdMap = new Map<string, string>();
    for (const pdf of bundle.pdfs) {
      pdfIdMap.set(pdf.id, createId());
    }

    const remappedContent: BoardContent = {
      chapters: bundle.board.content.chapters.map((c) => ({
        ...c,
        pdfId: c.pdfId ? pdfIdMap.get(c.pdfId) ?? c.pdfId : undefined,
      })),
      pages: bundle.board.content.pages.map((p) => ({
        ...p,
        pdfId: pdfIdMap.get(p.pdfId) ?? p.pdfId,
      })),
      strokes: bundle.board.content.strokes,
      notes: bundle.board.content.notes,
      arrows: bundle.board.content.arrows,
      shapes: bundle.board.content.shapes ?? [],
      pdfs: bundle.board.content.pdfs.map((p) => ({
        ...p,
        id: pdfIdMap.get(p.id) ?? p.id,
      })),
    };

    const doc: BoardDocument = {
      id: newBoardId,
      title: `${bundle.board.title} (Imported)`,
      camera: bundle.board.camera ?? { x: 120, y: 120, zoom: 0.85 },
      createdAt: now,
      updatedAt: now,
      content: remappedContent,
    };

    const { content, ...meta } = doc;
    await db.transaction(
      'rw',
      db.boards,
      db.boardContents,
      db.pdfBlobs,
      async () => {
        await db.boards.put(meta);
        await db.boardContents.put({ boardId: newBoardId, content });
        for (const pdf of bundle.pdfs) {
          const mappedId = pdfIdMap.get(pdf.id)!;
          await db.pdfBlobs.put({
            id: mappedId,
            boardId: newBoardId,
            fileName: pdf.fileName,
            data: base64ToArrayBuffer(pdf.base64),
            createdAt: now,
          });
        }
      }
    );

    return doc;
  }

  async clearAllData(): Promise<void> {
    await db.transaction(
      'rw',
      db.boards,
      db.boardContents,
      db.pdfBlobs,
      db.pdfThumbnails,
      async () => {
        await db.boards.clear();
        await db.boardContents.clear();
        await db.pdfBlobs.clear();
        await db.pdfThumbnails.clear();
      }
    );
  }
}

export const storageRepo: StorageRepository = new IndexedDbRepository();
