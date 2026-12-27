import type {
  ArrowNode,
  BBox,
  BoardContent,
  Camera,
  Point,
  SelectionItem,
  ShapeNode,
  Stroke,
  StrokePoint,
} from '../types/board';

const strokePathCache = new WeakMap<Stroke, Path2D>();

interface SampledPoint {
  x: number;
  y: number;
  r: number;
}

/**
 * Light 1-pass spatial + pressure smoothing that removes drawing-tablet
 * micro-jitter while keeping endpoints pinned and small letters crisp.
 */
function smoothInputPoints(points: StrokePoint[]): StrokePoint[] {
  const n = points.length;
  if (n <= 2) return points;

  const out: StrokePoint[] = new Array(n);
  out[0] = points[0];
  out[n - 1] = points[n - 1];

  for (let i = 1; i < n - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    out[i] = [
      prev[0] * 0.2 + curr[0] * 0.6 + next[0] * 0.2,
      prev[1] * 0.2 + curr[1] * 0.6 + next[1] * 0.2,
      prev[2] * 0.25 + curr[2] * 0.5 + next[2] * 0.25,
    ];
  }

  return out;
}

function pressureToRadius(
  size: number,
  pressure: number,
  hasRealPressure: boolean
): number {
  const baseRadius = size * 0.5;
  if (!hasRealPressure) return baseRadius;
  const clamped = Math.max(0.04, Math.min(1, pressure));
  // Smooth organic nib response: ~0.34x hairline at feather touch up to ~1.45x on firm press
  return Math.max(0.25, baseRadius * (0.28 + 1.17 * Math.pow(clamped, 0.9)));
}

/**
 * Samples a C1-smooth midpoint quadratic Bezier spline with interpolated nib radius.
 */
function sampleQuadraticSpline(
  points: StrokePoint[],
  size: number,
  hasRealPressure: boolean
): SampledPoint[] {
  const smoothed = smoothInputPoints(points);
  const n = smoothed.length;
  const samples: SampledPoint[] = [];

  if (n === 0) return samples;
  if (n === 1) {
    const [x, y, p] = smoothed[0];
    samples.push({ x, y, r: pressureToRadius(size, p, hasRealPressure) });
    return samples;
  }

  if (n === 2) {
    const [x0, y0, p0] = smoothed[0];
    const [x1, y1, p1] = smoothed[1];
    const r0 = pressureToRadius(size, p0, hasRealPressure);
    const r1 = pressureToRadius(size, p1, hasRealPressure);
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.min(10, Math.ceil(dist / 3)));
    samples.push({ x: x0, y: y0, r: r0 });
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      samples.push({
        x: x0 + (x1 - x0) * t,
        y: y0 + (y1 - y0) * t,
        r: r0 + (r1 - r0) * t,
      });
    }
    return samples;
  }

  let prevMidX = smoothed[0][0];
  let prevMidY = smoothed[0][1];
  let prevMidR = pressureToRadius(size, smoothed[0][2], hasRealPressure);
  samples.push({ x: prevMidX, y: prevMidY, r: prevMidR });

  for (let i = 1; i < n; i++) {
    const ctrl = smoothed[i - 1];
    const curr = smoothed[i];
    const isLast = i === n - 1;

    const nextMidX = isLast ? curr[0] : (ctrl[0] + curr[0]) * 0.5;
    const nextMidY = isLast ? curr[1] : (ctrl[1] + curr[1]) * 0.5;
    const nextMidR = pressureToRadius(
      size,
      isLast ? curr[2] : (ctrl[2] + curr[2]) * 0.5,
      hasRealPressure
    );
    const ctrlR = pressureToRadius(size, ctrl[2], hasRealPressure);

    const chord =
      Math.hypot(ctrl[0] - prevMidX, ctrl[1] - prevMidY) +
      Math.hypot(nextMidX - ctrl[0], nextMidY - ctrl[1]);
    const steps = Math.max(2, Math.min(14, Math.ceil(chord / 2.5)));

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const inv = 1 - t;
      const x = inv * inv * prevMidX + 2 * inv * t * ctrl[0] + t * t * nextMidX;
      const y = inv * inv * prevMidY + 2 * inv * t * ctrl[1] + t * t * nextMidY;
      const r = inv * inv * prevMidR + 2 * inv * t * ctrlR + t * t * nextMidR;
      samples.push({ x, y, r });
    }

    prevMidX = nextMidX;
    prevMidY = nextMidY;
    prevMidR = nextMidR;
  }

  return samples;
}

