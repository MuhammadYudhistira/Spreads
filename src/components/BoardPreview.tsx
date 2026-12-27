import React, { useEffect, useRef } from 'react';
import type { BoardContent } from '../types/board';
import { drawArrow, drawShape, drawStroke } from '../canvas/strokeRenderer';

interface BoardPreviewProps {
  content: BoardContent;
  variant?: 'card' | 'hero';
}

export const BoardPreview: React.FC<BoardPreviewProps> = ({
  content,
  variant = 'card',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isEmpty =
    content.chapters.length === 0 &&
    content.pages.length === 0 &&
    content.strokes.length === 0 &&
    content.notes.length === 0 &&
    content.arrows.length === 0 &&
    (content.shapes?.length ?? 0) === 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cssW = variant === 'hero' ? 680 : 400;
    const cssH = variant === 'hero' ? 380 : 232;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = cssW * dpr;
    canvas.height = cssH * dpr;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Warm ivory-sage studio paper gradient
    const bgGrad = ctx.createLinearGradient(0, 0, cssW, cssH);
    bgGrad.addColorStop(0, '#f9f8f4');
    bgGrad.addColorStop(1, '#eef2ed');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    // Fine drafting dot matrix
    ctx.fillStyle = 'rgba(25, 40, 33, 0.11)';
    const grid = variant === 'hero' ? 20 : 16;
    for (let x = grid; x < cssW; x += grid) {
      for (let y = grid; y < cssH; y += grid) {
        ctx.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
      }
    }

    if (isEmpty) {
      // Minimal architectural drafting sheet illustration for a fresh desk
      const padX = cssW * 0.16;
      const padY = cssH * 0.2;
      const sheetW = cssW - padX * 2;
      const sheetH = cssH - padY * 2;

      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.strokeStyle = '#d8e0da';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(padX, padY, sheetW, sheetH, 6);
      ctx.fill();
      ctx.stroke();

      // Forest-green spine accent on sample sheet
      ctx.fillStyle = '#3b624f';
      ctx.beginPath();
      ctx.roundRect(padX, padY, 3.5, sheetH, [6, 0, 0, 6]);
      ctx.fill();

      // Faint ruled page placeholder & margin divider
      const midX = padX + sheetW * 0.56;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#c8d4cc';
      ctx.beginPath();
      ctx.moveTo(midX, padY + 14);
      ctx.lineTo(midX, padY + sheetH - 14);
      ctx.stroke();
      ctx.setLineDash([]);

      // Subtle sage-mint ink flourish in margin
      ctx.strokeStyle = 'rgba(122, 175, 145, 0.65)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(midX + 14, padY + sheetH * 0.42);
      ctx.quadraticCurveTo(
        midX + sheetW * 0.18,
        padY + sheetH * 0.3,
        midX + sheetW * 0.32,
        padY + sheetH * 0.44
      );
      ctx.stroke();

      // Subtle ruled lines on the left "page"
      ctx.fillStyle = '#e2e8e4';
      const lineX = padX + 18;
      const lineMaxW = midX - lineX - 16;
      for (let i = 0; i < 4; i++) {
        const y = padY + 24 + i * (variant === 'hero' ? 22 : 14);
        const w = lineMaxW * (i === 0 ? 0.62 : i === 3 ? 0.78 : 1);
        ctx.fillRect(lineX, y, Math.max(12, w), variant === 'hero' ? 4 : 3);
      }
      ctx.restore();
      return;
    }

    // Compute world bounds across all items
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
    for (const a of content.arrows) {
      expand(
        Math.min(a.from.x, a.to.x),
        Math.min(a.from.y, a.to.y),
        Math.max(a.from.x, a.to.x),
        Math.max(a.from.y, a.to.y)
      );
    }
    for (const sh of content.shapes ?? []) {
      expand(
        Math.min(sh.x, sh.x + sh.width),
        Math.min(sh.y, sh.y + sh.height),
        Math.max(sh.x, sh.x + sh.width),
        Math.max(sh.y, sh.y + sh.height)
      );
    }

    if (!Number.isFinite(minX)) return;

    const worldW = Math.max(240, maxX - minX);
    const worldH = Math.max(160, maxY - minY);
    const pad = variant === 'hero' ? 28 : 20;
    const scale = Math.min((cssW - pad * 2) / worldW, (cssH - pad * 2) / worldH);
    const offsetX = (cssW - worldW * scale) / 2 - minX * scale;
    const offsetY = (cssH - worldH * scale) / 2 - minY * scale;

    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // 1. Chapter sheets with colored left book-spine bar
    for (const ch of content.chapters) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(1 / scale, 2);
      ctx.beginPath();
      ctx.roundRect(ch.x, ch.y, ch.width, ch.height, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = ch.color;
      ctx.fillRect(ch.x, ch.y, Math.max(4 / scale, 8), ch.height);
      ctx.restore();
    }

    // 2. Miniature PDF pages
    for (const p of content.pages) {
      ctx.save();
      ctx.shadowColor = 'rgba(20, 24, 31, 0.08)';
      ctx.shadowBlur = 6 / scale;
      ctx.shadowOffsetY = 2 / scale;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(p.x, p.y, p.width, p.height);
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = 'rgba(20, 24, 31, 0.16)';
      ctx.lineWidth = Math.max(0.75 / scale, 1.5);
      ctx.strokeRect(p.x, p.y, p.width, p.height);

      if (p.width * scale >= 14) {
        ctx.fillStyle = '#e2e8f0';
        const linePad = p.width * 0.14;
        const lineW = p.width - linePad * 2;
        const lineH = Math.max(1.8 / scale, p.height * 0.022);
        for (let row = 0; row < 5; row++) {
          const ly = p.y + p.height * (0.18 + row * 0.13);
          const factor = row === 0 ? 0.55 : row === 4 ? 0.72 : 1;
          ctx.fillRect(p.x + linePad, ly, lineW * factor, lineH);
        }
      }
      ctx.restore();
    }

    // 3. Shapes
    for (const sh of content.shapes ?? []) {
      drawShape(ctx, sh);
    }

    // 4. Highlighters & Pen strokes
    for (const s of content.strokes) {
      if (s.tool === 'highlighter') drawStroke(ctx, s);
    }
    for (const s of content.strokes) {
      if (s.tool === 'pen') drawStroke(ctx, s);
    }

    // 5. Arrows
    for (const a of content.arrows) {
      drawArrow(ctx, a);
    }

    // 6. Sticky notes & floating text silhouettes
    for (const n of content.notes) {
      ctx.save();
      if (n.variant === 'text') {
        ctx.fillStyle = n.color || '#192821';
        ctx.globalAlpha = 0.72;
        const barH = Math.max(3 / scale, 12);
        ctx.fillRect(n.x, n.y + barH * 0.4, Math.min(n.width * 0.75, 160), barH);
      } else {
        ctx.fillStyle = n.color || '#fef9c3';
        ctx.strokeStyle = 'rgba(20, 24, 31, 0.18)';
        ctx.lineWidth = Math.max(0.8 / scale, 1.5);
        ctx.fillRect(n.x, n.y, n.width, n.height);
        ctx.strokeRect(n.x, n.y, n.width, n.height);
      }
      ctx.restore();
    }

    ctx.restore();
  }, [content, isEmpty, variant]);

  return (
    <div
      className={`relative w-full overflow-hidden bg-[#f3f4f0] ${
        variant === 'hero' ? 'h-full min-h-[250px]' : 'aspect-[16/9.5]'
      }`}
    >
      <canvas
        ref={canvasRef}
        className="w-full h-full block object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02]"
      />
      {isEmpty && (
        <div className="absolute bottom-3 right-3 pointer-events-none">
          <span className="text-[11px] font-medium text-[#576a60] bg-[#f9f8f4]/95 px-2 py-0.5 rounded-[4px] border border-[#e7ece8]">
            Fresh sheet
          </span>
        </div>
      )}
    </div>
  );
};
