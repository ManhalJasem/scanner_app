import type { CV, Corners, EnhancementOptions, Point } from '../types/scanner';

/** Maximum dimension (longest edge) for in-memory CV processing (crisp ~250 DPI A4 while safe in WASM) */
export const MAX_PROCESSING_DIM = 2400;
const DETECTION_MAX_DIM = 640;

interface Disposable {
  delete: () => void;
  isDeleted?: () => boolean;
}

/**
 * Utility to guarantee every allocated cv.Mat / cv.MatVector / cv.CLAHE is disposed in finally blocks.
 */
class MatPool {
  private items: Disposable[] = [];

  track<T extends Disposable>(item: T): T {
    this.items.push(item);
    return item;
  }

  disposeAll(): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      try {
        if (item && typeof item.delete === 'function') {
          if (typeof item.isDeleted === 'function' && item.isDeleted()) {
            continue;
          }
          item.delete();
        }
      } catch {
        // Ignore already-deleted handles
      }
    }
    this.items = [];
  }
}

/**
 * Creates a canvas from an HTMLImageElement, HTMLCanvasElement, or HTMLVideoElement,
 * downscaling if larger than maxDim.
 */
export function downscaleToCanvas(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
  maxDim = MAX_PROCESSING_DIM
): HTMLCanvasElement {
  const srcWidth =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const srcHeight =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;

  const longest = Math.max(srcWidth, srcHeight, 1);
  const scale = longest > maxDim ? maxDim / longest : 1;
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
  return canvas;
}

/**
 * Default fallback crop box: inset by 5% from each edge.
 */
export function getDefaultCorners(width: number, height: number): Corners {
  const mx = width * 0.05;
  const my = height * 0.05;
  return [
    { x: mx, y: my },
    { x: width - mx, y: my },
    { x: width - mx, y: height - my },
    { x: mx, y: height - my },
  ];
}

/**
 * Orders 4 arbitrary points cleanly clockwise into [Top-Left, Top-Right, Bottom-Right, Bottom-Left].
 */
export function orderCorners(points: Point[]): Corners | null {
  if (points.length !== 4) return null;
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      return null;
    }
  }

  // Sort clockwise around centroid so edges never cross
  const cx = (points[0].x + points[1].x + points[2].x + points[3].x) / 4;
  const cy = (points[0].y + points[1].y + points[2].y + points[3].y) / 4;

  const clockwise = [...points].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
  );

  // Rotate array so index 0 is the top-left corner (smallest x + y)
  let tlIndex = 0;
  let minSum = Infinity;
  for (let i = 0; i < 4; i++) {
    const sum = clockwise[i].x + clockwise[i].y;
    if (sum < minSum) {
      minSum = sum;
      tlIndex = i;
    }
  }

  return [
    clockwise[tlIndex],
    clockwise[(tlIndex + 1) % 4],
    clockwise[(tlIndex + 2) % 4],
    clockwise[(tlIndex + 3) % 4],
  ];
}

function quadArea(corners: Corners): number {
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}

/**
 * Checks that all 4 interior angles of the quadrilateral are reasonably close to a document shape (45°–135°).
 */
function hasValidQuadAngles(corners: Corners): boolean {
  for (let i = 0; i < 4; i++) {
    const prev = corners[(i + 3) % 4];
    const curr = corners[i];
    const next = corners[(i + 1) % 4];

    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;

    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1e-3 || len2 < 1e-3) return false;

    const cosAngle = Math.max(
      -1,
      Math.min(1, (v1x * v2x + v1y * v2y) / (len1 * len2))
    );
    const angleDeg = (Math.acos(cosAngle) * 180) / Math.PI;
    if (angleDeg < 45 || angleDeg > 135) {
      return false;
    }
  }
  return true;
}

function isValidQuad(corners: Corners, width: number, height: number): boolean {
  for (const p of corners) {
    if (
      !p ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      p.x < 0 ||
      p.y < 0 ||
      p.x > width ||
      p.y > height
    ) {
      return false;
    }
  }

  const area = quadArea(corners);
  const imageArea = width * height;
  if (area < imageArea * 0.1 || area > imageArea * 0.96) {
    return false;
  }

  // Ensure minimum edge length so points aren't collapsed
  const minEdge = Math.min(width, height) * 0.12;
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    if (Math.hypot(b.x - a.x, b.y - a.y) < minEdge) {
      return false;
    }
  }

  return hasValidQuadAngles(corners);
}