/**
 * Builds an exact clockwise-wound nib-envelope Path2D (tangent quads + circular joins).
 * Eliminates sharp-corner lumps, beveled ends, and self-intersection notches.
 */
function buildPenEnvelopePath2D(points: StrokePoint[], size: number): Path2D {
  const path = new Path2D();
  if (points.length === 0) return path;

  const hasRealPressure = points.some((p) => Math.abs(p[2] - 0.5) > 0.005);
  const samples = sampleQuadraticSpline(points, size, hasRealPressure);
  if (samples.length === 0) return path;

  const first = samples[0];
  path.moveTo(first.x + first.r, first.y);
  path.arc(first.x, first.y, first.r, 0, Math.PI * 2, false);

  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);

    if (d > 1e-4) {
      const dr = a.r - b.r;
      if (d > Math.abs(dr) + 1e-4) {
        const ux = dx / d;
        const uy = dy / d;
        const nx = -uy;
        const ny = ux;
        const cosA = dr / d;
        const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

        const lx = ux * cosA + nx * sinA;
        const ly = uy * cosA + ny * sinA;
        const rx = ux * cosA - nx * sinA;
        const ry = uy * cosA - ny * sinA;

        // Clockwise winding in Canvas Y-down space matches arc(..., false)
        path.moveTo(a.x + a.r * rx, a.y + a.r * ry);
        path.lineTo(b.x + b.r * rx, b.y + b.r * ry);
        path.lineTo(b.x + b.r * lx, b.y + b.r * ly);
        path.lineTo(a.x + a.r * lx, a.y + a.r * ly);
        path.closePath();
      }

      path.moveTo(b.x + b.r, b.y);
      path.arc(b.x, b.y, b.r, 0, Math.PI * 2, false);
    }
  }

  return path;
}

/**
 * Builds a single smooth quadratic centerline Path2D for uniform translucent highlighters
 * (avoids double-darkening overlap seams).
 */
function buildHighlighterPath2D(points: StrokePoint[]): Path2D {
  const path = new Path2D();
  if (points.length === 0) return path;

  const smoothed = smoothInputPoints(points);
  path.moveTo(smoothed[0][0], smoothed[0][1]);

  if (smoothed.length === 1) {
    path.lineTo(smoothed[0][0] + 0.01, smoothed[0][1]);
    return path;
  }

  for (let i = 1; i < smoothed.length - 1; i++) {
    const midX = (smoothed[i][0] + smoothed[i + 1][0]) * 0.5;
    const midY = (smoothed[i][1] + smoothed[i + 1][1]) * 0.5;
    path.quadraticCurveTo(smoothed[i][0], smoothed[i][1], midX, midY);
  }

  const last = smoothed[smoothed.length - 1];
  path.lineTo(last[0], last[1]);
  return path;
}

export function buildStrokePath2D(
  points: StrokePoint[],
  tool: 'pen' | 'highlighter',
  size: number
): Path2D {
  if (tool === 'highlighter') {
    return buildHighlighterPath2D(points);
  }
  return buildPenEnvelopePath2D(points, size);
}

export function getCachedStrokePath(stroke: Stroke): Path2D {
  let cached = strokePathCache.get(stroke);
  if (!cached) {
    cached = buildStrokePath2D(stroke.points, stroke.tool, stroke.size);
    strokePathCache.set(stroke, cached);
  }
  return cached;
}

export function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke): void {
  if (stroke.points.length === 0) return;
  const path = getCachedStrokePath(stroke);

  ctx.save();
  if (stroke.tool === 'highlighter') {
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.36;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(path);
  } else {
    ctx.fillStyle = stroke.color;
    ctx.fill(path);
  }
  ctx.restore();
}

