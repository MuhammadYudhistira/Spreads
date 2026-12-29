import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  GripVertical,
  Maximize2,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useBoardStore } from '../store/boardStore';
import {
  arrowHitsPoint,
  computePointsBBox,
  createId,
  getShapeBBox,
  pointInPolygon,
  rectsIntersect,
  screenToWorld,
  shapeHitsPoint,
  strokeHitsPoint,
} from '../utils/geometry';
import {
  drawActiveStroke,
  drawArrow,
  drawDotGrid,
  drawLassoPolygon,
  drawMarqueeBox,
  drawSelectionOverlay,
  drawShape,
  drawStroke,
  getSelectionGroupBBox,
} from '../canvas/strokeRenderer';
import {
  getCachedPageCanvas,
  getPdfLoadStatus,
  quantizeRenderScale,
  syncVisiblePagesForRender,
  type VisiblePageRequest,
} from '../pdf/pdfService';
import type {
  BBox,
  ChapterFrame,
  Point,
  SelectionItem,
  ShapeKind,
  StrokePoint,
} from '../types/board';
import { StickyNoteCard } from './StickyNoteCard';
import { CanvasCheatSheetCard } from './CanvasCheatSheetCard';
import { StudioDialog } from './StudioDialog';
import { SpreadsLogo } from './SpreadsLogo';
import { computeCheatSheetMarginPlacement } from '../ai/summarizeService';

