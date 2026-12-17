import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import {
  ArrowLeft,
  Check,
  Maximize2,
  Scan,
  Sparkles,
} from 'lucide-react';
import type { CV, Corners } from '../types/scanner';
import {
  detectCorners,
  getDefaultCorners,
  warpDocument,
} from '../utils/scannerEngine';

interface CropEditorProps {
  cv: CV | null;
  sourceCanvas: HTMLCanvasElement;
  initialCorners: Corners;
  onCornersChange: (corners: Corners) => void;
  onApplyCrop: (croppedCanvas: HTMLCanvasElement, corners: Corners) => void;
  onBack: () => void;
}

const CORNER_LABELS = ['TL', 'TR', 'BR', 'BL'] as const;
const LOUPE_SIZE = 124;
const LOUPE_ZOOM = 2.4;

export const CropEditor: React.FC<CropEditorProps> = ({
  cv,
  sourceCanvas,
  initialCorners,
  onCornersChange,
  onApplyCrop,
  onBack,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [corners, setCorners] = useState<Corners>(initialCorners);
  const [activeCorner, setActiveCorner] = useState<number | null>(null);
  const [displaySize, setDisplaySize] = useState<{ w: number; h: number }>({
    w: 320,
    h: 420,
  });
  const [isWarping, setIsWarping] = useState(false);

  const naturalW = sourceCanvas.width;
  const naturalH = sourceCanvas.height;

  // Keep local corners synced if parent re-runs auto-detection
  useEffect(() => {
    setCorners(initialCorners);
  }, [initialCorners]);

  // Fit the image cleanly inside the available viewport stage
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const updateSize = () => {
      const rect = stage.getBoundingClientRect();
      const pad = 24;
      const availW = Math.max(120, rect.width - pad);
      const availH = Math.max(180, rect.height - pad);
      const scale = Math.min(availW / naturalW, availH / naturalH, 1);
      setDisplaySize({
        w: Math.max(1, Math.round(naturalW * scale)),
        h: Math.max(1, Math.round(naturalH * scale)),
      });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [naturalW, naturalH]);

  // Paint sourceCanvas onto the visible preview canvas at full devicePixelRatio for sharp rendering
  useEffect(() => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.max(1, Math.round(displaySize.w * dpr));
    canvas.height = Math.max(1, Math.round(displaySize.h * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, displaySize.w, displaySize.h);
  }, [sourceCanvas, displaySize]);

  // Paint magnifying loupe while dragging a corner (HiDPI-aware)
  useEffect(() => {
    if (activeCorner === null) return;
    const loupe = loupeCanvasRef.current;
    if (!loupe) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    loupe.width = Math.round(LOUPE_SIZE * dpr);
    loupe.height = Math.round(LOUPE_SIZE * dpr);
    const ctx = loupe.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pt = corners[activeCorner];
    const srcSpan = LOUPE_SIZE / LOUPE_ZOOM;
    const sx = pt.x - srcSpan / 2;
    const sy = pt.y - srcSpan / 2;

    ctx.clearRect(0, 0, LOUPE_SIZE, LOUPE_SIZE);
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, LOUPE_SIZE, LOUPE_SIZE);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      sourceCanvas,
      sx,
      sy,
      srcSpan,
      srcSpan,
      0,
      0,
      LOUPE_SIZE,
      LOUPE_SIZE
    );

    // Draw crosshair in the center of the loupe
    const mid = LOUPE_SIZE / 2;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(mid - 14, mid);
    ctx.lineTo(mid + 14, mid);
    ctx.moveTo(mid, mid - 14);
    ctx.lineTo(mid, mid + 14);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(mid, mid, 4, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }, [activeCorner, corners, sourceCanvas]);

  const mapClientToNatural = useCallback(
    (clientX: number, clientY: number) => {
      const el = overlayRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const scaleX = naturalW / rect.width;
      const scaleY = naturalH / rect.height;

      const x = Math.max(0, Math.min(naturalW, (clientX - rect.left) * scaleX));
      const y = Math.max(0, Math.min(naturalH, (clientY - rect.top) * scaleY));
      return { x, y };
    },
    [naturalW, naturalH]
  );

  const handlePointerDown = (index: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setActiveCorner(index);
    if (Capacitor.isNativePlatform()) {
      void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (activeCorner === null) return;
    e.preventDefault();
    const mapped = mapClientToNatural(e.clientX, e.clientY);
    if (!mapped) return;

    setCorners((prev) => {
      const next: Corners = [...prev] as Corners;
      next[activeCorner] = mapped;
      onCornersChange(next);
      return next;
    });
  };

  const handlePointerUp = () => {
    setActiveCorner(null);
  };

  const handleAutoDetect = () => {
    if (!cv) return;
    const detected = detectCorners(cv, sourceCanvas);
    setCorners(detected);
    onCornersChange(detected);
  };

  const handleResetInset = () => {
    const fallback = getDefaultCorners(naturalW, naturalH);
    setCorners(fallback);
    onCornersChange(fallback);
  };

  const handleApply = () => {
    if (!cv) return;
    setIsWarping(true);
    // Yield a frame so spinner renders before synchronous WASM warp
    requestAnimationFrame(() => {
      try {
        const warped = warpDocument(cv, sourceCanvas, corners);
        onApplyCrop(warped, corners);
      } finally {
        setIsWarping(false);
      }
    });
  };

  // Scale factor from natural image coordinates to displayed CSS pixels
  const pxScale = displaySize.w > 0 ? naturalW / displaySize.w : 1;
  const strokeWidth = Math.max(1.5, 2.2 * pxScale);
  const handleRadius = Math.max(8, 12 * pxScale);
  const hitRadius = Math.max(20, 26 * pxScale);

  const polygonPoints = corners.map((p) => `${p.x},${p.y}`).join(' ');

  // Place loupe on the opposite side of the active corner so user's finger doesn't occlude it
  const loupeOnRight =
    activeCorner !== null && corners[activeCorner].x < naturalW / 2;

  return (
    <div className="flex flex-col h-full w-full max-w-5xl mx-auto">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-900/90 border-b border-slate-800 rounded-t-2xl">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleAutoDetect}
            disabled={!cv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-sky-400" />
            Auto-Detect
          </button>
          <button
            type="button"
            onClick={handleResetInset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
          >
            <Maximize2 className="w-4 h-4 text-slate-400" />
            Reset Box
          </button>
        </div>
      </div>

      {/* Interactive Crop Stage */}
      <div
        ref={stageRef}
        className="relative flex-1 min-h-[360px] sm:min-h-[480px] bg-slate-950 flex items-center justify-center overflow-hidden select-none p-3"
      >
        <div
          ref={overlayRef}
          style={{ width: displaySize.w, height: displaySize.h }}
          className="relative shadow-2xl rounded-sm overflow-visible touch-none"
        >
          <canvas
            ref={displayCanvasRef}
            className="block w-full h-full rounded-sm pointer-events-none"
          />

          {/* SVG Perspective Quad & Draggable Corner Handles */}
          <svg
            viewBox={`0 0 ${naturalW} ${naturalH}`}
            className="absolute inset-0 w-full h-full overflow-visible touch-none"
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          >
            <defs>
              <mask id="crop-cutout-mask">
                <rect x="0" y="0" width={naturalW} height={naturalH} fill="white" />
                <polygon points={polygonPoints} fill="black" />
              </mask>
            </defs>

            {/* Dimmed area outside selected document */}
            <rect
              x="0"
              y="0"
              width={naturalW}
              height={naturalH}
              fill="rgba(2, 6, 23, 0.58)"
              mask="url(#crop-cutout-mask)"
              className="pointer-events-none"
            />

            {/* Connecting border lines */}
            <polygon
              points={polygonPoints}
              fill="rgba(56, 189, 248, 0.08)"
              stroke="#38bdf8"
              strokeWidth={strokeWidth}
              strokeLinejoin="round"
              className="pointer-events-none"
            />

            {/* 4 Draggable Corner Handles */}
            {corners.map((pt, idx) => {
              const isActive = activeCorner === idx;
              return (
                <g
                  key={CORNER_LABELS[idx]}
                  transform={`translate(${pt.x}, ${pt.y})`}
                  onPointerDown={handlePointerDown(idx)}
                  className="cursor-grab active:cursor-grabbing"
                >
                  {/* Invisible generous touch hit-target */}
                  <circle r={hitRadius} fill="transparent" />
                  {/* Outer highlight ring */}
                  <circle
                    r={isActive ? handleRadius * 1.45 : handleRadius}
                    fill={
                      isActive
                        ? 'rgba(56, 189, 248, 0.35)'
                        : 'rgba(15, 23, 42, 0.72)'
                    }
                    stroke={isActive ? '#ffffff' : '#38bdf8'}
                    strokeWidth={strokeWidth * 1.15}
                  />
                  {/* Center precision dot */}
                  <circle
                    r={Math.max(2.5, 3.2 * pxScale)}
                    fill={isActive ? '#38bdf8' : '#ffffff'}
                    className="pointer-events-none"
                  />
                </g>
              );
            })}
          </svg>
        </div>

        {/* Magnifying Loupe while dragging */}
        {activeCorner !== null && (
          <div
            className={`pointer-events-none absolute top-4 ${
              loupeOnRight ? 'right-4' : 'left-4'
            } flex flex-col items-center gap-1 z-20`}
          >
            <div className="rounded-full p-1 bg-slate-900/90 border-2 border-sky-400 shadow-2xl">
              <canvas
                ref={loupeCanvasRef}
                style={{ width: LOUPE_SIZE, height: LOUPE_SIZE }}
                className="block rounded-full"
              />
            </div>
            <span className="px-2 py-0.5 rounded-full bg-slate-900/90 border border-slate-700 text-[11px] font-semibold text-sky-300">
              Corner {CORNER_LABELS[activeCorner]}
            </span>
          </div>
        )}
      </div>

      {/* Bottom Action Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3.5 bg-slate-900/95 border-t border-slate-800 rounded-b-2xl">
        <p className="text-xs sm:text-sm text-slate-400 flex items-center gap-2">
          <Scan className="w-4 h-4 text-sky-400 shrink-0" />
          Drag the 4 corner handles to align the document edges
        </p>

        <button
          type="button"
          onClick={handleApply}
          disabled={!cv || isWarping}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 active:bg-sky-600 disabled:opacity-50 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition-colors cursor-pointer"
        >
          {isWarping ? (
            <>
              <span className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
              Straightening…
            </>
          ) : (
            <>
              <Check className="w-4 h-4" />
              Apply Crop
            </>
          )}
        </button>
      </div>
    </div>
  );
};