/**
 * Extracts the best 4-point convex document quadrilateral from a binary edge/mask image.
 * Uses convexHull before approxPolyDP so fingers, bent corners, or slight shadow notches
 * don't break 4-corner detection.
 */
function findBestQuadFromBinary(
  cv: CV,
  binaryMat: CV,
  width: number,
  height: number
): { corners: Corners; score: number } | null {
  const imageArea = width * height;
  const pool = new MatPool();
  try {
    const contours = pool.track(new cv.MatVector());
    const hierarchy = pool.track(new cv.Mat());
    cv.findContours(
      binaryMat,
      contours,
      hierarchy,
      cv.RETR_EXTERNAL,
      cv.CHAIN_APPROX_SIMPLE
    );

    const candidates: Array<{ index: number; area: number }> = [];
    for (let i = 0; i < contours.size(); i++) {
      const cnt = pool.track(contours.get(i));
      const area = cv.contourArea(cnt);
      if (area >= imageArea * 0.1 && area <= imageArea * 0.96) {
        candidates.push({ index: i, area });
      }
    }

    candidates.sort((a, b) => b.area - a.area);
    const topCandidates = candidates.slice(0, 8);

    let best: { corners: Corners; score: number } | null = null;

    for (const candidate of topCandidates) {
      const cnt = pool.track(contours.get(candidate.index));
      const hull = pool.track(new cv.Mat());
      cv.convexHull(cnt, hull, false, true);

      const hullArea = cv.contourArea(hull);
      if (hullArea < imageArea * 0.1 || hullArea > imageArea * 0.96) {
        continue;
      }

      const peri = cv.arcLength(hull, true);

      for (const epsFactor of [0.015, 0.02, 0.03, 0.04, 0.05, 0.06]) {
        const approx = pool.track(new cv.Mat());
        cv.approxPolyDP(hull, approx, epsFactor * peri, true);
        if (approx.rows === 4) {
          const pts: Point[] = [];
          for (let r = 0; r < 4; r++) {
            pts.push({
              x: approx.data32S[r * 2],
              y: approx.data32S[r * 2 + 1],
            });
          }
          const ordered = orderCorners(pts);
          if (ordered && isValidQuad(ordered, width, height)) {
            const areaRatio = quadArea(ordered) / imageArea;
            // Favor larger, clean quads that closely fit the original contour (high solidity)
            const solidity = Math.min(1, candidate.area / Math.max(1, hullArea));
            // Slight penalty if corners hug the exact image border (likely full-frame artifact)
            let borderTouches = 0;
            const margin = 3;
            for (const p of ordered) {
              if (
                p.x <= margin ||
                p.y <= margin ||
                p.x >= width - margin ||
                p.y >= height - margin
              ) {
                borderTouches++;
              }
            }
            const borderPenalty = borderTouches >= 3 ? 0.55 : 1.0;
            const score = areaRatio * (0.5 + 0.5 * solidity) * borderPenalty;

            if (!best || score > best.score) {
              best = { corners: ordered, score };
            }
            break;
          }
        }
      }
    }

    return best;
  } finally {
    pool.disposeAll();
  }
}

/**
 * Auto-detects the 4 document corners using a multi-pass OpenCV.js pipeline:
 * 1. Morphological closing on grayscale to erase printed text while keeping page edges solid,
 *    followed by Canny edge detection + convex hull 4-point contour fitting.
 * 2. Otsu thresholding on the text-erased grayscale image (bright paper on darker surfaces).
 * 3. HSV Saturation channel Otsu thresholding (white/neutral paper on colored or wooden desks).
 * Falls back to a 5% inset rectangle if no valid quadrilateral is found.
 */
