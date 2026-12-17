import { jsPDF } from 'jspdf';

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

function triggerDownload(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function exportAsPNG(canvas: HTMLCanvasElement, baseName: string): void {
  const filename = `${sanitizeFileName(baseName)}.png`;
  const dataUrl = canvas.toDataURL('image/png');
  triggerDownload(dataUrl, filename);
}

export function exportAsJPG(
  canvas: HTMLCanvasElement,
  baseName: string,
  quality = 0.92
): void {
  const filename = `${sanitizeFileName(baseName)}.jpg`;
  // Draw onto white background in case canvas has alpha transparency
  const temp = document.createElement('canvas');
  temp.width = canvas.width;
  temp.height = canvas.height;
  const ctx = temp.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, temp.width, temp.height);
    ctx.drawImage(canvas, 0, 0);
  }
  const dataUrl = temp.toDataURL('image/jpeg', quality);
  triggerDownload(dataUrl, filename);
}

export function exportAsPDF(canvas: HTMLCanvasElement, baseName: string): void {
  const filename = `${sanitizeFileName(baseName)}.pdf`;
  const width = canvas.width;
  const height = canvas.height;
  const orientation = width > height ? 'landscape' : 'portrait';

  // Fit document cleanly onto an A4 page (in mm) with balanced aspect ratio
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
  pdf.save(filename);
}
