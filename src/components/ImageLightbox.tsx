import { useEffect, useRef, useState } from 'react';
import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useBackHandler } from '../utils/backHandler';
import { hapticLight } from '../utils/haptics';

interface ImageLightboxProps {
  src: string | null;
  alt?: string;
  onClose: () => void;
}

function getTouchDistance(t1: React.Touch, t2: React.Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

export function ImageLightbox({ src, alt = '错题大图预览', onClose }: ImageLightboxProps) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const lastTapRef = useRef(0);
  const pinchRef = useRef({ active: false, startDist: 0, startScale: 1 });
  const dragRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    moved: false,
  });

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setIsDragging(false);
  }, [src]);

  useBackHandler(Boolean(src), () => {
    onClose();
  });

  if (!src) return null;

  const resetZoom = () => {
    void hapticLight();
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const toggleDoubleZoom = () => {
    void hapticLight();
    if (scale > 1.1) {
      setScale(1);
      setOffset({ x: 0, y: 0 });
    } else {
      setScale(2.2);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      pinchRef.current = {
        active: true,
        startDist: Math.max(1, dist),
        startScale: scale,
      };
      dragRef.current.active = false;
      setIsDragging(false);
      return;
    }

    if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        toggleDoubleZoom();
        return;
      }
      lastTapRef.current = now;

      if (scale > 1.02) {
        dragRef.current = {
          active: true,
          startX: e.touches[0].clientX,
          startY: e.touches[0].clientY,
          origX: offset.x,
          origY: offset.y,
          moved: false,
        };
        setIsDragging(true);
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchRef.current.active) {
      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const nextScale = Math.min(
        4,
        Math.max(1, pinchRef.current.startScale * (dist / pinchRef.current.startDist)),
      );
      setScale(nextScale);
      if (nextScale <= 1.02) {
        setOffset({ x: 0, y: 0 });
      }
      return;
    }

    if (e.touches.length === 1 && dragRef.current.active && scale > 1.02) {
      const dx = e.touches[0].clientX - dragRef.current.startX;
      const dy = e.touches[0].clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        dragRef.current.moved = true;
      }
      setOffset({
        x: dragRef.current.origX + dx,
        y: dragRef.current.origY + dy,
      });
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchRef.current.active = false;
    }
    if (e.touches.length === 0) {
      dragRef.current.active = false;
      setIsDragging(false);
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (scale <= 1.02) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || scale <= 1.02) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      dragRef.current.moved = true;
    }
    setOffset({
      x: dragRef.current.origX + dx,
      y: dragRef.current.origY + dy,
    });
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
    setIsDragging(false);
  };

  const handleBackdropClick = () => {
    if (dragRef.current.moved) {
      dragRef.current.moved = false;
      return;
    }
    if (scale <= 1.02) {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="图片沉浸预览"
      className="animate-fade-in fixed inset-0 z-[80] flex flex-col bg-black/92 backdrop-blur-md safe-top safe-bottom"
      onClick={handleBackdropClick}
    >
      {/* Top Toolbar */}
      <div
        className="relative z-10 flex items-center justify-between px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium tabular-nums">
            {scale.toFixed(1)}x
          </span>
          {scale > 1.02 && (
            <button
              type="button"
              onClick={resetZoom}
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/90 active:scale-95"
            >
              <RotateCcw className="h-3 w-3" />
              重置
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleDoubleZoom}
            aria-label={scale > 1.1 ? '缩小至 1x' : '放大至 2.2x'}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white active:scale-95"
          >
            {scale > 1.1 ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭预览"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Zoomable Canvas */}
      <div
        className="flex flex-1 touch-none items-center justify-center overflow-hidden px-3"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={(e) => {
          e.stopPropagation();
          toggleDoubleZoom();
        }}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          onClick={(e) => {
            if (scale > 1.02) {
              e.stopPropagation();
            }
          }}
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
            transition: isDragging ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="max-h-[82vh] max-w-full select-none rounded-xl object-contain"
        />
      </div>

      {/* Bottom Hint */}
      <div className="pb-4 text-center text-[11px] text-white/55">
        {scale > 1.02 ? '单指拖拽平移 · 双击还原 1x' : '双击或双指捏合缩放 · 点击空白处关闭'}
      </div>
    </div>
  );
}
