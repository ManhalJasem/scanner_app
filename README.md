# DocScan — Local Document Scanner (PWA + Android / iOS)

A client-side **Document Scanner Progressive Web App (PWA)** built with React, TypeScript, Tailwind CSS, and OpenCV.js (WebAssembly). Capture documents with your camera or upload existing photos, automatically detect and straighten page edges, remove uneven shadows, and export crisp scans to **PDF**, **JPG**, or **PNG**. Image processing and export are designed to happen locally on your device.

> [!WARNING]
> **Personal-use project:** DocScan is vibe-coded and has not been independently security- or privacy-audited. It is designed to process documents locally and does not intentionally upload scans to a server, but this is not a guarantee against data leaks. Your browser, device, extensions, backups, or future changes could expose data. Avoid scanning sensitive documents unless you have reviewed the app and are comfortable with the risks.

---

## Features

- **Image Input**
  - **Camera Capture:** On web, uses `getUserMedia` preferring the rear camera (`facingMode: "environment"`) with camera flip, alignment guides, and permission-denied fallback. On Android/iOS, launches the native camera (`@capacitor/camera`) for full-resolution autofocus, flash, and HEIC→JPEG handling.
  - **File Upload:** Drag-and-drop zone and file picker supporting `JPG`, `PNG`, and `WebP`.
- **Smart Document Detection & Perspective Crop**
  - **Multi-Pass Auto-Detection:** Erases interior text via morphological closing, then runs dual-sensitivity Canny edges, Otsu thresholding, and HSV Saturation segmentation with convex-hull 4-point contour fitting (falling back to a 5% inset rectangle if no clear quad is found).
  - **Interactive 4-Corner Editor:** Touch- and mouse-friendly SVG/Canvas overlay with HiDPI rendering, exact display-to-natural coordinate mapping, and a **2.4× magnifying loupe** while dragging corners.
  - **Perspective Deskew:** Computes target dimensions from the longest horizontal/vertical edges and flattens the document using `cv.getPerspectiveTransform` and `cv.warpPerspective`.
- **Non-Destructive Filters & Adjustments**
  - **Original:** Raw perspective-cropped image.
  - **Magic (Shadow Removal — Color):** Per-channel illumination normalization (dilation + Gaussian blur background division), contrast stretching, and subtle text sharpening.
  - **Grayscale:** Grayscale enhanced with mild CLAHE and light unsharp masking.
  - **B&W Scan:** Gaussian adaptive thresholding (`cv.adaptiveThreshold`) for crisp black text on pure white paper.
  - **Fine-Tuning:** Incremental **90° rotation** and **Brightness / Contrast** sliders.
- **Export & Workflow**
  - Custom editable **file name** before download.
  - Export as **PDF** (auto-oriented A4 via `jsPDF`), **JPG**, and **PNG**.
  - **Auto-Open After Download:** On web, downloads and opens the file in a new tab. On Android/iOS, saves directly to `Documents/DocScan/<filename>` and opens it in the device's default PDF viewer or Gallery (via a native Android `FileOpener` Capacitor plugin), with a dedicated **Share** button for sending PDFs to other apps.
  - Jump back to **Adjust Crop** non-destructively or start a **New Scan** anytime.
- **PWA, Offline & Memory Safety**
  - Includes web app manifest and service worker for installability.
  - Bundles OpenCV.js 4.10 locally in `public/vendor/opencv.js` (with CDN fallback) and loads WebAssembly asynchronously behind `onRuntimeInitialized` with a live status indicator.
  - Strict `cv.Mat` / `cv.MatVector` / `cv.CLAHE` disposal via `MatPool` in `finally` blocks, plus automatic downscaling (longest edge capped at `2400px`) to prevent WASM memory leaks or crashes on high-resolution mobile photos.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Computer Vision:** OpenCV.js 4.10 (WebAssembly, bundled locally & loaded asynchronously)