export function detectCorners(
  cv: CV,
  sourceCanvas: HTMLCanvasElement
): Corners {
  const origW = sourceCanvas.width;
  const origH = sourceCanvas.height;
  const fallback = getDefaultCorners(origW, origH);

  if (!cv || origW < 20 || origH < 20) {
    return fallback;
  }

  const smallCanvas = downscaleToCanvas(sourceCanvas, DETECTION_MAX_DIM);
  const sw = smallCanvas.width;
  const sh = smallCanvas.height;
  const scaleX = origW / sw;
  const scaleY = origH / sh;

  const pool = new MatPool();
  try {
    const src = pool.track(cv.imread(smallCanvas));
    const gray = pool.track(new cv.Mat());
    const morphed = pool.track(new cv.Mat());
    const blurred = pool.track(new cv.Mat());

    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);

    // Erase dark text inside the document via morphological closing so page is a clean solid sheet
    const closeKernel = pool.track(
      cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(9, 9))
    );
    cv.morphologyEx(
      gray,
      morphed,
      cv.MORPH_CLOSE,
      closeKernel,
      new cv.Point(-1, -1),
      2
    );
    cv.GaussianBlur(morphed, blurred, new cv.Size(5, 5), 0);

    const edgeKernel = pool.track(
      cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5))
    );

    const candidates: Array<{ corners: Corners; score: number }> = [];

    // Pass 1a & 1b: Canny edge detection at two sensitivities (normal & low-contrast)
    for (const [low, high] of [
      [35, 115],
      [18, 65],
    ]) {
      const edged = pool.track(new cv.Mat());
      const dilated = pool.track(new cv.Mat());
      cv.Canny(blurred, edged, low, high);
      cv.dilate(edged, dilated, edgeKernel);
      const found = findBestQuadFromBinary(cv, dilated, sw, sh);
      if (found) candidates.push(found);
    }

    // Pass 2: Otsu thresholding on text-erased grayscale (bright paper on darker desk)
    {
      const otsu = pool.track(new cv.Mat());
      const otsuClean = pool.track(new cv.Mat());
      cv.threshold(blurred, otsu, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
      cv.morphologyEx(otsu, otsuClean, cv.MORPH_CLOSE, closeKernel);
      const found = findBestQuadFromBinary(cv, otsuClean, sw, sh);
      if (found) candidates.push(found);
    }

    // Pass 3: HSV Saturation channel (white paper has low saturation vs. wood/colored backgrounds)
    {
      const rgb = pool.track(new cv.Mat());
      const hsv = pool.track(new cv.Mat());
      const hsvChannels = pool.track(new cv.MatVector());
      cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
      cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV);
      cv.split(hsv, hsvChannels);

      const sat = pool.track(hsvChannels.get(1));
      const satBlur = pool.track(new cv.Mat());
      const satMask = pool.track(new cv.Mat());
      const satClean = pool.track(new cv.Mat());
      cv.GaussianBlur(sat, satBlur, new cv.Size(7, 7), 0);
      // Paper has LOWER saturation than colored desks -> THRESH_BINARY_INV
      cv.threshold(
        satBlur,
        satMask,
        0,
        255,
        cv.THRESH_BINARY_INV + cv.THRESH_OTSU
      );
      cv.morphologyEx(satMask, satClean, cv.MORPH_CLOSE, closeKernel);
      cv.morphologyEx(satClean, satClean, cv.MORPH_OPEN, edgeKernel);
      const found = findBestQuadFromBinary(cv, satClean, sw, sh);
      if (found) {
        // Give saturation pass a slight boost when it cleanly isolates white paper
        candidates.push({ corners: found.corners, score: found.score * 1.05 });
      }
    }

    if (candidates.length === 0) {
      return fallback;
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0].corners;

    const scaledPts = best.map((p) => ({
      x: Math.max(0, Math.min(origW, p.x * scaleX)),
      y: Math.max(0, Math.min(origH, p.y * scaleY)),
    }));

    const ordered = orderCorners(scaledPts);
    if (!ordered || !isValidQuad(ordered, origW, origH)) {
      return fallback;
    }

    return ordered;
  } catch {
    return fallback;
  } finally {
    pool.disposeAll();
  }
}

/**
 * Perspective-warps the document defined by 4 corners into a flat top-down rectangle.
 * Target width/height are computed from the longest horizontal and vertical edges.
 */
