export interface Point {
  x: number;
  y: number;
}

/** Ordered corners: [Top-Left, Top-Right, Bottom-Right, Bottom-Left] */
export type Corners = [Point, Point, Point, Point];

export type FilterType = 'original' | 'magic' | 'grayscale' | 'bw';

export type RotationDegrees = 0 | 90 | 180 | 270;

export type AppStep = 'input' | 'crop' | 'enhance';

export type OpenCVStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface EnhancementOptions {
  filter: FilterType;
  rotation: RotationDegrees;
  brightness: number; // -50 to 50
  contrast: number; // -50 to 50
}

export interface ScannedDocument {
  /** Base loaded image (downscaled if needed for safe browser processing) */
  sourceCanvas: HTMLCanvasElement;
  /** File name stem for exports */
  fileName: string;
}

// OpenCV.js global typings (minimal structural typing to avoid `any` leakage)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CV = any;

declare global {
  interface Window {
    cv?: CV;
    Module?: {
      onRuntimeInitialized?: () => void;
    };
  }
}