- **Export:** `jsPDF` + HTML5 Canvas
- **Mobile:** Capacitor 8 (`@capacitor/camera`, `@capacitor/filesystem`, `@capacitor/share`, `@capacitor/haptics`, `@capacitor/status-bar`, `@capacitor/app`, plus custom Android `FileOpenerPlugin`)

---

## Project Structure

```text
scanner_app/
├── android/                        # Capacitor Android project (includes FileOpenerPlugin.java)
├── ios/                            # Capacitor iOS project (Xcode)
├── public/
│   ├── vendor/
│   │   └── opencv.js               # Local offline OpenCV.js 4.10 WASM bundle
│   ├── icon.svg                    # App & PWA icon
│   ├── manifest.webmanifest        # PWA manifest
│   └── sw.js                       # Service worker
├── src/
│   ├── components/
│   │   ├── CameraCapture.tsx       # Web live camera viewfinder & shutter
│   │   ├── CropEditor.tsx          # Interactive 4-point perspective crop + loupe
│   │   ├── EnhancementEditor.tsx   # Filters, rotation, sliders, filename, download & share
│   │   └── FileUpload.tsx          # Drag-and-drop & file picker
│   ├── types/
│   │   └── scanner.ts              # Shared TypeScript interfaces
│   ├── utils/
│   │   ├── exportUtils.ts          # PNG/JPG/PDF save, auto-open & native share helpers
│   │   ├── nativeCamera.ts         # Capacitor native camera capture wrapper
│   │   ├── opencvLoader.ts         # Async OpenCV.js loader & useOpenCV hook
│   │   └── scannerEngine.ts        # OpenCV CV pipeline with MatPool cleanup
│   ├── App.tsx                     # 3-step state machine, safe areas & back-button handler
│   ├── index.css                   # Tailwind CSS, safe-area & slider styles
│   └── main.tsx                    # Entry point & PWA SW registration
├── capacitor.config.ts
├── index.html
├── package.json
└── vite.config.ts
```

---

## Getting Started

### Prerequisites

- **Node.js** 18+ and **npm**

### Install Dependencies

```bash
npm install
```

### Run Development Server

```bash
npm run dev
```

Open the local URL shown in your terminal (typically `http://localhost:5173`).

### Build for Production

```bash
npm run build
npm run preview
```

> **Windows PowerShell tip:** If `npm` is blocked by execution policy (`npm.ps1 cannot be loaded`), run `npm.cmd install`, `npm.cmd run dev`, and `npm.cmd run build` instead.

---

## Android & iOS Mobile Apps (Capacitor)

DocScan is configured with **Capacitor** (`com.docscan.app`), bundling `opencv.js` locally in `public/vendor/opencv.js` for offline mobile startup and integrating native camera capture, direct file saving to `Documents/DocScan/` with automatic viewer open (`FileOpenerPlugin.java` on Android), PDF sharing, haptics, dark status bar, safe areas, and Android back-button navigation.

### Sync Web Build to Native Projects

```bash
npm run cap:sync
```

### Android (Android Studio)

```bash
npm run cap:android
```

1. Open the `android/` project in **Android Studio**.
2. Connect an Android device (USB debugging) or start an Emulator and click **Run**.
3. For Google Play release, use **Build → Generate Signed Bundle / APK → Android App Bundle (`.aab`)**.

### iOS (macOS + Xcode)

```bash
npm run cap:ios
```

1. Open `ios/App/App.xcworkspace` (or `App.xcodeproj` with Swift Package Manager) in **Xcode** on macOS.
2. Select your Development Team under **Signing & Capabilities**.
3. Run on a connected iPhone or archive for **TestFlight / App Store Connect**.

---

## Browser Notes

- **Camera access** requires a secure context (`https://` or `http://localhost`).
- **OpenCV.js** (~8 MB) is served locally from `public/vendor/opencv.js` (with CDN fallback) and initialized asynchronously in the background while the UI remains interactive.
- Image processing is designed to happen in browser memory; this app does not intentionally send scans to a server. This does not guarantee that data cannot be exposed by your browser, device, extensions, backups, or other software.
