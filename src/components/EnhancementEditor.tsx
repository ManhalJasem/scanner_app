import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  CheckCircle2,
  Contrast,
  Crop,
  Download,
  FileText,
  Image as ImageIcon,
  Pencil,
  RotateCw,
  ScanLine,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Undo2,
} from 'lucide-react';
import type {
  CV,
  EnhancementOptions,
  FilterType,
  RotationDegrees,
} from '../types/scanner';
import { applyFilter } from '../utils/scannerEngine';
import {
  exportAsJPG,
  exportAsPDF,
  exportAsPNG,
  shareAsPDF,
} from '../utils/exportUtils';

interface EnhancementEditorProps {
  cv: CV | null;
  croppedCanvas: HTMLCanvasElement;
  fileName: string;
  onFileNameChange: (name: string) => void;
  onAdjustCrop: () => void;
  onNewScan: () => void;
}

const FILTER_OPTIONS: Array<{
  id: FilterType;
  label: string;
  description: string;
}> = [
  { id: 'original', label: 'Original', description: 'Raw cropped image' },
  {
    id: 'magic',
    label: 'Magic',
    description: 'Shadow removal (Color)',
  },
  {
    id: 'grayscale',
    label: 'Grayscale',
    description: 'Clean grayscale + CLAHE',
  },
  {
    id: 'bw',
    label: 'B&W Scan',
    description: 'Crisp adaptive threshold',
  },
];