export function drawActiveStroke(
  ctx: CanvasRenderingContext2D,
  points: StrokePoint[],
  tool: 'pen' | 'highlighter',
  color: string,
  size: number
): void {
  if (points.length === 0) return;
  const path = buildStrokePath2D(points, tool, size);

  ctx.save();
  if (tool === 'highlighter') {
    ctx.globalAlpha = 0.36;
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(path);
  } else {
    ctx.fillStyle = color;
    ctx.fill(path);
  }
  ctx.restore();
}

export function drawArrow(
  ctx: CanvasRenderingContext2D,
  arrow: Pick<ArrowNode, 'from' | 'to' | 'color' | 'strokeWidth'>,
  dashed = false
): void {
  const { from, to, color, strokeWidth } = arrow;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;

  const angle = Math.atan2(dy, dx);
  const headLen = Math.min(22, Math.max(12, strokeWidth * 4.5));

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dashed) {
    ctx.setLineDash([8, 6]);
  }

  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  const curveOffset = Math.min(45, len * 0.08);
  const perpX = (-dy / len) * curveOffset;
  const perpY = (dx / len) * curveOffset;
  const ctrlX = midX + perpX;
  const ctrlY = midY + perpY;

  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.quadraticCurveTo(ctrlX, ctrlY, to.x, to.y);
  ctx.stroke();

  const tipAngle = Math.atan2(to.y - ctrlY, to.x - ctrlX);
  const actualAngle = Number.isFinite(tipAngle) ? tipAngle : angle;

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - headLen * Math.cos(actualAngle - Math.PI / 6.5),
    to.y - headLen * Math.sin(actualAngle - Math.PI / 6.5)
  );
  ctx.lineTo(
    to.x - headLen * Math.cos(actualAngle + Math.PI / 6.5),
    to.y - headLen * Math.sin(actualAngle + Math.PI / 6.5)
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function drawShape(
  ctx: CanvasRenderingContext2D,
  shape: Pick<
    ShapeNode,
    | 'kind'
    | 'x'
    | 'y'
    | 'width'
    | 'height'
    | 'color'
    | 'fillColor'
    | 'strokeWidth'
    | 'label'
    | 'labelColor'
  >,
  dashed = false
): void {
  ctx.save();
  ctx.strokeStyle = shape.color;
  ctx.lineWidth = shape.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dashed) {
    ctx.setLineDash([7, 5]);
  }

  const hasFill =
    shape.kind !== 'line' &&
    Boolean(shape.fillColor) &&
    shape.fillColor !== 'transparent';

  if (shape.kind === 'line') {
    ctx.beginPath();
    ctx.moveTo(shape.x, shape.y);
    ctx.lineTo(shape.x + shape.width, shape.y + shape.height);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const minX = Math.min(shape.x, shape.x + shape.width);
  const minY = Math.min(shape.y, shape.y + shape.height);
  const w = Math.abs(shape.width);
  const h = Math.abs(shape.height);
  if (w < 1 && h < 1) {
    ctx.restore();
    return;
  }

  ctx.beginPath();
  if (shape.kind === 'rect') {
    const r = Math.min(12, w * 0.18, h * 0.18);
    ctx.roundRect(minX, minY, w, h, r);
  } else if (shape.kind === 'diamond') {
    const cx = minX + w / 2;
    const cy = minY + h / 2;
    ctx.moveTo(cx, minY);
    ctx.lineTo(minX + w, cy);
    ctx.lineTo(cx, minY + h);
    ctx.lineTo(minX, cy);
    ctx.closePath();
  } else if (shape.kind === 'ellipse') {
    ctx.ellipse(minX + w / 2, minY + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  }

  if (hasFill) {
    ctx.fillStyle = shape.fillColor;
    ctx.globalAlpha = 0.65;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.stroke();

  // Centered optional label inside rect / diamond / ellipse
  if (shape.label && shape.label.trim()) {
    const fontSize = 15;
    const lineHeight = 20;
    const maxTextW = Math.max(36, w * (shape.kind === 'rect' ? 0.84 : 0.62));
    ctx.font = `500 ${fontSize}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = shape.labelColor || shape.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const wrapped: string[] = [];
    for (const para of shape.label.split('\n')) {
      const words = para.split(' ');
      let curr = '';
      for (const word of words) {
        const test = curr ? `${curr} ${word}` : word;
        if (ctx.measureText(test).width <= maxTextW || !curr) {
          curr = test;
        } else {
          wrapped.push(curr);
          curr = word;
        }
      }
      wrapped.push(curr);
    }

    const totalH = wrapped.length * lineHeight;
    const startY = minY + h / 2 - totalH / 2 + lineHeight / 2;
    const cx = minX + w / 2;
    for (let i = 0; i < wrapped.length; i++) {
      ctx.fillText(wrapped[i], cx, startY + i * lineHeight);
    }
  }

  ctx.restore();
}

export function getSelectionGroupBBox(
  selectedItems: SelectionItem[],
  content: BoardContent
): BBox | null {
  if (selectedItems.length === 0) return null;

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

  for (const item of selectedItems) {
    if (item.type === 'shape') {
      const sh = (content.shapes ?? []).find((s) => s.id === item.id);
      if (sh) {
        expand(
          Math.min(sh.x, sh.x + sh.width),
          Math.min(sh.y, sh.y + sh.height),
          Math.max(sh.x, sh.x + sh.width),
          Math.max(sh.y, sh.y + sh.height)
        );
      }
    } else if (item.type === 'arrow') {
      const a = content.arrows.find((ar) => ar.id === item.id);
      if (a) {
        expand(
          Math.min(a.from.x, a.to.x),
          Math.min(a.from.y, a.to.y),
          Math.max(a.from.x, a.to.x),
          Math.max(a.from.y, a.to.y)
        );
      }
    } else if (item.type === 'stroke') {
      const st = content.strokes.find((s) => s.id === item.id);
      if (st) {
        expand(st.bbox.minX, st.bbox.minY, st.bbox.maxX, st.bbox.maxY);
      }
    } else if (item.type === 'note') {
      const n = content.notes.find((nt) => nt.id === item.id);
      if (n) {
        expand(n.x, n.y, n.x + n.width, n.y + n.height);
      }
    }
  }

  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

export function drawMarqueeBox(
  ctx: CanvasRenderingContext2D,
  start: Point,
  end: Point,
  zoom: number
): void {
  const minX = Math.min(start.x, end.x);
  const minY = Math.min(start.y, end.y);
  const w = Math.abs(end.x - start.x);
  const h = Math.abs(end.y - start.y);
  if (w < 1 && h < 1) return;

  ctx.save();
  ctx.fillStyle = 'rgba(59, 98, 79, 0.09)';
  ctx.strokeStyle = '#3b624f';
  ctx.lineWidth = 1.25 / zoom;
  ctx.fillRect(minX, minY, w, h);
  ctx.strokeRect(minX, minY, w, h);
  ctx.restore();
}

export function drawLassoPolygon(
  ctx: CanvasRenderingContext2D,
  points: Point[],
  zoom: number
): void {
  if (points.length < 2) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(59, 98, 79, 0.10)';
  ctx.fill();
  ctx.strokeStyle = '#3b624f';
  ctx.lineWidth = 1.5 / zoom;
  ctx.setLineDash([6 / zoom, 4 / zoom]);
  ctx.stroke();
  ctx.restore();
}

export function drawSelectionOverlay(
  ctx: CanvasRenderingContext2D,
  selectedItems: SelectionItem[],
  content: BoardContent,
  zoom: number
): void {
  if (selectedItems.length === 0) return;

  const invZoom = 1 / zoom;
  const handleSize = 8 * invZoom;
  const half = handleSize / 2;
  const accent = '#3b624f';

  ctx.save();
  ctx.strokeStyle = accent;
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 1.5 * invZoom;

  // Single selected shape or arrow: crisp individual handles
  if (selectedItems.length === 1) {
    const only = selectedItems[0];

    if (only.type === 'arrow') {
      const arrow = content.arrows.find((a) => a.id === only.id);
      if (arrow) {
        for (const pt of [arrow.from, arrow.to]) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, handleSize * 0.62, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
      return;
    }

    if (only.type === 'shape') {
      const shape = (content.shapes ?? []).find((s) => s.id === only.id);
      if (!shape) {
        ctx.restore();
        return;
      }

      if (shape.kind === 'line') {
        const start = { x: shape.x, y: shape.y };
        const end = { x: shape.x + shape.width, y: shape.y + shape.height };
        for (const pt of [start, end]) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, handleSize * 0.62, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
        return;
      }

      const minX = Math.min(shape.x, shape.x + shape.width);
      const minY = Math.min(shape.y, shape.y + shape.height);
      const w = Math.abs(shape.width);
      const h = Math.abs(shape.height);
      const pad = 6 * invZoom;

      ctx.save();
      ctx.setLineDash([5 * invZoom, 4 * invZoom]);
      ctx.strokeRect(minX - pad, minY - pad, w + pad * 2, h + pad * 2);
      ctx.restore();

      const corners = [
        { x: minX - pad, y: minY - pad },
        { x: minX + w + pad, y: minY - pad },
        { x: minX + w + pad, y: minY + h + pad },
        { x: minX - pad, y: minY + h + pad },
      ];
      for (const c of corners) {
        ctx.beginPath();
        ctx.roundRect(c.x - half, c.y - half, handleSize, handleSize, 2 * invZoom);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (only.type === 'stroke') {
      const stroke = content.strokes.find((s) => s.id === only.id);
      if (stroke) {
        const pad = 6 * invZoom;
        ctx.save();
        ctx.setLineDash([5 * invZoom, 4 * invZoom]);
        ctx.strokeRect(
          stroke.bbox.minX - pad,
          stroke.bbox.minY - pad,
          stroke.bbox.maxX - stroke.bbox.minX + pad * 2,
          stroke.bbox.maxY - stroke.bbox.minY + pad * 2
        );
        ctx.restore();
      }
      ctx.restore();
      return;
    }

    // Single note renders its own selection ring in DOM
    ctx.restore();
    return;
  }

  // Multi-selection group bounding box
  const groupBox = getSelectionGroupBBox(selectedItems, content);
  if (groupBox) {
    const pad = 8 * invZoom;
    const x = groupBox.minX - pad;
    const y = groupBox.minY - pad;
    const w = groupBox.maxX - groupBox.minX + pad * 2;
    const h = groupBox.maxY - groupBox.minY + pad * 2;

    ctx.fillStyle = 'rgba(59, 98, 79, 0.05)';
    ctx.fillRect(x, y, w, h);
    ctx.setLineDash([6 * invZoom, 4 * invZoom]);
    ctx.strokeRect(x, y, w, h);
  }

  ctx.restore();
}

// Fast CanvasPattern dot grid (single fillRect instead of thousands of arc() calls)
let cachedGridCanvas: HTMLCanvasElement | null = null;
let cachedGridKey = '';

export function drawDotGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera
): void {
  let step = 32;
  while (step * camera.zoom < 18) step *= 2;
  while (step * camera.zoom > 72) step /= 2;

  const tileSize = Math.max(12, Math.round(step * camera.zoom));
  const radius = Math.max(0.9, Math.min(1.6, camera.zoom * 1.35));
  const key = `${tileSize}:${radius.toFixed(2)}`;

  if (!cachedGridCanvas || cachedGridKey !== key) {
    const tile = document.createElement('canvas');
    tile.width = tileSize;
    tile.height = tileSize;
    const tctx = tile.getContext('2d');
    if (tctx) {
      tctx.fillStyle = 'rgba(25, 40, 33, 0.14)';
      tctx.beginPath();
      tctx.arc(tileSize / 2, tileSize / 2, radius, 0, Math.PI * 2);
      tctx.fill();
    }
    cachedGridCanvas = tile;
    cachedGridKey = key;
  }

  const pattern = ctx.createPattern(cachedGridCanvas, 'repeat');
  if (!pattern) return;

  const offsetX = ((camera.x % tileSize) + tileSize) % tileSize;
  const offsetY = ((camera.y % tileSize) + tileSize) % tileSize;

  ctx.save();
  ctx.translate(offsetX - tileSize / 2, offsetY - tileSize / 2);
  ctx.fillStyle = pattern;
  ctx.fillRect(
    -tileSize,
    -tileSize,
    width + tileSize * 2,
    height + tileSize * 2
  );
  ctx.restore();
}