export function warpDocument(
  cv: CV,
  sourceCanvas: HTMLCanvasElement,
  corners: Corners
): HTMLCanvasElement {
  const ordered = orderCorners(corners) ?? corners;
  const [tl, tr, br, bl] = ordered;

  const widthTop = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const widthBottom = Math.hypot(br.x - bl.x, br.y - bl.y);
  const heightLeft = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const heightRight = Math.hypot(br.x - tr.x, br.y - tr.y);

  let targetWidth = Math.max(10, Math.round(Math.max(widthTop, widthBottom)));
  let targetHeight = Math.max(10, Math.round(Math.max(heightLeft, heightRight)));

  // Cap longest edge to MAX_PROCESSING_DIM for smooth performance
  const longest = Math.max(targetWidth, targetHeight);
  if (longest > MAX_PROCESSING_DIM) {
    const scale = MAX_PROCESSING_DIM / longest;
    targetWidth = Math.max(10, Math.round(targetWidth * scale));
    targetHeight = Math.max(10, Math.round(targetHeight * scale));
  }

  const pool = new MatPool();
  try {
    const src = pool.track(cv.imread(sourceCanvas));
    const dst = pool.track(new cv.Mat());

    const srcTri = pool.track(
      cv.matFromArray(4, 1, cv.CV_32FC2, [
        tl.x,
        tl.y,
        tr.x,
        tr.y,
        br.x,
        br.y,
        bl.x,
        bl.y,
      ])
    );

    const dstTri = pool.track(
      cv.matFromArray(4, 1, cv.CV_32FC2, [
        0,
        0,
        targetWidth - 1,
        0,
        targetWidth - 1,
        targetHeight - 1,
        0,
        targetHeight - 1,
      ])
    );

    const transformMatrix = pool.track(
      cv.getPerspectiveTransform(srcTri, dstTri)
    );

    cv.warpPerspective(
      src,
      dst,
      transformMatrix,
      new cv.Size(targetWidth, targetHeight),
      cv.INTER_CUBIC,
      cv.BORDER_REPLICATE,
      new cv.Scalar(255, 255, 255, 255)
    );

    const outCanvas = document.createElement('canvas');
    outCanvas.width = targetWidth;
    outCanvas.height = targetHeight;
    cv.imshow(outCanvas, dst);
    return outCanvas;
  } finally {
    pool.disposeAll();
  }
}

/**
 * Applies a subtle unsharp mask to restore crisp text edges after perspective warping.
 */
function applyUnsharpMask(
  cv: CV,
  srcMat: CV,
  dstMat: CV,
  amount = 0.45,
  sigma = 1.2
): void {
  const pool = new MatPool();
  try {
    const blurred = pool.track(new cv.Mat());
    cv.GaussianBlur(srcMat, blurred, new cv.Size(0, 0), sigma);
    cv.addWeighted(srcMat, 1 + amount, blurred, -amount, 0, dstMat);
  } finally {
    pool.disposeAll();
  }
}

/**
 * Illumination normalization shadow removal (Color):
 * Divides each RGB channel by a heavily dilated + Gaussian-blurred background estimate,
 * applies contrast stretching, and lightly sharpens text edges.
 */
export function applyShadowRemoval(cv: CV, srcRgba: CV, dstRgba: CV): void {
  const pool = new MatPool();
  try {
    const rgb = pool.track(new cv.Mat());
    cv.cvtColor(srcRgba, rgb, cv.COLOR_RGBA2RGB);

    const channels = pool.track(new cv.MatVector());
    cv.split(rgb, channels);

    const minDim = Math.min(rgb.rows, rgb.cols);
    const dilateSize = Math.max(7, Math.min(19, Math.round(minDim / 75) * 2 + 1));
    const blurSize = Math.max(21, Math.min(71, Math.round(minDim / 20) * 2 + 1));

    const dilateKernel = pool.track(
      cv.getStructuringElement(
        cv.MORPH_ELLIPSE,
        new cv.Size(dilateSize, dilateSize)
      )
    );

    const resultChannels = pool.track(new cv.MatVector());

    for (let c = 0; c < 3; c++) {
      const ch = pool.track(channels.get(c));
      const dilated = pool.track(new cv.Mat());
      const bg = pool.track(new cv.Mat());
      const bgSafe = pool.track(new cv.Mat());
      const normalized = pool.track(new cv.Mat());
      const stretched = pool.track(new cv.Mat());

      // Remove text strokes to estimate background illumination
      cv.dilate(ch, dilated, dilateKernel);
      cv.GaussianBlur(dilated, bg, new cv.Size(blurSize, blurSize), 0);

      // Avoid zero division by adding 1 (clamped to 255)
      const oneScalar = pool.track(
        new cv.Mat(bg.rows, bg.cols, bg.type(), new cv.Scalar(1))
      );
      cv.add(bg, oneScalar, bgSafe);

      // Divide original channel by background illumination estimate
      cv.divide(ch, bgSafe, normalized, 255, cv.CV_8U);

      // Contrast stretch to make paper crisp white while preserving ink & colors
      normalized.convertTo(stretched, cv.CV_8U, 1.18, -22);

      resultChannels.push_back(stretched);
    }

    const mergedRgb = pool.track(new cv.Mat());
    const sharpenedRgb = pool.track(new cv.Mat());
    cv.merge(resultChannels, mergedRgb);
    applyUnsharpMask(cv, mergedRgb, sharpenedRgb, 0.45, 1.1);
    cv.cvtColor(sharpenedRgb, dstRgba, cv.COLOR_RGB2RGBA);
  } finally {
    pool.disposeAll();
  }
}

