import { useCallback, useEffect, useState } from 'react';
import type { CV, OpenCVStatus } from '../types/scanner';

const OPENCV_CDN_URLS = [
  `${import.meta.env.BASE_URL}vendor/opencv.js`,
  'https://docs.opencv.org/4.10.0/opencv.js',
  'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.10.0-release.1/dist/opencv.js',
];

interface CvBox {
  cv: CV;
}

let loadPromise: Promise<CvBox> | null = null;
let cachedCv: CV | null = null;

function isCvReady(cv: CV): boolean {
  return Boolean(
    cv &&
      typeof cv === 'object' &&
      typeof cv.Mat === 'function' &&
      typeof cv.imread === 'function'
  );
}

/**
 * Emscripten modules sometimes keep a `.then` property after initialization.
 * Returning such an object directly from a Promise causes JS Promise assimilation
 * to hang forever. Wrapping in `{ cv }` and stripping `.then` avoids this completely.
 */
function sanitizeCvInstance(cv: CV): CV {
  try {
    if (cv && typeof cv.then === 'function') {
      delete cv.then;
    }
  } catch {
    // Non-configurable property — safe because we wrap in CvBox
  }
  return cv;
}

function loadScriptFromUrl(url: string): Promise<CvBox> {
  return new Promise((resolve, reject) => {
    if (isCvReady(window.cv)) {
      const ready = sanitizeCvInstance(window.cv);
      cachedCv = ready;
      resolve({ cv: ready });
      return;
    }

    let settled = false;
    let pollId: number | null = null;
    let timeoutId: number | null = null;

    const cleanupTimers = () => {
      if (pollId !== null) {
        window.clearInterval(pollId);
        pollId = null;
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const finish = (cvInstance: CV) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      const ready = sanitizeCvInstance(cvInstance);
      cachedCv = ready;
      window.cv = ready;
      resolve({ cv: ready });
    };

    const fail = (reason: Error) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      script.remove();
      reject(reason);
    };

    const script = document.createElement('script');
    script.async = true;
    script.src = url;
    script.dataset.opencvLoader = 'true';

    timeoutId = window.setTimeout(() => {
      fail(new Error(`Timed out loading OpenCV.js from ${url}`));
    }, 45000);

    // Gate WASM readiness behind onRuntimeInitialized before injecting the script
    const prevModule = window.Module ?? {};
    const prevOnRuntimeInit = prevModule.onRuntimeInitialized;
    window.Module = {
      ...prevModule,
      onRuntimeInitialized() {
        prevOnRuntimeInit?.();
        if (isCvReady(window.cv)) {
          finish(window.cv);
        }
      },
    };

    // Polling fallback catches builds where onRuntimeInitialized fired before script.onload
    pollId = window.setInterval(() => {
      if (isCvReady(window.cv)) {
        finish(window.cv);
      }
    }, 150);

    script.onload = () => {
      const maybeCv = window.cv;
      if (isCvReady(maybeCv)) {
        finish(maybeCv);
        return;
      }

      // Some Emscripten builds expose window.cv as a Promise or custom thenable (without .catch)
      if (maybeCv && typeof maybeCv.then === 'function') {
        try {
          maybeCv.then((resolvedCv: CV) => {
            const candidate = isCvReady(resolvedCv) ? resolvedCv : window.cv;
            if (isCvReady(candidate)) {
              finish(candidate);
            }
          });
        } catch (err: unknown) {
          fail(err instanceof Error ? err : new Error(String(err)));
        }
        return;
      }

      // Standard Emscripten Module object: hook onRuntimeInitialized
      if (maybeCv && typeof maybeCv === 'object') {
        const existingCallback = maybeCv.onRuntimeInitialized;
        maybeCv.onRuntimeInitialized = () => {
          existingCallback?.();
          if (isCvReady(window.cv)) {
            finish(window.cv);
          }
        };
      }
    };

    script.onerror = () => {
      fail(new Error(`Failed to fetch OpenCV.js from ${url}`));
    };

    document.head.appendChild(script);
  });
}

/**
 * Asynchronously loads OpenCV.js WebAssembly runtime with CDN fallback.
 */
export function loadOpenCV(): Promise<CvBox> {
  if (cachedCv && isCvReady(cachedCv)) {
    return Promise.resolve({ cv: cachedCv });
  }
  if (isCvReady(window.cv)) {
    cachedCv = sanitizeCvInstance(window.cv);
    return Promise.resolve({ cv: cachedCv });
  }
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    let lastError: Error = new Error('Unable to load OpenCV.js');
    for (const url of OPENCV_CDN_URLS) {
      try {
        return await loadScriptFromUrl(url);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        console.warn('[OpenCV Loader]', lastError.message);
      }
    }
    loadPromise = null;
    throw lastError;
  })();

  return loadPromise;
}

export function getOpenCV(): CV | null {
  return cachedCv && isCvReady(cachedCv) ? cachedCv : null;
}

/**
 * React hook that initializes OpenCV.js asynchronously without blocking initial UI render.
 */
export function useOpenCV(): {
  cv: CV | null;
  status: OpenCVStatus;
  error: string | null;
  retry: () => void;
} {
  const [cv, setCv] = useState<CV | null>(() => getOpenCV());
  const [status, setStatus] = useState<OpenCVStatus>(() =>
    getOpenCV() ? 'ready' : 'loading'
  );
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    loadPromise = null;
    setError(null);
    setStatus('loading');
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    if (getOpenCV()) {
      setCv(getOpenCV());
      setStatus('ready');
      return;
    }

    setStatus('loading');
    loadOpenCV()
      .then(({ cv: instance }) => {
        if (!active) return;
        setCv(instance);
        setStatus('ready');
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Failed to load OpenCV.js');
      });

    return () => {
      active = false;
    };
  }, [attempt]);

  return { cv, status, error, retry };
}
