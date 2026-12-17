import React, { useRef, useState } from 'react';
import { AlertCircle, ImagePlus, UploadCloud } from 'lucide-react';
import { downscaleToCanvas, MAX_PROCESSING_DIM } from '../utils/scannerEngine';

const ACCEPTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

interface FileUploadProps {
  onImageSelected: (canvas: HTMLCanvasElement, fileName: string) => void;
  disabled?: boolean;
}

export const FileUpload: React.FC<FileUploadProps> = ({
  onImageSelected,
  disabled = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const processFile = (file: File) => {
    setError(null);
    if (!ACCEPTED_MIME_TYPES.has(file.type)) {
      setError('Unsupported file format. Please choose a JPG, PNG, or WebP image.');
      return;
    }

    setIsLoading(true);
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = downscaleToCanvas(img, MAX_PROCESSING_DIM);
        onImageSelected(canvas, file.name);
      } catch (err: unknown) {
        setError(
          err instanceof Error ? err.message : 'Failed to decode image.'
        );
      } finally {
        URL.revokeObjectURL(objectUrl);
        setIsLoading(false);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setIsLoading(false);
      setError('Could not read the selected image file.');
    };
    img.src = objectUrl;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  return (
    <div className="w-full space-y-3">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`relative flex flex-col items-center justify-center gap-3 p-8 sm:p-10 rounded-2xl border-2 border-dashed transition-all cursor-pointer select-none ${
          isDragging
            ? 'border-sky-400 bg-sky-500/10 scale-[1.01]'
            : 'border-slate-700 hover:border-sky-500/60 bg-slate-900/60 hover:bg-slate-900'
        } ${disabled ? 'opacity-50 pointer-events-none' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="w-14 h-14 rounded-2xl bg-sky-500/15 border border-sky-500/25 flex items-center justify-center text-sky-400">
          {isLoading ? (
            <div className="w-6 h-6 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
          ) : isDragging ? (
            <UploadCloud className="w-7 h-7" />
          ) : (
            <ImagePlus className="w-7 h-7" />
          )}
        </div>

        <div className="text-center space-y-1">
          <p className="text-base font-semibold text-slate-100">
            {isLoading
              ? 'Loading image…'
              : 'Drop a document photo here, or browse'}
          </p>
          <p className="text-xs sm:text-sm text-slate-400">
            Supports JPG, PNG, and WebP • Processed 100% locally in your browser
          </p>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};