/**
 * Non-destructive enhancement pipeline:
 * Always starts from the cropped base canvas and applies rotation, filter, and brightness/contrast.
 */
export function applyFilter(
  cv: CV,
  croppedBaseCanvas: HTMLCanvasElement,
  options: EnhancementOptions
): HTMLCanvasElement {
  const pool = new MatPool();
  try {
    const src = pool.track(cv.imread(croppedBaseCanvas));

    // 1. Apply 90-degree incremental rotation
    let working = src;
    if (options.rotation !== 0) {
      const rotated = pool.track(new cv.Mat());
      const rotateCode =
        options.rotation === 90
          ? cv.ROTATE_90_CLOCKWISE
          : options.rotation === 180
            ? cv.ROTATE_180
            : cv.ROTATE_90_COUNTERCLOCKWISE;
      cv.rotate(src, rotated, rotateCode);
      working = rotated;
    }

    // 2. Apply scanner filter
    const filtered = pool.track(new cv.Mat());
    if (options.filter === 'original') {
      working.copyTo(filtered);
    } else if (options.filter === 'magic') {
      applyShadowRemoval(cv, working, filtered);
    } else if (options.filter === 'grayscale') {
      const gray = pool.track(new cv.Mat());
      const claheOut = pool.track(new cv.Mat());
      const sharpGray = pool.track(new cv.Mat());
      cv.cvtColor(working, gray, cv.COLOR_RGBA2GRAY);
      const clahe = pool.track(new cv.CLAHE(2.0, new cv.Size(8, 8)));
      clahe.apply(gray, claheOut);
      applyUnsharpMask(cv, claheOut, sharpGray, 0.4, 1.0);
      cv.cvtColor(sharpGray, filtered, cv.COLOR_GRAY2RGBA);
    } else if (options.filter === 'bw') {
      const gray = pool.track(new cv.Mat());
      const sharpGray = pool.track(new cv.Mat());
      const bw = pool.track(new cv.Mat());
      cv.cvtColor(working, gray, cv.COLOR_RGBA2GRAY);
      // Mild sharpen before adaptive thresholding keeps small text strokes crisp
      applyUnsharpMask(cv, gray, sharpGray, 0.35, 0.9);

      const minDim = Math.min(gray.rows, gray.cols);
      const blockSize = Math.max(15, Math.min(41, Math.round(minDim / 35) * 2 + 1));
      cv.adaptiveThreshold(
        sharpGray,
        bw,
        255,
        cv.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv.THRESH_BINARY,
        blockSize,
        11
      );
      cv.cvtColor(bw, filtered, cv.COLOR_GRAY2RGBA);
    }

    // 3. Apply Brightness & Contrast fine-tuning on RGB channels (keeping alpha intact)
    let finalMat = filtered;
    if (options.brightness !== 0 || options.contrast !== 0) {
      const rgb = pool.track(new cv.Mat());
      const adjustedRgb = pool.track(new cv.Mat());
      const adjustedRgba = pool.track(new cv.Mat());
      cv.cvtColor(filtered, rgb, cv.COLOR_RGBA2RGB);

      const alpha = 1 + options.contrast / 100;
      const beta = options.brightness * 1.6 + 128 * (1 - alpha);
      rgb.convertTo(adjustedRgb, cv.CV_8U, alpha, beta);
      cv.cvtColor(adjustedRgb, adjustedRgba, cv.COLOR_RGB2RGBA);
      finalMat = adjustedRgba;
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = finalMat.cols;
    outCanvas.height = finalMat.rows;
    cv.imshow(outCanvas, finalMat);
    return outCanvas;
  } finally {
    pool.disposeAll();
  }
}