export const EnhancementEditor: React.FC<EnhancementEditorProps> = ({
  cv,
  croppedCanvas,
  fileName,
  onFileNameChange,
  onAdjustCrop,
  onNewScan,
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const processedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [options, setOptions] = useState<EnhancementOptions>({
    filter: 'magic',
    rotation: 0,
    brightness: 0,
    contrast: 0,
  });
  const [isProcessing, setIsProcessing] = useState(false);
  const [showAdjustments, setShowAdjustments] = useState(false);
  const [exportToast, setExportToast] = useState<string | null>(null);
  const [outputDims, setOutputDims] = useState<{ w: number; h: number }>({
    w: croppedCanvas.width,
    h: croppedCanvas.height,
  });

  // Re-run non-destructive OpenCV filter pipeline whenever options or base crop change
  useEffect(() => {
    if (!cv) return;
    let cancelled = false;
    setIsProcessing(true);

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      try {
        const resultCanvas = applyFilter(cv, croppedCanvas, options);
        if (cancelled) return;

        processedCanvasRef.current = resultCanvas;
        setOutputDims({ w: resultCanvas.width, h: resultCanvas.height });

        const preview = previewCanvasRef.current;
        if (preview) {
          preview.width = resultCanvas.width;
          preview.height = resultCanvas.height;
          const ctx = preview.getContext('2d');
          if (ctx) {
            ctx.drawImage(resultCanvas, 0, 0);
          }
        }
      } finally {
        if (!cancelled) setIsProcessing(false);
      }
    }, 35);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cv, croppedCanvas, options]);

  const handleRotate = () => {
    setOptions((prev) => ({
      ...prev,
      rotation: ((prev.rotation + 90) % 360) as RotationDegrees,
    }));
  };

  const handleResetSliders = () => {
    setOptions((prev) => ({ ...prev, brightness: 0, contrast: 0 }));
  };

  const showExportFeedback = (message: string) => {
    setExportToast(message);
    window.setTimeout(() => {
      setExportToast((curr) => (curr === message ? null : curr));
    }, 3200);
  };

  const handleExport = async (format: 'pdf' | 'jpg' | 'png') => {
    const target = processedCanvasRef.current ?? croppedCanvas;
    try {
      const result =
        format === 'pdf'
          ? await exportAsPDF(target, fileName)
          : format === 'jpg'
            ? await exportAsJPG(target, fileName)
            : await exportAsPNG(target, fileName);

      showExportFeedback(
        result.savedPath
          ? `Saved to ${result.savedPath}`
          : `Saved ${result.filename}`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/cancel/i.test(msg)) {
        showExportFeedback(`Export failed: ${msg}`);
      }
    }
  };

  const handleSharePdf = async () => {
    const target = processedCanvasRef.current ?? croppedCanvas;
    try {
      await shareAsPDF(target, fileName);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/cancel/i.test(msg)) {
        showExportFeedback('Share failed');
      }
    }
  };

  return (
    <div className="flex flex-col h-full w-full max-w-5xl mx-auto">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-900/90 border-b border-slate-800 rounded-t-2xl">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onAdjustCrop}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
          >
            <Crop className="w-4 h-4 text-sky-400" />
            Adjust Crop
          </button>
          <button
            type="button"
            onClick={onNewScan}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <ScanLine className="w-4 h-4" />
            New Scan
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline text-xs text-slate-400 font-mono">
            {outputDims.w} × {outputDims.h}px
          </span>
          <button
            type="button"
            onClick={handleRotate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
          >
            <RotateCw className="w-4 h-4 text-sky-400" />
            Rotate 90°
          </button>
          <button
            type="button"
            onClick={() => setShowAdjustments((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
              showAdjustments ||
              options.brightness !== 0 ||
              options.contrast !== 0
                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span className="hidden sm:inline">Adjust</span>
          </button>
        </div>
      </div>

      {/* Document Preview Stage */}
      <div className="relative flex-1 min-h-[320px] sm:min-h-[440px] bg-slate-950 flex items-center justify-center p-4 overflow-hidden">
        <canvas
          ref={previewCanvasRef}
          className="max-w-full max-h-[56vh] w-auto h-auto object-contain rounded shadow-2xl ring-1 ring-white/10"
        />

        {isProcessing && (
          <div className="absolute top-3 right-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/90 border border-slate-700 text-xs font-medium text-sky-300 shadow-lg">
            <span className="w-3.5 h-3.5 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
            Enhancing…
          </div>
        )}

        {exportToast && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-sm font-medium text-emerald-200 backdrop-blur-md shadow-xl">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            {exportToast}
          </div>
        )}
      </div>

      {/* Controls & Export Dock */}
      <div className="bg-slate-900/95 border-t border-slate-800 rounded-b-2xl p-4 space-y-4">
        {/* Optional Brightness & Contrast Sliders */}
        {showAdjustments && (
          <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Fine-Tune Exposure
              </span>
              {(options.brightness !== 0 || options.contrast !== 0) && (
                <button
                  type="button"
                  onClick={handleResetSliders}
                  className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Reset
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    Brightness
                  </span>
                  <span className="font-mono text-slate-400">
                    {options.brightness > 0
                      ? `+${options.brightness}`
                      : options.brightness}
                  </span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={1}
                  value={options.brightness}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      brightness: Number(e.target.value),
                    }))
                  }
                  className="w-full scanner-slider"
                />
              </label>

              <label className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Contrast className="w-3.5 h-3.5 text-sky-400" />
                    Contrast
                  </span>
                  <span className="font-mono text-slate-400">
                    {options.contrast > 0
                      ? `+${options.contrast}`
                      : options.contrast}
                  </span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={1}
                  value={options.contrast}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      contrast: Number(e.target.value),
                    }))
                  }
                  className="w-full scanner-slider"
                />
              </label>
            </div>
          </div>
        )}

        {/* Filter Preset Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {FILTER_OPTIONS.map((preset) => {
            const selected = options.filter === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() =>
                  setOptions((prev) => ({ ...prev, filter: preset.id }))
                }
                className={`flex flex-col items-start p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                  selected
                    ? 'bg-sky-500/15 border-sky-400 text-white shadow-sm shadow-sky-500/10'
                    : 'bg-slate-800/70 border-slate-700/80 text-slate-300 hover:bg-slate-800 hover:border-slate-600'
                }`}
              >
                <span className="text-sm font-semibold flex items-center gap-1.5">
                  {preset.id === 'magic' && (
                    <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                  )}
                  {preset.label}
                </span>
                <span className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                  {preset.description}
                </span>
              </button>
            );
          })}
        </div>

        {/* File Name Input & Export Buttons */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 pt-2 border-t border-slate-800">
          <label className="flex items-center gap-2 flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-950/80 border border-slate-700/80 focus-within:border-sky-400 transition-colors">
            <Pencil className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="sr-only">Export file name</span>
            <input
              type="text"
              value={fileName}
              onChange={(e) => onFileNameChange(e.target.value)}
              placeholder="document_scan"
              aria-label="Export file name"
              className="w-full min-w-0 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </label>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleExport('png')}
              disabled={isProcessing}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm font-medium text-slate-100 transition-colors cursor-pointer"
            >
              <ImageIcon className="w-4 h-4 text-slate-300" />
              Download PNG
            </button>

            <button
              type="button"
              onClick={() => handleExport('jpg')}
              disabled={isProcessing}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm font-medium text-slate-100 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4 text-slate-300" />
              Download JPG
            </button>

            <button
              type="button"
              onClick={() => void handleExport('pdf')}
              disabled={isProcessing}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 active:bg-sky-600 disabled:opacity-50 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              Download PDF
            </button>

            {Capacitor.isNativePlatform() && (
              <button
                type="button"
                onClick={() => void handleSharePdf()}
                disabled={isProcessing}
                title="Share PDF"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm font-medium text-slate-100 transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4 text-sky-400" />
                Share
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
