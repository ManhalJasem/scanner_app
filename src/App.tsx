import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ScanLine,
  ShieldCheck,
} from 'lucide-react';
import type { AppStep, Corners } from './types/scanner';
import { useOpenCV } from './utils/opencvLoader';
import { detectCorners, getDefaultCorners } from './utils/scannerEngine';
import { stripFileExtension } from './utils/exportUtils';
import { captureWithNativeCamera } from './utils/nativeCamera';
import { CameraCapture } from './components/CameraCapture';
import { FileUpload } from './components/FileUpload';
import { CropEditor } from './components/CropEditor';
import { EnhancementEditor } from './components/EnhancementEditor';

const STEPS: Array<{ id: AppStep; label: string }> = [
  { id: 'input', label: '1. Input' },
  { id: 'crop', label: '2. Crop' },
  { id: 'enhance', label: '3. Enhance' },
];

export const App: React.FC = () => {
  const { cv, status: cvStatus, error: cvError, retry: retryOpenCV } = useOpenCV();

  const [step, setStep] = useState<AppStep>('input');
  const [showCamera, setShowCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [sourceCanvas, setSourceCanvas] = useState<HTMLCanvasElement | null>(
    null
  );
  const [fileName, setFileName] = useState<string>('document_scan');
  const [corners, setCorners] = useState<Corners | null>(null);
  const [croppedCanvas, setCroppedCanvas] = useState<HTMLCanvasElement | null>(
    null
  );

  // Track if user manually moved corners before OpenCV finished loading
  const userEditedCornersRef = useRef(false);

  // If an image was loaded before OpenCV finished initializing, auto-detect once ready
  useEffect(() => {
    if (
      cvStatus === 'ready' &&
      cv &&
      step === 'crop' &&
      sourceCanvas &&
      !userEditedCornersRef.current
    ) {
      const detected = detectCorners(cv, sourceCanvas);
      setCorners(detected);
    }
  }, [cv, cvStatus, step, sourceCanvas]);

  const handleImageAcquired = useCallback(
    (canvas: HTMLCanvasElement, name: string) => {
      userEditedCornersRef.current = false;
      setSourceCanvas(canvas);
      setFileName(stripFileExtension(name) || 'document_scan');
      setShowCamera(false);

      const initial = cv
        ? detectCorners(cv, canvas)
        : getDefaultCorners(canvas.width, canvas.height);
      setCorners(initial);
      setCroppedCanvas(null);
      setStep('crop');
    },
    [cv]
  );

  const handleCornersChange = useCallback((nextCorners: Corners) => {
    userEditedCornersRef.current = true;
    setCorners(nextCorners);
  }, []);

  const handleApplyCrop = useCallback(
    (warpedCanvas: HTMLCanvasElement, finalCorners: Corners) => {
      setCorners(finalCorners);
      setCroppedCanvas(warpedCanvas);
      setStep('enhance');
    },
    []
  );

  // Configure native StatusBar and Android hardware back button
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    if (Capacitor.getPlatform() === 'android') {
      void StatusBar.setBackgroundColor({ color: '#020617' }).catch(() => {});
    }

    const listenerPromise = CapApp.addListener('backButton', () => {
      if (step === 'enhance') {
        setStep('crop');
      } else if (step === 'crop') {
        setStep('input');
      } else if (showCamera) {
        setShowCamera(false);
      } else {
        void CapApp.exitApp();
      }
    });

    return () => {
      void listenerPromise.then((handle) => handle.remove());
    };
  }, [step, showCamera]);

  const handleOpenCamera = useCallback(async () => {
    setCameraError(null);
    if (Capacitor.isNativePlatform()) {
      try {
        const result = await captureWithNativeCamera();
        if (result) {
          handleImageAcquired(result.canvas, result.fileName);
        }
      } catch (err: unknown) {
        setCameraError(
          err instanceof Error
            ? err.message
            : 'Camera permission denied or unavailable.'
        );
      }
      return;
    }
    setShowCamera(true);
  }, [handleImageAcquired]);
  const handleNewScan = useCallback(() => {
    setStep('input');
    setShowCamera(false);
    setCameraError(null);
    setSourceCanvas(null);
    setCorners(null);
    setCroppedCanvas(null);
    userEditedCornersRef.current = false;
  }, []);

  return (
    <div className="min-h-full flex flex-col bg-slate-950 text-slate-100">
      {/* Top Navigation & OpenCV Status Header */}
      <header className="sticky top-0 z-30 pt-safe border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleNewScan}
            className="flex items-center gap-2.5 text-left group cursor-pointer"
          >
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 group-hover:bg-sky-500/25 transition-colors">
              <ScanLine className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white leading-none">
                DocScan
              </h1>
              <p className="text-[11px] text-slate-400 mt-0.5 hidden sm:block">
                Local Document Scanner PWA
              </p>
            </div>
          </button>

          {/* Step Indicator */}
          <nav
            aria-label="Scanner workflow steps"
            className="hidden md:flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-full p-1"
          >
            {STEPS.map((item) => {
              const isCurrent = step === item.id;
              return (
                <span
                  key={item.id}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                    isCurrent
                      ? 'bg-sky-500 text-slate-950 font-semibold'
                      : 'text-slate-400'
                  }`}
                >
                  {item.label}
                </span>
              );
            })}
          </nav>

          {/* OpenCV WASM Status Indicator */}
          <div className="flex items-center">
            {cvStatus === 'loading' && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-xs font-medium text-amber-300"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading OpenCV…</span>
              </span>
            )}
            {cvStatus === 'ready' && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-xs font-medium text-emerald-300"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">OpenCV Ready</span>
                <span className="sm:hidden">Ready</span>
              </span>
            )}
            {cvStatus === 'error' && (
              <button
                type="button"
                onClick={retryOpenCV}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-500/15 border border-rose-500/40 text-xs font-medium text-rose-300 hover:bg-rose-500/25 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry OpenCV
              </button>
            )}
          </div>
        </div>
      </header>

      {/* OpenCV Error Banner */}
      {cvStatus === 'error' && cvError && (
        <div className="max-w-5xl w-full mx-auto px-4 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                Could not load OpenCV.js WebAssembly ({cvError}). Check your
                internet connection and retry.
              </span>
            </div>
            <button
              type="button"
              onClick={retryOpenCV}
              className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-rose-100 cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Main Content Stage */}
      <main className="flex-1 flex flex-col w-full max-w-5xl mx-auto px-4 py-5 sm:py-6 pb-safe">
        {step === 'input' && (
          <div className="flex-1 flex flex-col justify-center">
            {showCamera ? (
              <CameraCapture
                onCapture={handleImageAcquired}
                onCancel={() => setShowCamera(false)}
                onSwitchToUpload={() => setShowCamera(false)}
              />
            ) : (
              <div className="max-w-xl w-full mx-auto space-y-6">
                <div className="text-center space-y-2">
                  <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                    Scan &amp; Enhance Documents Locally
                  </h2>
                  <p className="text-sm sm:text-base text-slate-400">
                    Capture with your camera or upload an image. Auto-crop,
                    remove shadows, and export to PDF, JPG, or PNG — all inside
                    your browser.
                  </p>
                </div>

                {/* Primary Camera Capture CTA */}
                <button
                  type="button"
                  onClick={() => void handleOpenCamera()}
                  className="w-full flex items-center justify-center gap-3 px-6 py-4 rounded-2xl bg-sky-500 hover:bg-sky-400 active:bg-sky-600 text-slate-950 font-semibold text-base shadow-lg shadow-sky-500/20 transition-all cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  Scan with Camera
                </button>

                {cameraError && (
                  <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-200">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>{cameraError}</span>
                  </div>
                )}

                <div className="flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-800" />
                  <span className="text-xs font-medium uppercase tracking-wider text-slate-500">
                    or upload a photo
                  </span>
                  <div className="h-px flex-1 bg-slate-800" />
                </div>

                {/* Drag & Drop / File Picker */}
                <FileUpload onImageSelected={handleImageAcquired} />

                {/* Privacy Badge */}
                <div className="flex items-center justify-center gap-2 text-xs text-slate-500 pt-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500/80" />
                  <span>
                    Zero server uploads — all OpenCV processing runs locally in
                    WebAssembly.
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 'crop' && sourceCanvas && corners && (
          <CropEditor
            cv={cv}
            sourceCanvas={sourceCanvas}
            initialCorners={corners}
            onCornersChange={handleCornersChange}
            onApplyCrop={handleApplyCrop}
            onBack={() => setStep('input')}
          />
        )}

        {step === 'enhance' && croppedCanvas && (
          <EnhancementEditor
            cv={cv}
            croppedCanvas={croppedCanvas}
            fileName={fileName}
            onFileNameChange={setFileName}
            onAdjustCrop={() => setStep('crop')}
            onNewScan={handleNewScan}
          />
        )}
      </main>
    </div>
  );
};

export default App;
