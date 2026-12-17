import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { downscaleToCanvas, MAX_PROCESSING_DIM } from './scannerEngine';

/**
 * Captures a full-resolution document photo using the native iOS/Android camera
 * via Capacitor Camera plugin (with autofocus, flash, and HEIC->JPEG conversion).
 * Returns null if the user cancelled the camera sheet.
 */
export async function captureWithNativeCamera(): Promise<{
  canvas: HTMLCanvasElement;
  fileName: string;
} | null> {
  try {
    const photo = await Camera.getPhoto({
      source: CameraSource.Camera,
      resultType: CameraResultType.Uri,
      quality: 95,
      allowEditing: false,
      correctOrientation: true,
    });

    const src = photo.webPath;
    if (!src) return null;

    const canvas = await new Promise<HTMLCanvasElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          resolve(downscaleToCanvas(img, MAX_PROCESSING_DIM));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Failed to decode captured photo.'));
      img.src = src;
    });

    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19);
    return { canvas, fileName: `scan_${timestamp}` };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // User pressing back/cancel on native camera should not be treated as a fatal error
    if (/cancel/i.test(msg)) {
      return null;
    }
    throw err;
  }
}
