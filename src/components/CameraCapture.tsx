import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  RefreshCw,
  SwitchCamera,
  Upload,
  X,
} from 'lucide-react';
import { downscaleToCanvas, MAX_PROCESSING_DIM } from '../utils/scannerEngine';

interface CameraCaptureProps {
  onCapture: (canvas: HTMLCanvasElement, fileName: string) => void;
  onCancel: () => void;
  onSwitchToUpload: () => void;
}

export const CameraCapture: React.FC<CameraCaptureProps> = ({
  onCapture,
  onCancel,
  onSwitchToUpload,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment'
  );
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setIsReady(false);
      setError(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError(
          'Camera access is not supported in this browser or requires a secure (HTTPS / localhost) connection.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 2560 },
            height: { ideal: 1440 },
          },
          audio: false,
        });

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
          setIsReady(true);
        }
      } catch (err: unknown) {
        const domErr = err as DOMException | undefined;
        if (
          domErr?.name === 'NotAllowedError' ||
          domErr?.name === 'PermissionDeniedError'
        ) {
          setError(
            'Camera permission was denied. Please allow camera access in your browser settings, or upload an image from your device instead.'
          );
        } else if (
          domErr?.name === 'NotFoundError' ||
          domErr?.name === 'DevicesNotFoundError'
        ) {
          setError(
            'No camera was detected on this device. You can upload an existing photo instead.'
          );
        } else {
          setError(
            domErr?.message ||
              'Unable to start camera. Check that no other app is using it.'
          );
        }
      }
    },
    [stopStream]
  );

  useEffect(() => {
    void startCamera(facingMode);
    return () => {
      stopStream();
    };
  }, [facingMode, startCamera, stopStream]);

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !isReady || video.videoWidth === 0 || video.videoHeight === 0) {
      return;
    }

    setIsCapturing(true);
    try {
      const canvas = downscaleToCanvas(video, MAX_PROCESSING_DIM);
      stopStream();
      const timestamp = new Date()
        .toISOString()
        .replace(/[:.]/g, '-')
        .slice(0, 19);
      onCapture(canvas, `scan_${timestamp}`);
    } finally {
      setIsCapturing(false);
    }
  };

  const toggleFacingMode = () => {
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  return (
    <div className="flex flex-col h-full w-full max-w-3xl mx-auto">
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 py-3 bg-slate-900/90 border-b border-slate-800 rounded-t-2xl">
        <button
          type="button"
          onClick={() => {
            stopStream();
            onCancel();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
          Close
        </button>

        <span className="text-sm font-medium text-slate-200 flex items-center gap-2">
          <Camera className="w-4 h-4 text-sky-400" />
          Align Document
        </span>

        <button
          type="button"
          onClick={toggleFacingMode}
          disabled={Boolean(error)}
          title="Switch camera"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
        >
          <SwitchCamera className="w-4 h-4" />
          <span className="hidden sm:inline">Flip</span>
        </button>
      </div>

      {/* Viewfinder or Error Fallback */}
      <div className="relative flex-1 bg-black min-h-[340px] sm:min-h-[460px] flex items-center justify-center overflow-hidden">
        {error ? (
          <div className="max-w-md mx-auto p-6 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7 text-amber-400" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-white">
                Camera Unavailable
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">{error}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => void startCamera(facingMode)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-medium text-slate-100 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Try Again
              </button>
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  onSwitchToUpload();
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-sm font-semibold text-slate-950 transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Upload Image Instead
              </button>
            </div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-contain"
            />
            {/* Framing guide overlay */}
            {isReady && (
              <div className="pointer-events-none absolute inset-6 sm:inset-10">
                <div className="w-full h-full border border-white/25 rounded-xl relative">
                  <span className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-2 border-l-2 border-sky-400 rounded-tl-lg" />
                  <span className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-2 border-r-2 border-sky-400 rounded-tr-lg" />
                  <span className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-2 border-l-2 border-sky-400 rounded-bl-lg" />
                  <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-2 border-r-2 border-sky-400 rounded-br-lg" />
                </div>
              </div>
            )}
            {!isReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/80">
                <div className="w-8 h-8 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm text-slate-300">Starting camera…</p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Shutter Controls */}
      <div className="flex items-center justify-center py-5 px-4 bg-slate-900/95 border-t border-slate-800 rounded-b-2xl">
        <button
          type="button"
          onClick={handleCapture}
          disabled={!isReady || Boolean(error) || isCapturing}
          aria-label="Capture document photo"
          className="group relative w-16 h-16 rounded-full border-4 border-white/90 p-1 disabled:opacity-40 transition-transform active:scale-95 cursor-pointer"
        >
          <span className="block w-full h-full rounded-full bg-white group-hover:bg-sky-300 transition-colors" />
        </button>
      </div>
    </div>
  );
};