interface WhiteboardCanvasProps {
  onViewportSizeChange?: (size: { width: number; height: number }) => void;
  onRequestPdfImport?: () => void;
  onSummarizeChapter?: (chapter: ChapterFrame) => void;
  onOpenCheatSheet?: (chapter: ChapterFrame) => void;
}

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({
  onViewportSizeChange,
  onRequestPdfImport,
  onSummarizeChapter,
  onOpenCheatSheet,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const camera = useBoardStore((s) => s.camera);
  const content = useBoardStore((s) => s.content);
  const tool = useBoardStore((s) => s.tool);
  const view = useBoardStore((s) => s.view);
  const reviewMode = useBoardStore((s) => s.reviewMode);
  const selectedItems = useBoardStore((s) => s.selectedItems);
  const isReadOnly = view === 'shared' || reviewMode;
  const penColor = useBoardStore((s) => s.penColor);
  const penSize = useBoardStore((s) => s.penSize);
  const highlighterColor = useBoardStore((s) => s.highlighterColor);
  const highlighterSize = useBoardStore((s) => s.highlighterSize);
  const arrowColor = useBoardStore((s) => s.arrowColor);
  const shapeColor = useBoardStore((s) => s.shapeColor);
  const shapeFillColor = useBoardStore((s) => s.shapeFillColor);
  const shapeStrokeWidth = useBoardStore((s) => s.shapeStrokeWidth);
  const stylusOnlyDraw = useBoardStore((s) => s.stylusOnlyDraw);

  const setCamera = useBoardStore((s) => s.setCamera);
  const panBy = useBoardStore((s) => s.panBy);
  const zoomAt = useBoardStore((s) => s.zoomAt);
  const setTool = useBoardStore((s) => s.setTool);
  const setSelectedItems = useBoardStore((s) => s.setSelectedItems);
  const clearSelection = useBoardStore((s) => s.clearSelection);
  const deleteSelectedItems = useBoardStore((s) => s.deleteSelectedItems);
  const duplicateSelectedItems = useBoardStore((s) => s.duplicateSelectedItems);
  const moveSelectedItemsBy = useBoardStore((s) => s.moveSelectedItemsBy);
  const addStroke = useBoardStore((s) => s.addStroke);
  const eraseItems = useBoardStore((s) => s.eraseItems);
  const addNote = useBoardStore((s) => s.addNote);
  const addArrow = useBoardStore((s) => s.addArrow);
  const updateArrow = useBoardStore((s) => s.updateArrow);
  const addShape = useBoardStore((s) => s.addShape);
  const updateShape = useBoardStore((s) => s.updateShape);
  const updateChapter = useBoardStore((s) => s.updateChapter);
  const updateChapterCheatSheet = useBoardStore((s) => s.updateChapterCheatSheet);
  const moveChapterWithContents = useBoardStore((s) => s.moveChapterWithContents);
  const deleteChapter = useBoardStore((s) => s.deleteChapter);
  const pushHistorySnapshot = useBoardStore((s) => s.pushHistorySnapshot);
  const undo = useBoardStore((s) => s.undo);
  const redo = useBoardStore((s) => s.redo);
  const fitAllContent = useBoardStore((s) => s.fitAllContent);

  const [viewport, setViewport] = useState({ width: 1200, height: 800 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [zoomKeyPressed, setZoomKeyPressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isScrubZooming, setIsScrubZooming] = useState(false);
  const [newlyCreatedNoteId, setNewlyCreatedNoteId] = useState<string | null>(null);
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);
  const [editingShapeLabelId, setEditingShapeLabelId] = useState<string | null>(null);
  const [chapterToDelete, setChapterToDelete] = useState<ChapterFrame | null>(null);

  // Ephemeral interaction refs (avoid React re-renders on every 120Hz stylus event)
  const activeStrokeRef = useRef<{
    pointerId: number;
    tool: 'pen' | 'highlighter';
    color: string;
    size: number;
    points: StrokePoint[];
  } | null>(null);

  const activeArrowRef = useRef<{
    pointerId: number;
    from: Point;
    to: Point;
  } | null>(null);

  const activeShapeRef = useRef<{
    pointerId: number;
    kind: ShapeKind;
    startX: number;
    startY: number;
    width: number;
    height: number;
  } | null>(null);

  const activeEraserRef = useRef<{
    pointerId: number;
    erasedStrokeIds: Set<string>;
    erasedArrowIds: Set<string>;
    erasedShapeIds: Set<string>;
    cursor: Point | null;
  } | null>(null);

  const panDragRef = useRef<{
    pointerId: number;
    lastX: number;
    lastY: number;
  } | null>(null);

  const zoomDragRef = useRef<{
    pointerId: number;
    anchorX: number;
    anchorY: number;
    lastX: number;
    lastY: number;
  } | null>(null);

  const lastPointerScreenRef = useRef<Point | null>(null);
  const brushCursorRef = useRef<HTMLDivElement | null>(null);

  const updateBrushCursorPosition = (screenPt: Point, visible: boolean) => {
    const el = brushCursorRef.current;
    if (!el) return;
    if (!visible) {
      el.style.opacity = '0';
      return;
    }
    el.style.transform = `translate3d(${screenPt.x}px, ${screenPt.y}px, 0)`;
    el.style.opacity = '1';
  };

  // Multi-touch pinch-zoom & two-finger pan state
  const touchPointsRef = useRef<Map<number, Point>>(new Map());
  const lastPinchRef = useRef<{ dist: number; midX: number; midY: number } | null>(
    null
  );

  // Dragging or resizing selected item(s) in Select mode
  const selectionDragRef = useRef<{
    pointerId: number;
    kind: 'group-move' | 'single-handle';
    targetType?: 'shape' | 'arrow';
    id?: string;
    mode: 'move' | 'nw' | 'ne' | 'se' | 'sw' | 'start' | 'end';
    lastWorldX: number;
    lastWorldY: number;
    startWorldX: number;
    startWorldY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  // Marquee / Box-select rectangle drag on empty canvas in Select mode
  const marqueeRef = useRef<{
    pointerId: number;
    start: Point;
    end: Point;
  } | null>(null);

  // Freeform Lasso polygon drag in Lasso mode (S)
  const lassoRef = useRef<{
    pointerId: number;
    points: Point[];
  } | null>(null);

  // Chapter dragging / resizing
  const chapterDragRef = useRef<{
    chapterId: string;
    mode: 'move' | 'resize';
    lastScreenX: number;
    lastScreenY: number;
    origW: number;
    origH: number;
    startScreenX: number;
    startScreenY: number;
  } | null>(null);

  const rafPendingRef = useRef(false);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const scheduleDrawRef = useRef<() => void>(() => {});

  // Track container size cleanly
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      const next = { width: Math.max(1, rect.width), height: Math.max(1, rect.height) };
      setViewport(next);
      onViewportSizeChange?.(next);
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onViewportSizeChange]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.code === 'Space' && !isEditingText) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      if (
        e.key.toLowerCase() === 'z' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !isEditingText
      ) {
        e.preventDefault();
        setZoomKeyPressed(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isEditingText) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !isEditingText) {
        e.preventDefault();
        redo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === '0' && !isEditingText) {
        e.preventDefault();
        fitAllContent(viewport.width, viewport.height);
        return;
      }

      if (
        !isEditingText &&
        !e.altKey &&
        (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd')
      ) {
        e.preventDefault();
        const anchor = lastPointerScreenRef.current ?? {
          x: viewport.width / 2,
          y: viewport.height / 2,
        };
        zoomAt(anchor.x, anchor.y, 1.22);
        return;
      }

      if (
        !isEditingText &&
        !e.altKey &&
        (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract')
      ) {
        e.preventDefault();
        const anchor = lastPointerScreenRef.current ?? {
          x: viewport.width / 2,
          y: viewport.height / 2,
        };
        zoomAt(anchor.x, anchor.y, 1 / 1.22);
        return;
      }

      if (
        !isEditingText &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key === '1'
      ) {
        e.preventDefault();
        const anchor = lastPointerScreenRef.current ?? {
          x: viewport.width / 2,
          y: viewport.height / 2,
        };
        const currentZoom = useBoardStore.getState().camera.zoom;
        if (currentZoom > 0) {
          zoomAt(anchor.x, anchor.y, 1 / currentZoom);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && !isEditingText) {
        if (useBoardStore.getState().selectedItems.length > 0) {
          e.preventDefault();
          duplicateSelectedItems();
        }
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && !isEditingText) {
        if (useBoardStore.getState().selectedItems.length > 0) {
          e.preventDefault();
          deleteSelectedItems();
        }
        return;
      }

      if (e.key === 'Escape' && !isEditingText) {
        clearSelection();
        setEditingShapeLabelId(null);
        return;
      }

      if (isEditingText || e.ctrlKey || e.metaKey || e.altKey) return;
      if (useBoardStore.getState().view === 'shared') return;

      switch (e.key.toLowerCase()) {
        case 'v':
          setTool('select');
          break;
        case 's':
          setTool('lasso');
          break;
        case 'h':
          setTool('pan');
          break;
        case 'r':
          setTool('rect');
          break;
        case 'd':
          setTool('diamond');
          break;
        case 'o':
          setTool('ellipse');
          break;
        case 'a':
          setTool('arrow');
          break;
        case 'l':
          setTool('line');
          break;
        case 'p':
          setTool('pen');
          break;
        case 'm':
          setTool('highlighter');
          break;
        case 't':
          setTool('text');
          break;
        case 'n':
          setTool('note');
          break;
        case 'e':
          setTool('eraser');
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
      if (e.key.toLowerCase() === 'z') {
        setZoomKeyPressed(false);
      }
    };

    const onWindowBlur = () => {
      setSpacePressed(false);
      setZoomKeyPressed(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [
    clearSelection,
    deleteSelectedItems,
    duplicateSelectedItems,
    fitAllContent,
    redo,
    setTool,
    undo,
    viewport.height,
    viewport.width,
    zoomAt,
  ]);

  // Non-passive wheel zoom/pan handler
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      // Ctrl/Meta+wheel (trackpad pinch) or normal mouse wheel zooms smoothly around pointer
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) < 2) {
        const delta = -e.deltaY;
        const factor = Math.exp(delta * (e.ctrlKey ? 0.008 : 0.0014));
        zoomAt(sx, sy, factor);
      } else {
        // Horizontal + vertical two-finger trackpad scroll pans smoothly
        panBy(-e.deltaX, -e.deltaY);
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [panBy, zoomAt]);

  // Main Canvas Draw Function (always reads latest Zustand state to prevent stale frames)
  const drawScene = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const latest = useBoardStore.getState();
    const cam = latest.camera;
    const boardContent = latest.content;
    const vp = viewportRef.current;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.floor(vp.width * dpr);
    const targetH = Math.floor(vp.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vp.width, vp.height);

    // 1. Subtle dot grid in screen space
    drawDotGrid(ctx, vp.width, vp.height, cam);

    // Compute visible world bounding box (tighter padding avoids rendering off-screen pages)
    const padWorld = 90 / cam.zoom;
    const viewBox: BBox = {
      minX: -cam.x / cam.zoom - padWorld,
      minY: -cam.y / cam.zoom - padWorld,
      maxX: (vp.width - cam.x) / cam.zoom + padWorld,
      maxY: (vp.height - cam.y) / cam.zoom + padWorld,
    };
    const viewCenterX = (vp.width * 0.5 - cam.x) / cam.zoom;
    const viewCenterY = (vp.height * 0.5 - cam.y) / cam.zoom;

    ctx.save();
    ctx.translate(cam.x, cam.y);
    ctx.scale(cam.zoom, cam.zoom);

    // 2. Chapter Frames (architectural drafting sheets with left spine accent)
    for (const ch of boardContent.chapters) {
      const box: BBox = {
        minX: ch.x,
        minY: ch.y,
        maxX: ch.x + ch.width,
        maxY: ch.y + ch.height,
      };
      if (!rectsIntersect(box, viewBox)) continue;

      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
      ctx.strokeStyle = '#d8e0da';
      ctx.lineWidth = Math.max(1, 1.25 / cam.zoom);

      ctx.beginPath();
      ctx.roundRect(ch.x, ch.y, ch.width, ch.height, 8);
      ctx.fill();
      ctx.stroke();

      // Colored book-spine bar along left edge of the chapter sheet
      ctx.fillStyle = ch.color;
      ctx.beginPath();
      ctx.roundRect(ch.x, ch.y, Math.max(4, 4 / cam.zoom), ch.height, [8, 0, 0, 8]);
      ctx.fill();

      // Subtle vertical drafting rule separating PDF pages from margin note space
      const chPages = boardContent.pages.filter((p) => p.chapterId === ch.id);
      if (chPages.length > 0) {
        let rightmostPage = -Infinity;
        for (const p of chPages) {
          if (p.x + p.width > rightmostPage) rightmostPage = p.x + p.width;
        }
        const dividerX = rightmostPage + 32;
        if (ch.x + ch.width - dividerX > 140) {
          ctx.beginPath();
          ctx.setLineDash([5, 6]);
          ctx.strokeStyle = '#c8d4cc';
          ctx.lineWidth = Math.max(1, 1 / cam.zoom);
          ctx.moveTo(dividerX, ch.y + 62);
          ctx.lineTo(dividerX, ch.y + ch.height - 28);
          ctx.stroke();
          ctx.setLineDash([]);

          if (cam.zoom > 0.28) {
            ctx.fillStyle = '#6c7e74';
            ctx.font = '500 12px "Plus Jakarta Sans", sans-serif';
            ctx.fillText('Margin notes', dividerX + 20, ch.y + 84);
          }
        }
      }
      ctx.restore();
    }

    // 3. Lazy-Rendered PDF Pages (Priority-Queued, Progressive 2-Stage + Persistent Thumbnails)
    const renderScale = quantizeRenderScale(cam.zoom, dpr);
    const visiblePageRequests: VisiblePageRequest[] = [];

    for (const page of boardContent.pages) {
      const box: BBox = {
        minX: page.x,
        minY: page.y,
        maxX: page.x + page.width,
        maxY: page.y + page.height,
      };
      if (!rectsIntersect(box, viewBox)) continue;

      // Crisp paper shadow + card
      ctx.save();
      ctx.shadowColor = 'rgba(25, 40, 33, 0.08)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(page.x, page.y, page.width, page.height);
      ctx.restore();

      const cached = getCachedPageCanvas(page.pdfId, page.pageNumber, renderScale);
      if (cached) {
        ctx.drawImage(cached, page.x, page.y, page.width, page.height);
      } else {
        const pdfStatus = getPdfLoadStatus(page.pdfId);
        // Lightweight placeholder skeleton while rendering or clear recovery message if missing
        ctx.save();
        ctx.fillStyle = '#f3f4f0';
        ctx.fillRect(page.x + 28, page.y + 36, page.width - 56, 22);
        ctx.fillRect(page.x + 28, page.y + 74, (page.width - 56) * 0.78, 14);
        ctx.fillRect(page.x + 28, page.y + 100, (page.width - 56) * 0.9, 14);

        let heading = `Loading page ${page.pageNumber}...`;
        let detail: string | null = null;
        let headingColor = '#83948b';

        if (pdfStatus === 'downloading') {
          heading = `Downloading PDF for page ${page.pageNumber}...`;
          detail = 'Fetching textbook from cloud storage (cached after first open).';
        } else if (pdfStatus === 'missing_auth') {
          heading = 'Sign in to load this PDF';
          detail = 'Go back to Desks and sign in, or click Relink in Open books.';
          headingColor = '#92400e';
        } else if (pdfStatus === 'offline') {
          heading = 'PDF not cached offline';
          detail = 'Reconnect to internet to download, or click Relink in Open books.';
          headingColor = '#92400e';
        } else if (pdfStatus === 'missing_cloud' || pdfStatus === 'error') {
          heading = 'PDF file not found on this device';
          detail = 'Click Relink next to this book in the left sidebar (Open books).';
          headingColor = '#92400e';
        }

        ctx.fillStyle = headingColor;
        ctx.font = '600 13.5px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(heading, page.x + 28, page.y + 148);
        if (detail) {
          ctx.fillStyle = '#6c7e74';
          ctx.font = '400 12px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(detail, page.x + 28, page.y + 170);
        }
        ctx.restore();
      }

      const cx = page.x + page.width * 0.5;
      const cy = page.y + page.height * 0.5;
      visiblePageRequests.push({
        pdfId: page.pdfId,
        pageNumber: page.pageNumber,
        worldWidth: page.width,
        targetScale: renderScale,
        distanceToCenter: Math.hypot(cx - viewCenterX, cy - viewCenterY),
      });

      // Subtle paper border + page number folio
      ctx.save();
      ctx.strokeStyle = 'rgba(25, 40, 33, 0.14)';
      ctx.lineWidth = Math.max(0.75, 1 / cam.zoom);
      ctx.strokeRect(page.x, page.y, page.width, page.height);

      if (cam.zoom > 0.22) {
        ctx.fillStyle = '#576a60';
        ctx.font = '500 11.5px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`p. ${page.pageNumber}`, page.x + 4, page.y + page.height + 17);
      }
      ctx.restore();
    }

    // Update the priority PDF render queue (drops off-screen jobs, renders center pages first!)
    syncVisiblePagesForRender(visiblePageRequests, () => {
      scheduleDrawRef.current();
    });

    // 4. Excalidraw-style Shapes (drawn under pen strokes so you can write inside boxes/circles)
    const erasedShapes = activeEraserRef.current?.erasedShapeIds;
    for (const shape of boardContent.shapes ?? []) {
      if (erasedShapes?.has(shape.id)) continue;
      if (!rectsIntersect(getShapeBBox(shape), viewBox)) continue;
      drawShape(ctx, shape);
    }

    // 5. Saved Strokes (viewport culled; highlighters first so pen ink stays crisp on top)
    const erasedSet = activeEraserRef.current?.erasedStrokeIds;
    for (const stroke of boardContent.strokes) {
      if (stroke.tool !== 'highlighter') continue;
      if (erasedSet?.has(stroke.id)) continue;
      if (!rectsIntersect(stroke.bbox, viewBox)) continue;
      drawStroke(ctx, stroke);
    }
    for (const stroke of boardContent.strokes) {
      if (stroke.tool !== 'pen') continue;
      if (erasedSet?.has(stroke.id)) continue;
      if (!rectsIntersect(stroke.bbox, viewBox)) continue;
      drawStroke(ctx, stroke);
    }

    // 6. Committed Arrows
    const erasedArrows = activeEraserRef.current?.erasedArrowIds;
    for (const arrow of boardContent.arrows) {
      if (erasedArrows?.has(arrow.id)) continue;
      drawArrow(ctx, arrow);
    }

    // 7. Selection Bounding Box & Resize Handles
    if (latest.selectedItems.length > 0) {
      drawSelectionOverlay(
        ctx,
        latest.selectedItems,
        boardContent,
        cam.zoom
      );
    }

    ctx.restore();
  }, []);

  // Ultra-fast Live Overlay Draw (only draws the active stroke / shape / arrow / eraser cursor in <0.3ms)
  const drawLiveLayer = useCallback(() => {
    const liveCanvas = liveCanvasRef.current;
    if (!liveCanvas) return;
    const ctx = liveCanvas.getContext('2d');
    if (!ctx) return;

    const latest = useBoardStore.getState();
    const cam = latest.camera;
    const currentArrowColor = latest.arrowColor;
    const vp = viewportRef.current;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.floor(vp.width * dpr);
    const targetH = Math.floor(vp.height * dpr);
    if (liveCanvas.width !== targetW || liveCanvas.height !== targetH) {
      liveCanvas.width = targetW;
      liveCanvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vp.width, vp.height);

    const hasLive =
      activeStrokeRef.current ||
      activeShapeRef.current ||
      activeArrowRef.current ||
      marqueeRef.current ||
      lassoRef.current ||
      activeEraserRef.current?.cursor;
    if (!hasLive) return;

    ctx.save();
    ctx.translate(cam.x, cam.y);
    ctx.scale(cam.zoom, cam.zoom);

    if (marqueeRef.current) {
      drawMarqueeBox(ctx, marqueeRef.current.start, marqueeRef.current.end, cam.zoom);
    }

    if (lassoRef.current) {
      drawLassoPolygon(ctx, lassoRef.current.points, cam.zoom);
    }

    if (activeShapeRef.current) {
      const sh = activeShapeRef.current;
      drawShape(
        ctx,
        {
          kind: sh.kind,
          x: sh.startX,
          y: sh.startY,
          width: sh.width,
          height: sh.height,
          color: latest.shapeColor,
          fillColor: latest.shapeFillColor,
          strokeWidth: latest.shapeStrokeWidth,
        },
        false
      );
    }

    if (activeStrokeRef.current) {
      const s = activeStrokeRef.current;
      drawActiveStroke(ctx, s.points, s.tool, s.color, s.size);
    }

    if (activeArrowRef.current) {
      drawArrow(
        ctx,
        {
          from: activeArrowRef.current.from,
          to: activeArrowRef.current.to,
          color: currentArrowColor,
          strokeWidth: 3,
        },
        true
      );
    }

    if (activeEraserRef.current?.cursor) {
      const c = activeEraserRef.current.cursor;
      const radius = 16 / cam.zoom;
      ctx.save();
      ctx.beginPath();
      ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
      ctx.lineWidth = 1.5 / cam.zoom;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, []);

  const scheduleDraw = useCallback(() => {
    if (rafPendingRef.current) return;
    rafPendingRef.current = true;
    requestAnimationFrame(() => {
      rafPendingRef.current = false;
      drawScene();
      drawLiveLayer();
    });
  }, [drawLiveLayer, drawScene]);

  scheduleDrawRef.current = scheduleDraw;

  useEffect(() => {
    scheduleDraw();
  }, [scheduleDraw, camera, content, viewport, arrowColor, selectedItems]);

  // Helper: get local pointer coordinates relative to canvas container
  const getLocalScreenPoint = (e: React.PointerEvent): Point => {
    const rect = containerRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const runEraserAt = (worldPt: Point) => {
    const eraser = activeEraserRef.current;
    if (!eraser) return;
    eraser.cursor = worldPt;
    const radius = 16 / camera.zoom;

    let hitNew = false;
    for (const s of content.strokes) {
      if (eraser.erasedStrokeIds.has(s.id)) continue;
      if (strokeHitsPoint(s, worldPt.x, worldPt.y, radius)) {
        eraser.erasedStrokeIds.add(s.id);
        hitNew = true;
      }
    }
    for (const a of content.arrows) {
      if (eraser.erasedArrowIds.has(a.id)) continue;
      if (arrowHitsPoint(a, worldPt.x, worldPt.y, radius)) {
        eraser.erasedArrowIds.add(a.id);
        hitNew = true;
      }
    }
    for (const sh of content.shapes ?? []) {
      if (eraser.erasedShapeIds.has(sh.id)) continue;
      if (shapeHitsPoint(sh, worldPt.x, worldPt.y, radius)) {
        eraser.erasedShapeIds.add(sh.id);
        hitNew = true;
      }
    }
    if (hitNew) {
      scheduleDraw();
    } else if (eraser.cursor) {
      drawLiveLayer();
    }
  };

  // Hit-testing helper for Select mode (V)
  const hitTestSelectableAt = (
    worldPt: Point
  ): {
    type: 'shape' | 'arrow' | 'stroke';
    id: string;
    handle?: 'nw' | 'ne' | 'se' | 'sw' | 'start' | 'end';
  } | null => {
    const shapes = content.shapes ?? [];
    const arrows = content.arrows;
    const strokes = content.strokes;
    const handleTol = 12 / camera.zoom;

    // 1. Check resize / endpoint handles when exactly 1 shape or arrow is selected
    if (selectedItems.length === 1) {
      const only = selectedItems[0];
      if (only.type === 'arrow') {
        const a = arrows.find((item) => item.id === only.id);
        if (a) {
          if (Math.hypot(worldPt.x - a.from.x, worldPt.y - a.from.y) <= handleTol) {
            return { type: 'arrow', id: a.id, handle: 'start' };
          }
          if (Math.hypot(worldPt.x - a.to.x, worldPt.y - a.to.y) <= handleTol) {
            return { type: 'arrow', id: a.id, handle: 'end' };
          }
        }
      } else if (only.type === 'shape') {
        const sh = shapes.find((item) => item.id === only.id);
        if (sh) {
          if (sh.kind === 'line') {
            if (Math.hypot(worldPt.x - sh.x, worldPt.y - sh.y) <= handleTol) {
              return { type: 'shape', id: sh.id, handle: 'start' };
            }
            if (
              Math.hypot(
                worldPt.x - (sh.x + sh.width),
                worldPt.y - (sh.y + sh.height)
              ) <= handleTol
            ) {
              return { type: 'shape', id: sh.id, handle: 'end' };
            }
          } else {
            const minX = Math.min(sh.x, sh.x + sh.width);
            const minY = Math.min(sh.y, sh.y + sh.height);
            const w = Math.abs(sh.width);
            const h = Math.abs(sh.height);
            const pad = 6 / camera.zoom;
            const corners: Array<{
              key: 'nw' | 'ne' | 'se' | 'sw';
              x: number;
              y: number;
            }> = [
              { key: 'nw', x: minX - pad, y: minY - pad },
              { key: 'ne', x: minX + w + pad, y: minY - pad },
              { key: 'se', x: minX + w + pad, y: minY + h + pad },
              { key: 'sw', x: minX - pad, y: minY + h + pad },
            ];
            for (const c of corners) {
              if (Math.hypot(worldPt.x - c.x, worldPt.y - c.y) <= handleTol) {
                return { type: 'shape', id: sh.id, handle: c.key };
              }
            }
          }
        }
      }
    }

    const hitRadius = 10 / camera.zoom;

    // 2. Check arrows (top-most first)
    for (let i = arrows.length - 1; i >= 0; i--) {
      if (arrowHitsPoint(arrows[i], worldPt.x, worldPt.y, hitRadius)) {
        return { type: 'arrow', id: arrows[i].id };
      }
    }

    // 3. Check shapes (top-most first; allow clicking inside hollow rect/diamond/ellipse!)
    for (let i = shapes.length - 1; i >= 0; i--) {
      const sh = shapes[i];
      if (sh.kind === 'line') {
        if (shapeHitsPoint(sh, worldPt.x, worldPt.y, hitRadius)) {
          return { type: 'shape', id: sh.id };
        }
        continue;
      }
      const minX = Math.min(sh.x, sh.x + sh.width);
      const maxX = Math.max(sh.x, sh.x + sh.width);
      const minY = Math.min(sh.y, sh.y + sh.height);
      const maxY = Math.max(sh.y, sh.y + sh.height);
      const w = maxX - minX;
      const h = maxY - minY;

      if (
        worldPt.x >= minX - hitRadius &&
        worldPt.x <= maxX + hitRadius &&
        worldPt.y >= minY - hitRadius &&
        worldPt.y <= maxY + hitRadius
      ) {
        if (sh.kind === 'rect') {
          return { type: 'shape', id: sh.id };
        }
        if (sh.kind === 'diamond' && w > 0 && h > 0) {
          const cx = (minX + maxX) / 2;
          const cy = (minY + maxY) / 2;
          const norm =
            Math.abs(worldPt.x - cx) / (w / 2 + hitRadius) +
            Math.abs(worldPt.y - cy) / (h / 2 + hitRadius);
          if (norm <= 1.05) return { type: 'shape', id: sh.id };
        }
        if (sh.kind === 'ellipse' && w > 0 && h > 0) {
          const cx = (minX + maxX) / 2;
          const cy = (minY + maxY) / 2;
          const norm = Math.hypot(
            (worldPt.x - cx) / (w / 2 + hitRadius),
            (worldPt.y - cy) / (h / 2 + hitRadius)
          );
          if (norm <= 1.05) return { type: 'shape', id: sh.id };
        }
      }
    }

    // 4. Check handwritten strokes (top-most first)
    for (let i = strokes.length - 1; i >= 0; i--) {
      if (strokeHitsPoint(strokes[i], worldPt.x, worldPt.y, hitRadius)) {
        return { type: 'stroke', id: strokes[i].id };
      }
    }

    return null;
  };

  const findItemsInMarquee = (start: Point, end: Point): SelectionItem[] => {
    const box: BBox = {
      minX: Math.min(start.x, end.x),
      minY: Math.min(start.y, end.y),
      maxX: Math.max(start.x, end.x),
      maxY: Math.max(start.y, end.y),
    };
    const found: SelectionItem[] = [];

    for (const sh of content.shapes ?? []) {
      if (rectsIntersect(getShapeBBox(sh), box)) {
        found.push({ type: 'shape', id: sh.id });
      }
    }
    for (const a of content.arrows) {
      const aBox: BBox = {
        minX: Math.min(a.from.x, a.to.x),
        minY: Math.min(a.from.y, a.to.y),
        maxX: Math.max(a.from.x, a.to.x),
        maxY: Math.max(a.from.y, a.to.y),
      };
      if (rectsIntersect(aBox, box)) {
        found.push({ type: 'arrow', id: a.id });
      }
    }
    for (const s of content.strokes) {
      if (rectsIntersect(s.bbox, box)) {
        found.push({ type: 'stroke', id: s.id });
      }
    }
    for (const n of content.notes) {
      const nBox: BBox = {
        minX: n.x,
        minY: n.y,
        maxX: n.x + n.width,
        maxY: n.y + n.height,
      };
      if (rectsIntersect(nBox, box)) {
        found.push({ type: 'note', id: n.id });
      }
    }
    return found;
  };

  const findItemsInLasso = (polygon: Point[]): SelectionItem[] => {
    if (polygon.length < 3) return [];
    const found: SelectionItem[] = [];

    for (const s of content.strokes) {
      if (s.points.length === 0) continue;
      const cx = (s.bbox.minX + s.bbox.maxX) * 0.5;
      const cy = (s.bbox.minY + s.bbox.maxY) * 0.5;
      if (pointInPolygon({ x: cx, y: cy }, polygon)) {
        found.push({ type: 'stroke', id: s.id });
        continue;
      }
      // Also match if >= 40% of sampled stroke points fall inside the lasso loop
      let insideCount = 0;
      const stride = Math.max(1, Math.floor(s.points.length / 16));
      let sampled = 0;
      for (let i = 0; i < s.points.length; i += stride) {
        sampled++;
        if (pointInPolygon({ x: s.points[i][0], y: s.points[i][1] }, polygon)) {
          insideCount++;
        }
      }
      if (sampled > 0 && insideCount / sampled >= 0.4) {
        found.push({ type: 'stroke', id: s.id });
      }
    }

    for (const sh of content.shapes ?? []) {
      const cx = sh.x + sh.width * 0.5;
      const cy = sh.y + sh.height * 0.5;
      if (pointInPolygon({ x: cx, y: cy }, polygon)) {
        found.push({ type: 'shape', id: sh.id });
      }
    }

    for (const a of content.arrows) {
      const mid = {
        x: (a.from.x + a.to.x) * 0.5,
        y: (a.from.y + a.to.y) * 0.5,
      };
      if (
        pointInPolygon(mid, polygon) ||
        pointInPolygon(a.from, polygon) ||
        pointInPolygon(a.to, polygon)
      ) {
        found.push({ type: 'arrow', id: a.id });
      }
    }

    for (const n of content.notes) {
      const cx = n.x + n.width * 0.5;
      const cy = n.y + n.height * 0.5;
      if (pointInPolygon({ x: cx, y: cy }, polygon)) {
        found.push({ type: 'note', id: n.id });
      }
    }

    return found;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const screenPt = getLocalScreenPoint(e);
    lastPointerScreenRef.current = screenPt;
    if (e.pointerType === 'touch') {
      updateBrushCursorPosition(screenPt, false);
    } else {
      updateBrushCursorPosition(screenPt, true);
    }

    // Multi-touch handling for phone/tablet pinch-zoom & two-finger pan
    if (e.pointerType === 'touch') {
      touchPointsRef.current.set(e.pointerId, screenPt);
      if (touchPointsRef.current.size === 2) {
        // Cancel any single-finger stroke that just started
        activeStrokeRef.current = null;
        activeShapeRef.current = null;
        activeArrowRef.current = null;
        activeEraserRef.current = null;
        panDragRef.current = null;
        zoomDragRef.current = null;
        setIsScrubZooming(false);
        const pts = Array.from(touchPointsRef.current.values());
        lastPinchRef.current = {
          dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
          midX: (pts[0].x + pts[1].x) / 2,
          midY: (pts[0].y + pts[1].y) / 2,
        };
        scheduleDraw();
        return;
      }
    }

    // Ignore right-click (and accidental stylus barrel-button presses while writing)
    if (e.button === 2) return;
    if (e.pointerType === 'pen' && e.button !== 0) return;

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    // Scrubby zoom at pen/cursor tip: hold Z + drag, or Ctrl+Space + drag
    const shouldScrubZoom =
      zoomKeyPressed || (spacePressed && (e.ctrlKey || e.metaKey));

    if (shouldScrubZoom) {
      if (
        document.activeElement instanceof HTMLElement &&
        (document.activeElement.tagName === 'TEXTAREA' ||
          document.activeElement.tagName === 'INPUT')
      ) {
        document.activeElement.blur();
      }
      zoomDragRef.current = {
        pointerId: e.pointerId,
        anchorX: screenPt.x,
        anchorY: screenPt.y,
        lastX: screenPt.x,
        lastY: screenPt.y,
      };
      setIsScrubZooming(true);
      return;
    }

    // Middle-click drag pans with a mouse (pen barrel buttons are ignored above to prevent accidental drags)
    const isMiddleMouse = e.button === 1 && e.pointerType !== 'pen';
    const shouldForcePan =
      isReadOnly ||
      isMiddleMouse ||
      spacePressed ||
      tool === 'pan' ||
      (stylusOnlyDraw &&
        e.pointerType !== 'pen' &&
        (tool === 'pen' || tool === 'highlighter' || tool === 'eraser'));

    if (shouldForcePan) {
      if (
        document.activeElement instanceof HTMLElement &&
        (document.activeElement.tagName === 'TEXTAREA' ||
          document.activeElement.tagName === 'INPUT')
      ) {
        document.activeElement.blur();
      }
      clearSelection();
      panDragRef.current = {
        pointerId: e.pointerId,
        lastX: screenPt.x,
        lastY: screenPt.y,
      };
      setIsPanning(true);
      return;
    }

    const worldPt = screenToWorld(screenPt.x, screenPt.y, camera);

    if (tool === 'lasso') {
      setEditingShapeLabelId(null);
      clearSelection();
      lassoRef.current = {
        pointerId: e.pointerId,
        points: [worldPt],
      };
      drawLiveLayer();
      return;
    }

    if (tool === 'select') {
      setEditingShapeLabelId(null);
      const hit = hitTestSelectableAt(worldPt);

      // 1. Clicking a resize/endpoint handle on a single selected shape or arrow
      if (hit && hit.handle && (hit.type === 'shape' || hit.type === 'arrow')) {
        pushHistorySnapshot();
        if (hit.type === 'arrow') {
          selectionDragRef.current = {
            pointerId: e.pointerId,
            kind: 'single-handle',
            targetType: 'arrow',
            id: hit.id,
            mode: hit.handle,
            lastWorldX: worldPt.x,
            lastWorldY: worldPt.y,
            startWorldX: worldPt.x,
            startWorldY: worldPt.y,
            origX: 0,
            origY: 0,
            origW: 0,
            origH: 0,
          };
        } else {
          const shape = (content.shapes ?? []).find((s) => s.id === hit.id);
          if (!shape) return;
          const normX = shape.kind === 'line' ? shape.x : Math.min(shape.x, shape.x + shape.width);
          const normY = shape.kind === 'line' ? shape.y : Math.min(shape.y, shape.y + shape.height);
          const normW = shape.kind === 'line' ? shape.width : Math.abs(shape.width);
          const normH = shape.kind === 'line' ? shape.height : Math.abs(shape.height);
          selectionDragRef.current = {
            pointerId: e.pointerId,
            kind: 'single-handle',
            targetType: 'shape',
            id: shape.id,
            mode: hit.handle,
            lastWorldX: worldPt.x,
            lastWorldY: worldPt.y,
            startWorldX: worldPt.x,
            startWorldY: worldPt.y,
            origX: normX,
            origY: normY,
            origW: normW,
            origH: normH,
          };
        }
        return;
      }

      // 2. Dragging inside an existing multi-selection group box moves all selected items together
      if (!e.shiftKey && selectedItems.length >= 2) {
        const groupBox = getSelectionGroupBBox(selectedItems, content);
        const pad = 8 / camera.zoom;
        if (
          groupBox &&
          worldPt.x >= groupBox.minX - pad &&
          worldPt.x <= groupBox.maxX + pad &&
          worldPt.y >= groupBox.minY - pad &&
          worldPt.y <= groupBox.maxY + pad
        ) {
          pushHistorySnapshot();
          selectionDragRef.current = {
            pointerId: e.pointerId,
            kind: 'group-move',
            mode: 'move',
            lastWorldX: worldPt.x,
            lastWorldY: worldPt.y,
            startWorldX: worldPt.x,
            startWorldY: worldPt.y,
            origX: 0,
            origY: 0,
            origW: 0,
            origH: 0,
          };
          return;
        }
      }

      // 3. Clicked on an item: select (or Shift-toggle) and start moving
      if (hit) {
        const alreadySelected = selectedItems.some(
          (i) => i.type === hit.type && i.id === hit.id
        );
        if (e.shiftKey) {
          const next = alreadySelected
            ? selectedItems.filter((i) => !(i.type === hit.type && i.id === hit.id))
            : [...selectedItems, { type: hit.type, id: hit.id }];
          setSelectedItems(next);
          return;
        }
        if (!alreadySelected) {
          setSelectedItems([{ type: hit.type, id: hit.id }]);
        }
        pushHistorySnapshot();
        selectionDragRef.current = {
          pointerId: e.pointerId,
          kind: 'group-move',
          mode: 'move',
          lastWorldX: worldPt.x,
          lastWorldY: worldPt.y,
          startWorldX: worldPt.x,
          startWorldY: worldPt.y,
          origX: 0,
          origY: 0,
          origW: 0,
          origH: 0,
        };
        return;
      }

      // 4. Clicked on empty canvas: start Marquee Box-Select!
      if (!e.shiftKey) {
        clearSelection();
      }
      marqueeRef.current = {
        pointerId: e.pointerId,
        start: worldPt,
        end: worldPt,
      };
      drawLiveLayer();
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      const isStylus =
        e.pointerType === 'pen' ||
        (e.pressure > 0 && e.pressure !== 0.5 && e.pressure !== 1);
      const pressure = isStylus
        ? Math.max(0.05, Math.min(1, e.pressure > 0 ? e.pressure : 0.25))
        : 0.5;
      const strokeTool = tool;
      activeStrokeRef.current = {
        pointerId: e.pointerId,
        tool: strokeTool,
        color: strokeTool === 'pen' ? penColor : highlighterColor,
        size: strokeTool === 'pen' ? penSize : highlighterSize,
        points: [[worldPt.x, worldPt.y, pressure]],
      };
      drawLiveLayer();
      return;
    }

    if (tool === 'eraser') {
      activeEraserRef.current = {
        pointerId: e.pointerId,
        erasedStrokeIds: new Set(),
        erasedArrowIds: new Set(),
        erasedShapeIds: new Set(),
        cursor: worldPt,
      };
      runEraserAt(worldPt);
      return;
    }

    if (tool === 'rect' || tool === 'diamond' || tool === 'ellipse' || tool === 'line') {
      activeShapeRef.current = {
        pointerId: e.pointerId,
        kind: tool,
        startX: worldPt.x,
        startY: worldPt.y,
        width: 0,
        height: 0,
      };
      drawLiveLayer();
      return;
    }

    if (tool === 'arrow') {
      activeArrowRef.current = {
        pointerId: e.pointerId,
        from: worldPt,
        to: worldPt,
      };
      drawLiveLayer();
      return;
    }

    if (tool === 'note') {
      const id = addNote(worldPt.x - 120, worldPt.y - 40, '', 'sticky');
      setNewlyCreatedNoteId(id);
      setTool(window.innerWidth < 768 ? 'pan' : 'select');
      setSelectedItems([{ type: 'note', id }]);
      return;
    }

    if (tool === 'text') {
      const id = addNote(worldPt.x - 8, worldPt.y - 18, '', 'text');
      setNewlyCreatedNoteId(id);
      setTool(window.innerWidth < 768 ? 'pan' : 'select');
      setSelectedItems([{ type: 'note', id }]);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const screenPt = getLocalScreenPoint(e);
    lastPointerScreenRef.current = screenPt;
    if (e.pointerType === 'touch') {
      updateBrushCursorPosition(screenPt, false);
    } else {
      updateBrushCursorPosition(screenPt, true);
    }

    // Scrubby zoom: drag right (or up-right) to zoom in, left (or down-left) to zoom out
    if (zoomDragRef.current && zoomDragRef.current.pointerId === e.pointerId) {
      const dx = screenPt.x - zoomDragRef.current.lastX;
      const dy = screenPt.y - zoomDragRef.current.lastY;
      zoomDragRef.current.lastX = screenPt.x;
      zoomDragRef.current.lastY = screenPt.y;
      const delta = dx - dy * 0.25;
      if (Math.abs(delta) > 0.1) {
        zoomAt(
          zoomDragRef.current.anchorX,
          zoomDragRef.current.anchorY,
          Math.exp(delta * 0.007)
        );
      }
      return;
    }

    // Handle 2-finger pinch-zoom + pan on phone/tablet
    if (e.pointerType === 'touch' && touchPointsRef.current.has(e.pointerId)) {
      touchPointsRef.current.set(e.pointerId, screenPt);
      if (touchPointsRef.current.size === 2 && lastPinchRef.current) {
        const pts = Array.from(touchPointsRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;

        const prev = lastPinchRef.current;
        const factor = prev.dist > 0 ? dist / prev.dist : 1;
        const nextZoom = Math.max(0.12, Math.min(4.0, camera.zoom * factor));
        const ratio = nextZoom / camera.zoom;
        const dx = midX - prev.midX;
        const dy = midY - prev.midY;

        setCamera({
          x: midX - (prev.midX - camera.x) * ratio + dx * 0.1,
          y: midY - (prev.midY - camera.y) * ratio + dy * 0.1,
          zoom: nextZoom,
        });

        lastPinchRef.current = { dist, midX, midY };
        return;
      }
    }

    // Freeform Lasso polygon drag
    if (lassoRef.current && lassoRef.current.pointerId === e.pointerId) {
      const worldPt = screenToWorld(screenPt.x, screenPt.y, camera);
      const pts = lassoRef.current.points;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(worldPt.x - last.x, worldPt.y - last.y) >= 4 / camera.zoom) {
        pts.push(worldPt);
        drawLiveLayer();
      }
      return;
    }

    // Marquee Box-Select drag
    if (lassoRef.current && lassoRef.current.pointerId === e.pointerId) {
      const l = lassoRef.current;
      lassoRef.current = null;
      if (l.points.length >= 3) {
        const found = findItemsInLasso(l.points);
        if (found.length > 0) {
          setTool('select');
          setSelectedItems(found);
        }
      }
      drawLiveLayer();
      drawScene();
    }

    if (marqueeRef.current && marqueeRef.current.pointerId === e.pointerId) {
      marqueeRef.current.end = screenToWorld(screenPt.x, screenPt.y, camera);
      drawLiveLayer();
      return;
    }

    // Moving / resizing selected item(s)
    if (selectionDragRef.current && selectionDragRef.current.pointerId === e.pointerId) {
      const d = selectionDragRef.current;
      const worldPt = screenToWorld(screenPt.x, screenPt.y, camera);

      if (d.kind === 'group-move') {
        const stepDx = worldPt.x - d.lastWorldX;
        const stepDy = worldPt.y - d.lastWorldY;
        d.lastWorldX = worldPt.x;
        d.lastWorldY = worldPt.y;
        moveSelectedItemsBy(stepDx, stepDy);
        return;
      }

      const dx = worldPt.x - d.startWorldX;
      const dy = worldPt.y - d.startWorldY;

      if (d.targetType === 'arrow' && d.id) {
        if (d.mode === 'start') {
          updateArrow(d.id, { from: { x: worldPt.x, y: worldPt.y } }, false);
        } else if (d.mode === 'end') {
          updateArrow(d.id, { to: { x: worldPt.x, y: worldPt.y } }, false);
        }
        return;
      }

      if (d.targetType === 'shape' && d.id) {
        if (d.mode === 'start') {
          const endX = d.origX + d.origW;
          const endY = d.origY + d.origH;
          updateShape(
            d.id,
            { x: worldPt.x, y: worldPt.y, width: endX - worldPt.x, height: endY - worldPt.y },
            false
          );
        } else if (d.mode === 'end') {
          updateShape(
            d.id,
            { width: worldPt.x - d.origX, height: worldPt.y - d.origY },
            false
          );
        } else {
          // Box corner resize (nw / ne / se / sw)
          let x1 = d.origX;
          let y1 = d.origY;
          let x2 = d.origX + d.origW;
          let y2 = d.origY + d.origH;

          if (d.mode === 'nw' || d.mode === 'sw') x1 = d.origX + dx;
          if (d.mode === 'ne' || d.mode === 'se') x2 = d.origX + d.origW + dx;
          if (d.mode === 'nw' || d.mode === 'ne') y1 = d.origY + dy;
          if (d.mode === 'sw' || d.mode === 'se') y2 = d.origY + d.origH + dy;

          let nextX = Math.min(x1, x2);
          let nextY = Math.min(y1, y2);
          let nextW = Math.max(16, Math.abs(x2 - x1));
          let nextH = Math.max(16, Math.abs(y2 - y1));

          if (e.shiftKey) {
            const side = Math.max(nextW, nextH);
            if (d.mode === 'nw' || d.mode === 'sw') nextX = x2 - side;
            if (d.mode === 'nw' || d.mode === 'ne') nextY = y2 - side;
            nextW = side;
            nextH = side;
          }

          updateShape(
            d.id,
            { x: nextX, y: nextY, width: nextW, height: nextH },
            false
          );
        }
      }
      return;
    }

    // Panning
    if (lassoRef.current && lassoRef.current.pointerId === e.pointerId) {
      const l = lassoRef.current;
      lassoRef.current = null;
      if (l.points.length >= 3) {
        const found = findItemsInLasso(l.points);
        if (found.length > 0) {
          setTool('select');
          setSelectedItems(found);
        }
      }
      drawLiveLayer();
      drawScene();
    }

    if (marqueeRef.current && marqueeRef.current.pointerId === e.pointerId) {
      const m = marqueeRef.current;
      marqueeRef.current = null;
      if (Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y) > 4 / camera.zoom) {
        const found = findItemsInMarquee(m.start, m.end);
        setSelectedItems(found);
      }
      drawLiveLayer();
      drawScene();
    }

    if (selectionDragRef.current && selectionDragRef.current.pointerId === e.pointerId) {
      selectionDragRef.current = null;
    }

    if (panDragRef.current && panDragRef.current.pointerId === e.pointerId) {
      const dx = screenPt.x - panDragRef.current.lastX;
      const dy = screenPt.y - panDragRef.current.lastY;
      panDragRef.current.lastX = screenPt.x;
      panDragRef.current.lastY = screenPt.y;
      panBy(dx, dy);
      return;
    }

    // Drawing stroke on dedicated live canvas (zero scene redraw lag!)
    if (activeStrokeRef.current && activeStrokeRef.current.pointerId === e.pointerId) {
      const nativeEv = e.nativeEvent;
      const coalesced =
        typeof nativeEv.getCoalescedEvents === 'function'
          ? nativeEv.getCoalescedEvents()
          : [nativeEv];
      const rect = containerRef.current!.getBoundingClientRect();
      const pts = activeStrokeRef.current.points;
      let added = false;

      for (const ev of coalesced.length > 0 ? coalesced : [nativeEv]) {
        const isStylus =
          ev.pointerType === 'pen' ||
          (ev.pressure > 0 && ev.pressure !== 0.5 && ev.pressure !== 1);
        // Skip zero-pressure liftoff tail events from drawing tablets that cause end-dots
        if (ev.pointerType === 'pen' && ev.pressure === 0 && pts.length > 1) {
          continue;
        }
        const pt = screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top, camera);
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(pt.x - last[0], pt.y - last[1]) >= 2.0 / camera.zoom) {
          const prevP = last ? last[2] : 0.5;
          const rawP = isStylus ? Math.max(0.04, Math.min(1, ev.pressure)) : 0.5;
          // Smooth hardware pressure while preserving full pressure-sensitive dynamics
          const pressure = isStylus ? prevP * 0.45 + rawP * 0.55 : 0.5;
          pts.push([pt.x, pt.y, pressure]);
          added = true;
        }
      }
      if (added) {
        drawLiveLayer();
      }
      return;
    }

    // Erasing
    if (activeEraserRef.current && activeEraserRef.current.pointerId === e.pointerId) {
      const worldPt = screenToWorld(screenPt.x, screenPt.y, camera);
      runEraserAt(worldPt);
      return;
    }

    // Shape preview (hold Shift for square/circle or 45-deg line snap)
    if (activeShapeRef.current && activeShapeRef.current.pointerId === e.pointerId) {
      const worldPt = screenToWorld(screenPt.x, screenPt.y, camera);
      let dx = worldPt.x - activeShapeRef.current.startX;
      let dy = worldPt.y - activeShapeRef.current.startY;
      if (e.shiftKey) {
        if (activeShapeRef.current.kind === 'line') {
          const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(dx, dy);
          dx = Math.cos(angle) * len;
          dy = Math.sin(angle) * len;
        } else {
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          dx = Math.sign(dx || 1) * side;
          dy = Math.sign(dy || 1) * side;
        }
      }
      activeShapeRef.current.width = dx;
      activeShapeRef.current.height = dy;
      drawLiveLayer();
      return;
    }

    // Arrow preview (hold Shift for 45-deg snap)
    if (activeArrowRef.current && activeArrowRef.current.pointerId === e.pointerId) {
      const worldPt = screenToWorld(screenPt.x, screenPt.y, camera);
      if (e.shiftKey) {
        const dx = worldPt.x - activeArrowRef.current.from.x;
        const dy = worldPt.y - activeArrowRef.current.from.y;
        const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(dx, dy);
        activeArrowRef.current.to = {
          x: activeArrowRef.current.from.x + Math.cos(angle) * len,
          y: activeArrowRef.current.from.y + Math.sin(angle) * len,
        };
      } else {
        activeArrowRef.current.to = worldPt;
      }
      drawLiveLayer();
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      touchPointsRef.current.delete(e.pointerId);
      if (touchPointsRef.current.size < 2) {
        lastPinchRef.current = null;
      }
    }

    if (lassoRef.current && lassoRef.current.pointerId === e.pointerId) {
      const l = lassoRef.current;
      lassoRef.current = null;
      if (l.points.length >= 3) {
        const found = findItemsInLasso(l.points);
        if (found.length > 0) {
          setTool('select');
          setSelectedItems(found);
        }
      }
      drawLiveLayer();
      drawScene();
    }

    if (marqueeRef.current && marqueeRef.current.pointerId === e.pointerId) {
      const m = marqueeRef.current;
      marqueeRef.current = null;
      if (Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y) > 4 / camera.zoom) {
        const found = findItemsInMarquee(m.start, m.end);
        setSelectedItems(found);
      }
      drawLiveLayer();
      drawScene();
    }

    if (selectionDragRef.current && selectionDragRef.current.pointerId === e.pointerId) {
      selectionDragRef.current = null;
    }

    if (zoomDragRef.current && zoomDragRef.current.pointerId === e.pointerId) {
      zoomDragRef.current = null;
      setIsScrubZooming(false);
    }

    if (panDragRef.current && panDragRef.current.pointerId === e.pointerId) {
      panDragRef.current = null;
      setIsPanning(false);
    }

    if (activeStrokeRef.current && activeStrokeRef.current.pointerId === e.pointerId) {
      const active = activeStrokeRef.current;
      activeStrokeRef.current = null;
      if (active.points.length > 0) {
        addStroke({
          id: createId(),
          tool: active.tool,
          color: active.color,
          size: active.size,
          points: active.points,
          bbox: computePointsBBox(active.points, Math.max(active.size * 1.8, 4)),
        });
      }
      // Redraw synchronously so live ink hands off seamlessly to scene canvas with 0 flicker
      drawScene();
      drawLiveLayer();
    }

    if (activeEraserRef.current && activeEraserRef.current.pointerId === e.pointerId) {
      const eraser = activeEraserRef.current;
      activeEraserRef.current = null;
      if (
        eraser.erasedStrokeIds.size > 0 ||
        eraser.erasedArrowIds.size > 0 ||
        eraser.erasedShapeIds.size > 0
      ) {
        eraseItems(
          Array.from(eraser.erasedStrokeIds),
          Array.from(eraser.erasedArrowIds),
          Array.from(eraser.erasedShapeIds)
        );
      }
      drawScene();
      drawLiveLayer();
    }

    if (activeShapeRef.current && activeShapeRef.current.pointerId === e.pointerId) {
      const active = activeShapeRef.current;
      activeShapeRef.current = null;
      if (Math.hypot(active.width, active.height) > 8) {
        addShape({
          id: createId(),
          kind: active.kind,
          x: active.startX,
          y: active.startY,
          width: active.width,
          height: active.height,
          color: shapeColor,
          fillColor: shapeFillColor,
          strokeWidth: shapeStrokeWidth,
        });
      }
      drawScene();
      drawLiveLayer();
    }

    if (activeArrowRef.current && activeArrowRef.current.pointerId === e.pointerId) {
      const active = activeArrowRef.current;
      activeArrowRef.current = null;
      if (Math.hypot(active.to.x - active.from.x, active.to.y - active.from.y) > 12) {
        addArrow({
          id: createId(),
          from: active.from,
          to: active.to,
          color: arrowColor,
          strokeWidth: 3,
        });
      }
      drawScene();
      drawLiveLayer();
    }
  };

  // Chapter header drag & frame resize handlers
  const startChapterDrag = (
    ch: ChapterFrame,
    mode: 'move' | 'resize',
    e: React.PointerEvent
  ) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pushHistorySnapshot();
    chapterDragRef.current = {
      chapterId: ch.id,
      mode,
      lastScreenX: e.clientX,
      lastScreenY: e.clientY,
      startScreenX: e.clientX,
      startScreenY: e.clientY,
      origW: ch.width,
      origH: ch.height,
    };
  };

  const moveChapterDrag = (e: React.PointerEvent) => {
    const drag = chapterDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    if (drag.mode === 'move') {
      const dx = (e.clientX - drag.lastScreenX) / camera.zoom;
      const dy = (e.clientY - drag.lastScreenY) / camera.zoom;
      drag.lastScreenX = e.clientX;
      drag.lastScreenY = e.clientY;
      moveChapterWithContents(drag.chapterId, dx, dy, false);
    } else {
      const dx = (e.clientX - drag.startScreenX) / camera.zoom;
      const dy = (e.clientY - drag.startScreenY) / camera.zoom;
      updateChapter(
        drag.chapterId,
        {
          width: Math.max(420, drag.origW + dx),
          height: Math.max(320, drag.origH + dy),
        },
        false
      );
    }
  };

  const endChapterDrag = (e: React.PointerEvent) => {
    if (!chapterDragRef.current) return;
    e.stopPropagation();
    chapterDragRef.current = null;
  };

  // Cull DOM overlays (notes & chapter headers) to visible world region
  const visibleViewBox = useMemo<BBox>(() => {
    const pad = 320 / camera.zoom;
    return {
      minX: -camera.x / camera.zoom - pad,
      minY: -camera.y / camera.zoom - pad,
      maxX: (viewport.width - camera.x) / camera.zoom + pad,
      maxY: (viewport.height - camera.y) / camera.zoom + pad,
    };
  }, [camera.x, camera.y, camera.zoom, viewport.height, viewport.width]);

  const visibleNotes = useMemo(
    () =>
      content.notes.filter((n) =>
        rectsIntersect(
          { minX: n.x, minY: n.y, maxX: n.x + n.width, maxY: n.y + n.height },
          visibleViewBox
        )
      ),
    [content.notes, visibleViewBox]
  );

  const visibleChapters = useMemo(
    () =>
      content.chapters.filter((c) =>
        rectsIntersect(
          { minX: c.x, minY: c.y, maxX: c.x + c.width, maxY: c.y + c.height },
          visibleViewBox
        )
      ),
    [content.chapters, visibleViewBox]
  );

  const notesInteractive =
    !isReadOnly &&
    (tool === 'select' || tool === 'pan' || tool === 'note' || tool === 'text');
  const isEmptyBoard =
    !isReadOnly &&
    content.chapters.length === 0 &&
    content.pages.length === 0 &&
    content.strokes.length === 0 &&
    content.notes.length === 0 &&
    (content.shapes?.length ?? 0) === 0;

  const showBrushCursor =
    !isReadOnly &&
    !isPanning &&
    !spacePressed &&
    !isScrubZooming &&
    !zoomKeyPressed &&
    (tool === 'pen' || tool === 'highlighter' || tool === 'eraser');

  useEffect(() => {
    if (showBrushCursor && lastPointerScreenRef.current) {
      updateBrushCursorPosition(lastPointerScreenRef.current, true);
    }
  }, [showBrushCursor]);

  const brushDiameter =
    tool === 'eraser'
      ? 32
      : tool === 'highlighter'
        ? Math.max(12, Math.min(180, Math.round(highlighterSize * camera.zoom)))
        : Math.max(8, Math.min(120, Math.round(penSize * camera.zoom * 1.35)));

  const cursorClass = isScrubZooming
    ? 'cursor-ew-resize'
    : zoomKeyPressed
      ? 'cursor-zoom-in'
      : isPanning
        ? 'cursor-grabbing'
        : isReadOnly || spacePressed || tool === 'pan'
          ? 'cursor-grab'
          : showBrushCursor
            ? 'cursor-none'
            : tool === 'select'
              ? 'cursor-default'
              : tool === 'note'
                ? 'cursor-copy'
                : tool === 'text'
                  ? 'cursor-text'
                  : 'cursor-fine-crosshair';

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tool !== 'select') return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const worldPt = screenToWorld(e.clientX - rect.left, e.clientY - rect.top, camera);
    const hit = hitTestSelectableAt(worldPt);
    if (hit && hit.type === 'shape') {
      const sh = (content.shapes ?? []).find((s) => s.id === hit.id);
      if (sh && sh.kind !== 'line') {
        setSelectedItems([{ type: 'shape', id: sh.id }]);
        pushHistorySnapshot();
        setEditingShapeLabelId(sh.id);
      }
    }
  };

  const editingShape = editingShapeLabelId
    ? (content.shapes ?? []).find((s) => s.id === editingShapeLabelId) ?? null
    : null;

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onPointerLeave={() => updateBrushCursorPosition({ x: 0, y: 0 }, false)}
      onDoubleClick={handleDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative w-full h-full overflow-hidden bg-[#f3f4f0] select-none ${cursorClass}`}
    >
      {/* Krita / Clip Studio Paint style precision brush cursor (zero React re-renders on move) */}
      {showBrushCursor && (
        <div
          ref={brushCursorRef}
          style={{
            left: 0,
            top: 0,
            opacity: 0,
            willChange: 'transform',
          }}
          className="absolute z-40 pointer-events-none"
        >
          {/* Outer true-size dual-contrast brush ring */}
          <div
            style={{
              width: brushDiameter,
              height: brushDiameter,
              transform: 'translate(-50%, -50%)',
              backgroundColor:
                tool === 'highlighter'
                  ? `${highlighterColor}33`
                  : tool === 'eraser'
                    ? 'rgba(244, 63, 94, 0.08)'
                    : 'transparent',
              border:
                tool === 'eraser'
                  ? '1px solid rgba(225, 29, 72, 0.72)'
                  : '1px solid rgba(25, 40, 33, 0.68)',
              boxShadow: '0 0 0 1px rgba(255, 255, 255, 0.78) inset, 0 0 0 1px rgba(255, 255, 255, 0.65)',
            }}
            className="rounded-full flex items-center justify-center"
          >
            {/* Tiny precision nib center dot */}
            <span
              style={{
                width: tool === 'pen' ? 2.5 : 2,
                height: tool === 'pen' ? 2.5 : 2,
                backgroundColor:
                  tool === 'pen'
                    ? penColor
                    : tool === 'eraser'
                      ? '#e11d48'
                      : '#192821',
                boxShadow: '0 0 0 1px rgba(255, 255, 255, 0.9)',
              }}
              className="rounded-full block"
            />
          </div>
        </div>
      )}
      {/* Live Zoom Indicator near pen tip during scrubby zoom */}
      {isScrubZooming && zoomDragRef.current && (
        <div
          style={{
            left: zoomDragRef.current.anchorX,
            top: Math.max(16, zoomDragRef.current.anchorY - 34),
          }}
          className="absolute -translate-x-1/2 z-40 pointer-events-none px-2 py-0.5 rounded-[6px] bg-[#192821]/90 text-white text-[11.5px] font-semibold tabular-nums shadow-sm"
        >
          {Math.round(camera.zoom * 100)}%
        </div>
      )}

      {/* Main High-DPI Scene Canvas (Dot Grid, Chapter Frames, PDF Pages, Committed Strokes) */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full block pointer-events-none"
      />

      {/* Dedicated Real-Time Live Ink Overlay Canvas (redraws only active stroke in <0.3ms) */}
      <canvas
        ref={liveCanvasRef}
        className={`absolute inset-0 w-full h-full block pointer-events-none ${
          tool === 'highlighter' ? 'mix-blend-multiply' : ''
        }`}
      />

      {/* DOM Overlay: Chapter Frame Headers & Resize Handles */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {visibleChapters.map((ch) => {
          const sx = ch.x * camera.zoom + camera.x;
          const sy = ch.y * camera.zoom + camera.y;
          const resizeX = (ch.x + ch.width) * camera.zoom + camera.x;
          const resizeY = (ch.y + ch.height) * camera.zoom + camera.y;
          const isEditing = editingChapterId === ch.id;

          return (
            <React.Fragment key={ch.id}>
              {/* Chapter Header Tab */}
              <div
                style={{
                  transform: `translate(${sx + 12}px, ${sy - 16}px)`,
                }}
                onPointerDown={(e) => {
                  if (isReadOnly || isEditing) {
                    e.stopPropagation();
                    return;
                  }
                  startChapterDrag(ch, 'move', e);
                }}
                onPointerMove={moveChapterDrag}
                onPointerUp={endChapterDrag}
                className="pointer-events-auto absolute left-0 top-0 flex items-center gap-2 pl-2 pr-2.5 h-8 rounded-[6px] bg-white border border-[#d8e0da] shadow-[0_1px_2px_rgba(25,40,33,0.06)] cursor-grab active:cursor-grabbing max-w-[380px]"
              >
                <span
                  style={{ backgroundColor: ch.color }}
                  className="w-1 h-4 rounded-xs shrink-0"
                />
                <GripVertical className="w-3.5 h-3.5 text-[#83948b] shrink-0" />
                {isEditing ? (
                  <input
                    autoFocus
                    defaultValue={ch.title}
                    onPointerDown={(e) => e.stopPropagation()}
                    onBlur={(e) => {
                      updateChapter(ch.id, { title: e.target.value.trim() || ch.title }, true);
                      setEditingChapterId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        (e.currentTarget as HTMLInputElement).blur();
                      } else if (e.key === 'Escape') {
                        setEditingChapterId(null);
                      }
                    }}
                    className="text-xs font-medium text-[#192821] bg-[#f3f4f0] rounded px-1.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-[#3b624f] min-w-[130px]"
                  />
                ) : (
                  <span
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setEditingChapterId(ch.id);
                    }}
                    className="font-editorial text-[14px] font-medium text-[#192821] truncate"
                    title="Drag to move chapter and notes, double-click to rename"
                  >
                    {ch.title}
                  </span>
                )}

                {ch.pageStart && ch.pageEnd && (
                  <span className="text-[11px] font-medium text-[#576a60] tabular-nums shrink-0 pl-1 border-l border-[#e7ece8]">
                    {ch.pageStart}–{ch.pageEnd}
                  </span>
                )}

                {ch.cheatSheet && onOpenCheatSheet && (
                  <button
                    type="button"
                    title="Open chapter cheat sheet & self-quiz"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onOpenCheatSheet(ch)}
                    className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#ebf3ee] hover:bg-[#dcebe1] text-[#2f5040] text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    <BookMarked className="w-3 h-3" />
                    <span>Sheet</span>
                  </button>
                )}

                {!isReadOnly && (
                  <>
                    {!ch.cheatSheet &&
                      onSummarizeChapter &&
                      content.pages.some((p) => p.chapterId === ch.id) && (
                        <button
                          type="button"
                          title="Generate AI chapter cheat sheet"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => onSummarizeChapter(ch)}
                          className="p-0.5 text-[#3b624f] hover:text-[#192821] hover:bg-[#ebf3ee] rounded transition-colors cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                        </button>
                      )}
                    <button
                      type="button"
                      title="Rename chapter"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => setEditingChapterId(ch.id)}
                      className="p-0.5 text-[#83948b] hover:text-[#192821] rounded transition-colors"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Remove chapter frame"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => {
                        const hasPages = content.pages.some((p) => p.chapterId === ch.id);
                        if (hasPages) {
                          setChapterToDelete(ch);
                        } else {
                          deleteChapter(ch.id, false);
                        }
                      }}
                      className="p-0.5 text-[#83948b] hover:text-rose-600 rounded transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>

              {/* Chapter Frame Bottom-Right Resize Handle */}
              {notesInteractive && (
                <div
                  style={{
                    transform: `translate(${resizeX - 18}px, ${resizeY - 18}px)`,
                  }}
                  title="Drag to resize chapter area"
                  onPointerDown={(e) => startChapterDrag(ch, 'resize', e)}
                  onPointerMove={moveChapterDrag}
                  onPointerUp={endChapterDrag}
                  className="pointer-events-auto absolute left-0 top-0 w-5 h-5 rounded-[4px] bg-white border border-[#d8e0da] shadow-xs flex items-center justify-center cursor-nwse-resize text-[#576a60] hover:text-[#192821] hover:border-[#3b624f]"
                >
                  <Maximize2 className="w-3 h-3 rotate-90" />
                </div>
              )}
            </React.Fragment>
          );
        })}

        {/* Pinned Chapter Cheat Sheet Reference Plates */}
        {visibleChapters.map((ch) => {
          if (!ch.cheatSheet?.pinnedToMargin) return null;
          const chPages = content.pages.filter((p) => p.chapterId === ch.id);
          const defaults = computeCheatSheetMarginPlacement(ch, chPages);
          return (
            <CanvasCheatSheetCard
              key={`sheet-${ch.id}`}
              chapter={ch}
              camera={camera}
              interactive={isReadOnly || tool === 'select' || tool === 'pan'}
              isReadOnly={isReadOnly}
              defaultMarginX={defaults.marginX}
              defaultMarginY={defaults.marginY}
              defaultWidth={defaults.marginWidth}
              onDragStartSnapshot={() => pushHistorySnapshot()}
              onUpdatePosition={(marginX, marginY) =>
                updateChapterCheatSheet(ch.id, { marginX, marginY }, false)
              }
              onUpdateWidth={(marginWidth) =>
                updateChapterCheatSheet(ch.id, { marginWidth }, false)
              }
              onToggleCollapsed={() =>
                updateChapterCheatSheet(
                  ch.id,
                  { collapsed: !ch.cheatSheet?.collapsed },
                  false
                )
              }
              onOpenReader={() => onOpenCheatSheet?.(ch)}
            />
          );
        })}

        {/* Sticky / Text Notes */}
        {visibleNotes.map((note) => (
          <StickyNoteCard
            key={note.id}
            note={note}
            camera={camera}
            interactive={notesInteractive}
            selected={selectedItems.some(
              (item) => item.type === 'note' && item.id === note.id
            )}
            autoFocus={note.id === newlyCreatedNoteId}
          />
        ))}

        {/* Inline Double-Click Label Editor inside a Selected Shape */}
        {editingShape && editingShape.kind !== 'line' && (() => {
          const minX = Math.min(editingShape.x, editingShape.x + editingShape.width);
          const minY = Math.min(editingShape.y, editingShape.y + editingShape.height);
          const w = Math.max(80, Math.abs(editingShape.width));
          const h = Math.max(44, Math.abs(editingShape.height));
          const sx = minX * camera.zoom + camera.x;
          const sy = minY * camera.zoom + camera.y;
          return (
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: w,
                height: h,
                transform: `translate(${sx}px, ${sy}px) scale(${camera.zoom})`,
                transformOrigin: '0 0',
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="pointer-events-auto flex items-center justify-center p-2"
            >
              <textarea
                autoFocus
                value={editingShape.label ?? ''}
                placeholder="Label..."
                style={{ color: editingShape.labelColor || editingShape.color }}
                onChange={(e) =>
                  updateShape(editingShape.id, { label: e.target.value }, false)
                }
                onBlur={() => setEditingShapeLabelId(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setEditingShapeLabelId(null);
                  }
                }}
                className="w-full max-h-full resize-none bg-white/90 backdrop-blur-xs rounded-md border border-[#3b624f] px-2 py-1 text-center text-[15px] font-medium leading-snug focus:outline-none shadow-sm"
              />
            </div>
          );
        })()}
      </div>

      {/* Editorial Empty-Desk Welcome Sheet */}
      {isEmptyBoard && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 max-w-[440px] w-[88%] bg-white border border-[#d8e0da] rounded-[10px] shadow-[0_8px_28px_rgba(25,40,33,0.07)] p-7 text-left"
        >
          <div className="mb-3">
            <SpreadsLogo size={26} showWordmark={false} />
          </div>
          <h2 className="font-editorial text-[26px] leading-[1.2] font-medium text-[#192821] tracking-[-0.015em]">
            Spread a book across the desk
          </h2>
          <p className="text-[13.5px] text-[#576a60] mt-2.5 leading-relaxed">
            Drop any textbook or lecture PDF here to break it into chapter sheets with
            dedicated margin space for stylus notes, diagrams, and links.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onRequestPdfImport}
              className="px-4 py-2 rounded-[6px] bg-[#3b624f] hover:bg-[#2f5040] text-white text-[13px] font-semibold transition-colors cursor-pointer"
            >
              Open a PDF
            </button>
            <button
              type="button"
              onClick={() => setTool('pen')}
              className="px-3.5 py-2 rounded-[6px] bg-white hover:bg-[#f3f4f0] text-[#192821] border border-[#d8e0da] text-[13px] font-medium transition-colors cursor-pointer"
            >
              Start writing
            </button>
          </div>
          <div className="mt-5 pt-4 border-t border-[#e7ece8] grid grid-cols-2 gap-y-1.5 text-[11.5px] text-[#576a60]">
            <div>
              <kbd className="px-1.5 py-0.5 bg-[#f3f4f0] border border-[#d8e0da] rounded text-[10.5px] font-medium text-[#192821] mr-1.5">
                Space
              </kbd>
              Hold to pan
            </div>
            <div>
              <kbd className="px-1.5 py-0.5 bg-[#f3f4f0] border border-[#d8e0da] rounded text-[10.5px] font-medium text-[#192821] mr-1.5">
                V
              </kbd>
              Select &amp; box-select
            </div>
            <div>
              <kbd className="px-1.5 py-0.5 bg-[#f3f4f0] border border-[#d8e0da] rounded text-[10.5px] font-medium text-[#192821] mr-1.5">
                P
              </kbd>
              Stylus pen
            </div>
            <div>
              <kbd className="px-1.5 py-0.5 bg-[#f3f4f0] border border-[#d8e0da] rounded text-[10.5px] font-medium text-[#192821] mr-1.5">
                ?
              </kbd>
              All shortcuts
            </div>
          </div>
        </div>
      )}

      {/* Custom 3-Choice Chapter Removal Modal */}
      <StudioDialog
        open={Boolean(chapterToDelete)}
        title={
          chapterToDelete
            ? `Remove "${chapterToDelete.title}"?`
            : 'Remove chapter?'
        }
        description="Choose whether to remove only the chapter sheet frame or also delete its PDF pages from this desk."
        onClose={() => setChapterToDelete(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setChapterToDelete(null)}
              className="px-3 py-2 rounded-[6px] text-xs font-medium text-[#3f5248] hover:bg-[#e7ece8]/80 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (chapterToDelete) {
                  deleteChapter(chapterToDelete.id, false);
                  setChapterToDelete(null);
                }
              }}
              className="px-3.5 py-2 rounded-[6px] bg-white border border-[#d8e0da] hover:bg-[#f3f4f0] text-xs font-semibold text-[#192821] cursor-pointer"
            >
              Keep pages
            </button>
            <button
              type="button"
              onClick={() => {
                if (chapterToDelete) {
                  deleteChapter(chapterToDelete.id, true);
                  setChapterToDelete(null);
                }
              }}
              className="px-3.5 py-2 rounded-[6px] bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
            >
              Delete frame &amp; pages
            </button>
          </>
        }
      >
        {chapterToDelete && (
          <div className="rounded-[6px] bg-[#f9f8f4] border border-[#e7ece8] px-3.5 py-2.5 text-xs text-[#576a60] flex items-center justify-between">
            <span className="flex items-center gap-2 text-[#192821] font-medium">
              <span
                style={{ backgroundColor: chapterToDelete.color }}
                className="w-1.5 h-4 rounded-xs"
              />
              {chapterToDelete.title}
            </span>
            {chapterToDelete.pageStart && chapterToDelete.pageEnd && (
              <span className="tabular-nums">
                Pages {chapterToDelete.pageStart}–{chapterToDelete.pageEnd}
              </span>
            )}
          </div>
        )}
      </StudioDialog>
    </div>
  );
};
