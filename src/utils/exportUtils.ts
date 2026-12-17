import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { jsPDF } from 'jspdf';

interface FileOpenerPlugin {
  open(options: { uri: string; mimeType: string }): Promise<void>;
}

const FileOpener = registerPlugin<FileOpenerPlugin>('FileOpener');

export interface ExportResult {
  filename: string;
  /** Human-readable save location (e.g. "Documents/DocScan/scan.pdf") */
  savedPath?: string;
}

export function stripFileExtension(name: string): string {
  return name.replace(/\.(jpe?g|png|webp|pdf)$/i, '').trim();
}

function sanitizeFileName(name: string): string {
  const cleaned = stripFileExtension(name)
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'document_scan';
}

function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function triggerWebDownloadAndOpen(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Open the downloaded file in a new browser tab
  window.open(blobUrl, '_blank', 'noopener,noreferrer');

  window.setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 60_000);
}

async function triggerLightHaptic(): Promise<void> {
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    // Ignore haptics errors on unsupported devices
  }
}

/**
 * Saves a file directly to device storage (Documents/DocScan/<filename>) on Android & iOS,
 * then opens it immediately in the device's default viewer.
 */
async function saveAndOpenNative(
  base64Data: string,
  filename: string,
  mimeType: string
): Promise<ExportResult> {
  if (Capacitor.getPlatform() === 'android') {
    try {
      const perm = await Filesystem.checkPermissions();
      if (perm.publicStorage !== 'granted') {
        await Filesystem.requestPermissions();
      }
    } catch {
      // Android 11+ scoped storage allows writing to Documents without legacy storage permission
    }
  }

  const relativePath = `DocScan/${filename}`;

  const saved = await Filesystem.writeFile({
    path: relativePath,
    data: base64Data,
    directory: Directory.Documents,
    recursive: true,
  });

  await triggerLightHaptic();

  // Open the saved file in the native viewer (PDF reader / Gallery)
  try {
    await FileOpener.open({ uri: saved.uri, mimeType });
  } catch {
    // If no native viewer is available or platform plugin is unimplemented, keep the saved file
  }

  return {
    filename,
    savedPath: `Documents/${relativePath}`,
  };
}

/**
 * Writes a file to Cache and opens the native Android/iOS Share sheet.
 */
async function shareFileNative(
  base64Data: string,
  filename: string
): Promise<void> {
  const saved = await Filesystem.writeFile({
    path: filename,
    data: base64Data,
    directory: Directory.Cache,
  });

  await Share.share({
    title: filename,
    url: saved.uri,
    dialogTitle: `Share ${filename}`,
  });

  await triggerLightHaptic();
}

function buildJpgDataUrl(canvas: HTMLCanvasElement, quality = 0.92): string {
  const temp = document.createElement('canvas');
  temp.width = canvas.width;
  temp.height = canvas.height;
  const ctx = temp.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, temp.width, temp.height);
    ctx.drawImage(canvas, 0, 0);
  }
  return temp.toDataURL('image/jpeg', quality);
}

function buildPdfDocument(canvas: HTMLCanvasElement): jsPDF {
  const width = canvas.width;
  const height = canvas.height;
  const orientation = width > height ? 'landscape' : 'portrait';

  const pdf = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const imgRatio = width / height;
  const pageRatio = pageWidth / pageHeight;

  let renderWidth = pageWidth;
  let renderHeight = pageHeight;
  let offsetX = 0;
  let offsetY = 0;

  if (imgRatio > pageRatio) {
    renderHeight = pageWidth / imgRatio;
    offsetY = (pageHeight - renderHeight) / 2;
  } else {
    renderWidth = pageHeight * imgRatio;
    offsetX = (pageWidth - renderWidth) / 2;
  }

  const imgData = canvas.toDataURL('image/jpeg', 0.92);
  pdf.addImage(imgData, 'JPEG', offsetX, offsetY, renderWidth, renderHeight);
  return pdf;
}

export async function exportAsPNG(
  canvas: HTMLCanvasElement,
  baseName: string
): Promise<ExportResult> {
  const filename = `${sanitizeFileName(baseName)}.png`;
  const base64 = dataUrlToBase64(canvas.toDataURL('image/png'));

  if (Capacitor.isNativePlatform()) {
    return saveAndOpenNative(base64, filename, 'image/png');
  }
  triggerWebDownloadAndOpen(base64ToBlob(base64, 'image/png'), filename);
  return { filename };
}

export async function exportAsJPG(
  canvas: HTMLCanvasElement,
  baseName: string,
  quality = 0.92
): Promise<ExportResult> {
  const filename = `${sanitizeFileName(baseName)}.jpg`;
  const base64 = dataUrlToBase64(buildJpgDataUrl(canvas, quality));

  if (Capacitor.isNativePlatform()) {
    return saveAndOpenNative(base64, filename, 'image/jpeg');
  }
  triggerWebDownloadAndOpen(base64ToBlob(base64, 'image/jpeg'), filename);
  return { filename };
}

export async function exportAsPDF(
  canvas: HTMLCanvasElement,
  baseName: string
): Promise<ExportResult> {
  const filename = `${sanitizeFileName(baseName)}.pdf`;
  const pdf = buildPdfDocument(canvas);

  if (Capacitor.isNativePlatform()) {
    const base64 = dataUrlToBase64(pdf.output('datauristring'));
    return saveAndOpenNative(base64, filename, 'application/pdf');
  }

  const pdfBlob = pdf.output('blob');
  triggerWebDownloadAndOpen(pdfBlob, filename);
  return { filename };
}

export async function shareAsPDF(
  canvas: HTMLCanvasElement,
  baseName: string
): Promise<void> {
  const filename = `${sanitizeFileName(baseName)}.pdf`;
  const pdf = buildPdfDocument(canvas);
  const pdfDataUri = pdf.output('datauristring');
  await shareFileNative(dataUrlToBase64(pdfDataUri), filename);
}
