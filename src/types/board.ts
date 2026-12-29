export type ToolType =
  | 'select'
  | 'lasso'
  | 'pan'
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'note'
  | 'text'
  | 'arrow'
  | 'rect'
  | 'diamond'
  | 'ellipse'
  | 'line';

export type SelectionItem =
  | { type: 'shape'; id: string }
  | { type: 'arrow'; id: string }
  | { type: 'stroke'; id: string }
  | { type: 'note'; id: string };

export type ShapeKind = 'rect' | 'diamond' | 'ellipse' | 'line';

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** [worldX, worldY, pressure (0..1)] */
export type StrokePoint = [number, number, number];

export interface Stroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  size: number;
  points: StrokePoint[];
  bbox: BBox;
}

export interface CheatSheetFormulaItem {
  expression: string;
  meaning: string;
  example?: string;
}

export type CheatSheetBlock =
  | {
      id: string;
      kind: 'formula';
      title: string;
      items: CheatSheetFormulaItem[];
    }
  | {
      id: string;
      kind: 'table';
      title: string;
      headers: string[];
      rows: string[][];
    }
  | {
      id: string;
      kind: 'bullets';
      title: string;
      items: string[];
    }
  | {
      id: string;
      kind: 'callout';
      title: string;
      items: string[];
    };

export interface ChapterCheatSheet {
  subject: string;
  summary: string;
  blocks: CheatSheetBlock[];
  generatedAt: number;
  pageRangeLabel?: string;
  pinnedToMargin: boolean;
  collapsed?: boolean;
  marginX?: number;
  marginY?: number;
  marginWidth?: number;
}

export interface ChapterFrame {
  id: string;
  title: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
  pdfId?: string;
  pageStart?: number;
  pageEnd?: number;
  cheatSheet?: ChapterCheatSheet;
}

export interface PdfPageNode {
  id: string;
  pdfId: string;
  pageNumber: number;
  chapterId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextNote {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: string;
  /** 'sticky' = colored sticky note card; 'text' = clean borderless canvas text (Excalidraw T) */
  variant?: 'sticky' | 'text';
  fontSize?: number;
}

export interface ShapeNode {
  id: string;
  kind: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  fillColor: string;
  strokeWidth: number;
  label?: string;
  labelColor?: string;
}

export interface ArrowNode {
  id: string;
  from: Point;
  to: Point;
  color: string;
  strokeWidth: number;
  label?: string;
}

export interface PdfMeta {
  id: string;
  fileName: string;
  pageCount: number;
  addedAt: number;
}

export interface BoardContent {
  chapters: ChapterFrame[];
  pages: PdfPageNode[];
  strokes: Stroke[];
  notes: TextNote[];
  arrows: ArrowNode[];
  shapes?: ShapeNode[];
  pdfs: PdfMeta[];
}

export interface BoardMeta {
  id: string;
  title: string;
  camera: Camera;
  createdAt: number;
  updatedAt: number;
  isPublic?: boolean;
  shareToken?: string | null;
}

export interface BoardDocument extends BoardMeta {
  content: BoardContent;
}

export interface ChapterDraft {
  id: string;
  title: string;
  startPage: number;
  endPage: number;
  color: string;
}

export interface BoardExportBundle {
  version: 1;
  exportedAt: number;
  board: BoardDocument;
  pdfs: Array<{
    id: string;
    fileName: string;
    base64: string;
  }>;
}

export const EMPTY_BOARD_CONTENT: BoardContent = {
  chapters: [],
  pages: [],
  strokes: [],
  notes: [],
  arrows: [],
  shapes: [],
  pdfs: [],
};

export const SHAPE_FILL_COLORS = [
  'transparent',
  '#fef3c7', // soft amber
  '#e0f2fe', // soft sky
  '#d1fae5', // soft emerald
  '#ffe4e6', // soft rose
  '#ede9fe', // soft violet
  '#f5f5f4', // soft stone
];

export const CHAPTER_PALETTE = [
  '#3b624f', // forest green
  '#7aaf91', // sage mint
  '#c2853e', // warm ochre
  '#4f7ea8', // slate blue
  '#8c6aa8', // muted plum
  '#c4636e', // dusty rose
  '#3e8787', // deep teal
  '#6a7f4e', // olive moss
];

export const PEN_COLORS = [
  '#192821', // deep pine ink
  '#3b624f', // forest green
  '#2563eb', // royal blue
  '#c83e37', // crimson red
  '#7c3aed', // violet
  '#d97706', // amber ink
];

export const HIGHLIGHTER_COLORS = [
  '#fde047', // yellow
  '#86efac', // mint
  '#93c5fd', // sky
  '#f9a8d4', // pink
  '#fdba74', // peach
];

export const NOTE_COLORS = [
  '#fef9c3', // warm yellow
  '#e0f2fe', // sky
  '#dcfce7', // mint
  '#fce7f3', // blush
  '#f3e8ff', // lavender
  '#ffffff', // clean white
];
