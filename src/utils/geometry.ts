import type {
  ArrowNode,
  BBox,
  Camera,
  Point,
  ShapeNode,
  Stroke,
  StrokePoint,
} from '../types/board';

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function screenToWorld(sx: number, sy: number, camera: Camera): Point {
  return {
    x: (sx - camera.x) / camera.zoom,
    y: (sy - camera.y) / camera.zoom,
  };
}

export function worldToScreen(wx: number, wy: number, camera: Camera): Point {
  return {
    x: wx * camera.zoom + camera.x,
    y: wy * camera.zoom + camera.y,
  };
}

export function computePointsBBox(points: StrokePoint[], pad = 4): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  return {
    minX: minX - pad,
    minY: minY - pad,
    maxX: maxX + pad,
    maxY: maxY + pad,
  };
}

export function rectsIntersect(a: BBox, b: BBox): boolean {
  return !(
    a.maxX < b.minX ||
    a.minX > b.maxX ||
    a.maxY < b.minY ||
    a.minY > b.maxY
  );
}

export function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function strokeHitsPoint(
  stroke: Stroke,
  wx: number,
  wy: number,
  radius: number
): boolean {
  const pad = radius + stroke.size * 0.6;
  if (
    wx < stroke.bbox.minX - pad ||
    wx > stroke.bbox.maxX + pad ||
    wy < stroke.bbox.minY - pad ||
    wy > stroke.bbox.maxY + pad
  ) {
    return false;
  }

  const pts = stroke.points;
  if (pts.length === 0) return false;
  if (pts.length === 1) {
    return Math.hypot(wx - pts[0][0], wy - pts[0][1]) <= pad;
  }

  for (let i = 1; i < pts.length; i++) {
    const dist = pointToSegmentDistance(
      wx,
      wy,
      pts[i - 1][0],
      pts[i - 1][1],
      pts[i][0],
      pts[i][1]
    );
    if (dist <= pad) return true;
  }
  return false;
}

export function arrowHitsPoint(
  arrow: ArrowNode,
  wx: number,
  wy: number,
  radius: number
): boolean {
  const dist = pointToSegmentDistance(
    wx,
    wy,
    arrow.from.x,
    arrow.from.y,
    arrow.to.x,
    arrow.to.y
  );
  return dist <= radius + arrow.strokeWidth + 4;
}

export function getShapeBBox(shape: ShapeNode): BBox {
  const x1 = shape.x;
  const y1 = shape.y;
  const x2 = shape.x + shape.width;
  const y2 = shape.y + shape.height;
  const pad = shape.strokeWidth + 4;
  return {
    minX: Math.min(x1, x2) - pad,
    minY: Math.min(y1, y2) - pad,
    maxX: Math.max(x1, x2) + pad,
    maxY: Math.max(y1, y2) + pad,
  };
}

export function shapeHitsPoint(
  shape: ShapeNode,
  wx: number,
  wy: number,
  radius: number
): boolean {
  const tol = radius + shape.strokeWidth * 0.6 + 4;

  if (shape.kind === 'line') {
    const dist = pointToSegmentDistance(
      wx,
      wy,
      shape.x,
      shape.y,
      shape.x + shape.width,
      shape.y + shape.height
    );
    return dist <= tol;
  }

  const minX = Math.min(shape.x, shape.x + shape.width);
  const maxX = Math.max(shape.x, shape.x + shape.width);
  const minY = Math.min(shape.y, shape.y + shape.height);
  const maxY = Math.max(shape.y, shape.y + shape.height);
  const w = maxX - minX;
  const h = maxY - minY;
  if (w < 1 || h < 1) return false;

  if (
    wx < minX - tol ||
    wx > maxX + tol ||
    wy < minY - tol ||
    wy > maxY + tol
  ) {
    return false;
  }

  const filled = shape.fillColor && shape.fillColor !== 'transparent';

  if (shape.kind === 'rect') {
    if (filled && wx >= minX && wx <= maxX && wy >= minY && wy <= maxY) {
      return true;
    }
    return (
      pointToSegmentDistance(wx, wy, minX, minY, maxX, minY) <= tol ||
      pointToSegmentDistance(wx, wy, maxX, minY, maxX, maxY) <= tol ||
      pointToSegmentDistance(wx, wy, maxX, maxY, minX, maxY) <= tol ||
      pointToSegmentDistance(wx, wy, minX, maxY, minX, minY) <= tol
    );
  }

  if (shape.kind === 'diamond') {
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    if (filled) {
      const norm = Math.abs(wx - cx) / (w / 2) + Math.abs(wy - cy) / (h / 2);
      if (norm <= 1) return true;
    }
    return (
      pointToSegmentDistance(wx, wy, cx, minY, maxX, cy) <= tol ||
      pointToSegmentDistance(wx, wy, maxX, cy, cx, maxY) <= tol ||
      pointToSegmentDistance(wx, wy, cx, maxY, minX, cy) <= tol ||
      pointToSegmentDistance(wx, wy, minX, cy, cx, minY) <= tol
    );
  }

  // ellipse
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = w / 2;
  const ry = h / 2;
  const nx = (wx - cx) / rx;
  const ny = (wy - cy) / ry;
  const normDist = Math.hypot(nx, ny);
  if (filled && normDist <= 1) return true;
  // Approximate pixel distance from ellipse perimeter
  const avgR = (rx + ry) / 2;
  return Math.abs(normDist - 1) * avgR <= tol;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Standard ray-casting point-in-polygon test for freeform Lasso selection.
 */
export function pointInPolygon(pt: Point, polygon: Point[]): boolean {
  const n = polygon.length;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
