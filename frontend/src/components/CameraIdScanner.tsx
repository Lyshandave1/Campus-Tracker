import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import type { Worker } from "tesseract.js";
import { Camera, CameraOff, RefreshCw, SwitchCamera } from "lucide-react";
import {
  buildStudentSearchIndex,
  extractCandidateIdCode,
  matchStudentByNameAndCourse,
  type StudentMatchEntry,
} from "../lib/cameraOcrParser";
import type { StudentProfile } from "../types/attendance";

interface CameraIdScannerProps {
  active: boolean;
  knownStudents: StudentProfile[];
  onScan: (code: string, capturedImageUrl?: string) => void;
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: {
      formats?: string[];
    }) => BarcodeDetectorLike;
  }
}

type ExtendedCapabilities = Record<string, unknown> & {
  focusMode?: string[];
  exposureMode?: string[];
  whiteBalanceMode?: string[];
  exposureCompensation?: { min?: number; max?: number; step?: number };
};

type OcrPreprocessMode = "red-inverted" | "lum-inverted" | "lum-normal";

// Reusable scratch buffers to avoid per-frame GC spikes on mobile browsers
let cachedPixelCapacity = 0;
let cachedChannelBuffer = new Uint8Array(0);
let cachedSmoothBuffer = new Uint8Array(0);
const lumHistogram = new Uint32Array(256);

async function applyOptimalCameraConstraints(
  stream: MediaStream
): Promise<void> {
  const track = stream.getVideoTracks()[0];
  if (!track || typeof track.getCapabilities !== "function") return;

  try {
    const caps = track.getCapabilities() as ExtendedCapabilities;
    const advanced: Record<string, unknown> = {};

    if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
      advanced.focusMode = "continuous";
    }
    if (
      Array.isArray(caps.exposureMode) &&
      caps.exposureMode.includes("continuous")
    ) {
      advanced.exposureMode = "continuous";
    }
    if (
      Array.isArray(caps.whiteBalanceMode) &&
      caps.whiteBalanceMode.includes("continuous")
    ) {
      advanced.whiteBalanceMode = "continuous";
    }

    if (Object.keys(advanced).length > 0) {
      await track.applyConstraints({
        advanced: [advanced],
      } as unknown as MediaTrackConstraints);
    }
  } catch {
    // Hardware constraints are optional across webcam drivers
  }
}

async function adjustHardwareExposureForGlare(
  stream: MediaStream | null,
  meanLum: number,
  alreadyAdjustedRef: { current: boolean }
): Promise<void> {
  if (alreadyAdjustedRef.current || meanLum <= 175 || !stream) return;
  const track = stream.getVideoTracks()[0];
  if (!track || typeof track.getCapabilities !== "function") return;

  try {
    const caps = track.getCapabilities() as ExtendedCapabilities;
    const ec = caps.exposureCompensation;
    if (ec && typeof ec.min === "number" && ec.min < 0) {
      const targetCompensation = Math.max(ec.min, -0.5);
      await track.applyConstraints({
        advanced: [{ exposureCompensation: targetCompensation }],
      } as unknown as MediaTrackConstraints);
      alreadyAdjustedRef.current = true;
    }
  } catch {
    alreadyAdjustedRef.current = true;
  }
}

/**
 * Smooth channel-aware preprocessing for Student ID OCR:
 * - "red-inverted": extracts the Red channel (turns blue ID backgrounds dark and
 *   white/yellow text bright), denoises plastic-holder scratches, stretches the
 *   2nd–98th percentile smoothly, and inverts to crisp black text on white.
 * - "lum-inverted": smooth inverted grayscale for other dark-background IDs.
 * - "lum-normal": smooth non-inverted grayscale for standard dark-on-light IDs.
 */
function preprocessFrameForOcr(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mode: OcrPreprocessMode
): number {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const pixelCount = width * height;

  if (pixelCount > cachedPixelCapacity) {
    cachedPixelCapacity = pixelCount;
    cachedChannelBuffer = new Uint8Array(pixelCount);
    cachedSmoothBuffer = new Uint8Array(pixelCount);
  }

  let totalLumSum = 0;
  const useRedChannel = mode === "red-inverted";

  for (let i = 0; i < pixelCount; i++) {
    const bIdx = i * 4;
    const r = data[bIdx];
    const g = data[bIdx + 1];
    const b = data[bIdx + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    totalLumSum += lum;
    cachedChannelBuffer[i] = useRedChannel ? r : Math.round(lum);
  }

  // Mild 3x3 cross-weighted smoothing to suppress plastic scratches & webcam grain
  lumHistogram.fill(0);
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    const isBorderY = y === 0 || y === height - 1;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x;
      let val = cachedChannelBuffer[idx];
      if (!isBorderY && x > 0 && x < width - 1) {
        val =
          (cachedChannelBuffer[idx] * 4 +
            cachedChannelBuffer[idx - 1] +
            cachedChannelBuffer[idx + 1] +
            cachedChannelBuffer[idx - width] +
            cachedChannelBuffer[idx + width]) >>
          3;
      }
      cachedSmoothBuffer[idx] = val;
      lumHistogram[val] += 1;
    }
  }

  // Global 2nd–98th percentile contrast stretch (no hard tile seams)
  const lowTarget = Math.floor(pixelCount * 0.02);
  const highTarget = Math.floor(pixelCount * 0.98);
  let cumulative = 0;
  let pLow = 0;
  let pHigh = 255;
  let foundLow = false;

  for (let v = 0; v < 256; v++) {
    cumulative += lumHistogram[v];
    if (!foundLow && cumulative >= lowTarget) {
      pLow = v;
      foundLow = true;
    }
    if (cumulative >= highTarget) {
      pHigh = v;
      break;
    }
  }

  const range = Math.max(24, pHigh - pLow);
  const invert = mode !== "lum-normal";

  for (let i = 0; i < pixelCount; i++) {
    const norm = Math.max(0, Math.min(1, (cachedSmoothBuffer[i] - pLow) / range));
    const adjusted = invert ? Math.pow(norm, 0.92) : norm;
    const mapped = Math.round(adjusted * 255);
    const out = invert ? 255 - mapped : mapped;
    const bIdx = i * 4;
    data[bIdx] = out;
    data[bIdx + 1] = out;
    data[bIdx + 2] = out;
  }

  ctx.putImageData(imageData, 0, 0);
  return pixelCount > 0 ? totalLumSum / pixelCount : 0;
}

type CameraFacingMode = "user" | "environment";

// Sliding window: the same ID is ignored while it keeps being seen, and only
// re-submitted after it has been out of view for this long.
const SAME_ID_SUPPRESS_MS = 8000;

let sharedStream: MediaStream | null = null;
let sharedFacingMode: CameraFacingMode | null = null;
let sharedStreamPromise: Promise<MediaStream> | null = null;
let sharedWorker: Worker | null = null;
let sharedWorkerPromise: Promise<Worker> | null = null;
let sharedPsmSparse: string = "11";
let sharedPsmAuto: string = "3";
let unloadListenersRegistered = false;
let releaseTimer: number | null = null;
let activeScannerMounts = 0;

function isCoarsePointer(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(pointer: coarse)").matches)
  );
}

function getDefaultFacingMode(): CameraFacingMode {
  return isCoarsePointer() ? "environment" : "user";
}

function hasLiveVideoTrack(stream: MediaStream | null): stream is MediaStream {
  return Boolean(
    stream &&
      stream.active &&
      stream.getVideoTracks().some((track) => track.readyState === "live")
  );
}

function releaseSharedStream(): void {
  if (releaseTimer !== null) {
    window.clearTimeout(releaseTimer);
    releaseTimer = null;
  }
  if (sharedStream) {
    for (const track of sharedStream.getTracks()) {
      track.stop();
    }
    sharedStream = null;
  }
  sharedFacingMode = null;
  sharedStreamPromise = null;
}

function ensureUnloadListeners(): void {
  if (unloadListenersRegistered || typeof window === "undefined") return;
  unloadListenersRegistered = true;
  window.addEventListener("beforeunload", releaseSharedStream);
  window.addEventListener("pagehide", releaseSharedStream);
}

async function acquireCameraStream(
  facingMode: CameraFacingMode
): Promise<MediaStream> {
  ensureUnloadListeners();

  if (releaseTimer !== null) {
    window.clearTimeout(releaseTimer);
    releaseTimer = null;
  }

  if (hasLiveVideoTrack(sharedStream) && sharedFacingMode === facingMode) {
    return sharedStream;
  }

  if (sharedFacingMode && sharedFacingMode !== facingMode) {
    releaseSharedStream();
  }

  if (sharedStreamPromise) {
    return sharedStreamPromise;
  }

  sharedStreamPromise = (async () => {
    if (typeof window !== "undefined" && !window.isSecureContext) {
      throw new Error(
        "Live camera streaming on a phone over Wi-Fi requires HTTPS. Use \"Capture ID Photo\" below, or open via localhost / an HTTPS domain."
      );
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Live camera API is not supported in this browser.");
    }

    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: isCoarsePointer() ? 960 : 1280 },
              height: { ideal: isCoarsePointer() ? 540 : 720 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        sharedStream = stream;
        sharedFacingMode = facingMode;
        void applyOptimalCameraConstraints(stream);
        return stream;
      } catch (err) {
        lastError = err;
        await new Promise((resolve) => window.setTimeout(resolve, 300));
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error("Camera access denied or unavailable.");
  })().finally(() => {
    sharedStreamPromise = null;
  });

  return sharedStreamPromise;
}

async function acquireOcrWorker(): Promise<Worker> {
  if (sharedWorker) {
    return sharedWorker;
  }
  if (sharedWorkerPromise) {
    return sharedWorkerPromise;
  }

  sharedWorkerPromise = (async () => {
    const { createWorker, PSM } = await import("tesseract.js");
    sharedPsmSparse = PSM.SPARSE_TEXT;
    sharedPsmAuto = PSM.AUTO;
    const worker = await createWorker("eng");
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
    });
    sharedWorker = worker;
    return worker;
  })().catch((err) => {
    sharedWorkerPromise = null;
    throw err;
  });

  return sharedWorkerPromise;
}

function createBarcodeDetector(): BarcodeDetectorLike | null {
  if (typeof window === "undefined" || !window.BarcodeDetector) return null;
  try {
    return new window.BarcodeDetector({
      formats: [
        "code_128",
        "code_39",
        "code_93",
        "codabar",
        "ean_13",
        "ean_8",
        "itf",
        "qr_code",
        "upc_a",
        "upc_e",
      ],
    });
  } catch {
    return null;
  }
}

export function CameraIdScanner({
  active,
  knownStudents,
  onScan,
}: CameraIdScannerProps) {
  const [cameraState, setCameraState] = useState<
    "starting" | "scanning" | "unavailable"
  >(() => (hasLiveVideoTrack(sharedStream) ? "scanning" : "starting"));
  const [ocrReady, setOcrReady] = useState<boolean>(() => Boolean(sharedWorker));
  const [facingMode, setFacingMode] = useState<CameraFacingMode>(() =>
    sharedFacingMode ?? getDefaultFacingMode()
  );
  const [isMirrored, setIsMirrored] = useState<boolean>(
    () => (sharedFacingMode ?? getDefaultFacingMode()) !== "environment"
  );
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState<number>(0);
  const [photoScanning, setPhotoScanning] = useState<boolean>(false);
  const [photoFeedback, setPhotoFeedback] = useState<string | null>(null);
  const [scanHint, setScanHint] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const workerRef = useRef<Worker | null>(sharedWorker);
  const streamRef = useRef<MediaStream | null>(sharedStream);
  const passCounterRef = useRef<number>(0);
  const exposureAdjustedRef = useRef<boolean>(false);
  const scanResumeAtRef = useRef<number>(0);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const knownCodes = useMemo(
    () =>
      new Set(
        knownStudents.flatMap((student) => {
          const codes = [student.studentNumber];
          if (student.rfidUid) codes.push(student.rfidUid);
          return codes.flatMap((code) => {
            const upper = code.trim().toUpperCase();
            return [upper, upper.replace(/-/g, "")];
          });
        })
      ),
    [knownStudents]
  );

  const studentIndex = useMemo(
    () => buildStudentSearchIndex(knownStudents),
    [knownStudents]
  );

  const knownCodesRef = useRef<Set<string>>(knownCodes);
  knownCodesRef.current = knownCodes;

  const studentIndexRef = useRef<StudentMatchEntry[]>(studentIndex);
  studentIndexRef.current = studentIndex;

  const lastTriggeredRef = useRef<{ code: string; lastSeenAt: number }>({
    code: "",
    lastSeenAt: 0,
  });
  const consecutiveCandidateRef = useRef<{ code: string; count: number; at: number }>({
    code: "",
    count: 0,
    at: 0,
  });

  // Track active mounts so navigating away from Scanner cleanly stops webcam (StrictMode-safe)
  useEffect(() => {
    activeScannerMounts += 1;
    if (releaseTimer !== null) {
      window.clearTimeout(releaseTimer);
      releaseTimer = null;
    }

    return () => {
      activeScannerMounts = Math.max(0, activeScannerMounts - 1);
      if (activeScannerMounts === 0) {
        releaseTimer = window.setTimeout(() => {
          if (activeScannerMounts === 0) {
            releaseSharedStream();
          }
        }, 350);
      }
    };
  }, []);

  // Reuse a single persistent lazy-loaded Tesseract OCR worker
  useEffect(() => {
    let disposed = false;

    async function initWorker() {
      try {
        const worker = await acquireOcrWorker();
        if (disposed) return;
        workerRef.current = worker;
        setOcrReady(true);
      } catch (err) {
        if (!disposed) {
          setErrorDetail(
            err instanceof Error
              ? `OCR engine error: ${err.message}`
              : "Failed to initialize camera OCR engine."
          );
        }
      }
    }

    void initWorker();

    return () => {
      disposed = true;
    };
  }, []);

  // Attach live camera stream
  useEffect(() => {
    let cancelled = false;

    async function attachStream() {
      if (!hasLiveVideoTrack(sharedStream) || sharedFacingMode !== facingMode) {
        setCameraState("starting");
      }
      setErrorDetail(null);

      try {
        const stream = await acquireCameraStream(facingMode);
        if (cancelled) return;

        const activeFacingMode = stream.getVideoTracks()[0]?.getSettings().facingMode;
        setIsMirrored((activeFacingMode ?? facingMode) !== "environment");
        exposureAdjustedRef.current = false;

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          if (video.srcObject !== stream) {
            video.srcObject = stream;
          }
          if (video.paused) {
            await video.play().catch(() => {});
          }
        }
        setCameraState("scanning");
      } catch (err) {
        if (cancelled) return;
        setCameraState("unavailable");
        setErrorDetail(
          err instanceof Error
            ? err.message
            : "Camera access denied or unavailable."
        );
      }
    }

    void attachStream();

    return () => {
      cancelled = true;
    };
  }, [facingMode, retryToken]);

  // Continuous auto-scan loop (Native BarcodeDetector + Tesseract OCR)
  useEffect(() => {
    consecutiveCandidateRef.current = { code: "", count: 0, at: 0 };
    passCounterRef.current = 0;

    if (!active || cameraState !== "scanning") {
      return;
    }

    scanResumeAtRef.current = Date.now() + 900;
    let cancelled = false;
    let isBusy = false;

    const barcodeDetector = createBarcodeDetector();
    const maxOcrWidth = isCoarsePointer() ? 640 : 780;
    const cycleIntervalMs = isCoarsePointer() ? 380 : 280;

    const captureCardSnapshot = (): string | undefined => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) {
        return undefined;
      }
      try {
        const snap = document.createElement("canvas");
        const srcX = Math.round(video.videoWidth * 0.175);
        const srcY = Math.round(video.videoHeight * 0.125);
        const srcW = Math.round(video.videoWidth * 0.65);
        const srcH = Math.round(video.videoHeight * 0.75);
        const outW = Math.min(480, srcW);
        const outH = Math.round((srcH / srcW) * outW);
        snap.width = outW;
        snap.height = outH;
        const sCtx = snap.getContext("2d");
        if (!sCtx) return undefined;
        sCtx.drawImage(video, srcX, srcY, srcW, srcH, 0, 0, outW, outH);
        return snap.toDataURL("image/jpeg", 0.85);
      } catch {
        return undefined;
      }
    };

    const triggerIfNotRecent = (code: string) => {
      const now = Date.now();
      const normalized = code.trim().toUpperCase().replace(/[\s-]/g, "");
      if (
        lastTriggeredRef.current.code === normalized &&
        now - lastTriggeredRef.current.lastSeenAt < SAME_ID_SUPPRESS_MS
      ) {
        // Same card still in view: extend the window instead of re-submitting
        lastTriggeredRef.current.lastSeenAt = now;
        return;
      }
      lastTriggeredRef.current = { code: normalized, lastSeenAt: now };
      onScanRef.current(code, captureCardSnapshot());
    };

    const runScanCycle = async () => {
      if (
        cancelled ||
        isBusy ||
        document.hidden ||
        Date.now() < scanResumeAtRef.current
      ) {
        return;
      }
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      isBusy = true;
      try {
        if (!canvasRef.current) {
          canvasRef.current = document.createElement("canvas");
        }
        const canvas = canvasRef.current;
        const targetWidth = Math.min(1280, video.videoWidth);
        const scale = targetWidth / video.videoWidth;
        const targetHeight = Math.round(video.videoHeight * scale);

        if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
          canvas.width = targetWidth;
          canvas.height = targetHeight;
        }

        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;

        // 1. Check native Barcode/QR detector first if supported
        if (barcodeDetector) {
          ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
          try {
            const barcodes = await barcodeDetector.detect(canvas);
            const rawValue = barcodes[0]?.rawValue?.trim();
            if (rawValue) {
              triggerIfNotRecent(rawValue);
              return;
            }
          } catch {
            // Continue to OCR pass
          }
        }

        // 2. Run smooth channel-aware Camera OCR across 4 prioritized passes
        const worker = workerRef.current;
        if (!worker) return;

        const passMode = passCounterRef.current % 4;
        passCounterRef.current += 1;

        const useCenterRoi = passMode !== 3;
        const preprocessMode: OcrPreprocessMode =
          passMode === 2 ? "lum-normal" : "red-inverted";
        const pageSegMode =
          passMode === 1 ? sharedPsmAuto : sharedPsmSparse;

        let ocrWidth = Math.min(maxOcrWidth, targetWidth);
        let ocrHeight = Math.round((targetHeight / targetWidth) * ocrWidth);

        if (useCenterRoi) {
          const roiSrcX = Math.round(video.videoWidth * 0.175);
          const roiSrcY = Math.round(video.videoHeight * 0.125);
          const roiSrcW = Math.round(video.videoWidth * 0.65);
          const roiSrcH = Math.round(video.videoHeight * 0.75);
          ocrWidth = Math.min(
            maxOcrWidth,
            Math.max(480, Math.round(roiSrcW * 1.25))
          );
          ocrHeight = Math.round((roiSrcH / roiSrcW) * ocrWidth);
          if (canvas.width !== ocrWidth || canvas.height !== ocrHeight) {
            canvas.width = ocrWidth;
            canvas.height = ocrHeight;
          }

          ctx.drawImage(
            video,
            roiSrcX,
            roiSrcY,
            roiSrcW,
            roiSrcH,
            0,
            0,
            ocrWidth,
            ocrHeight
          );
        } else {
          if (canvas.width !== ocrWidth || canvas.height !== ocrHeight) {
            canvas.width = ocrWidth;
            canvas.height = ocrHeight;
          }
          ctx.drawImage(video, 0, 0, ocrWidth, ocrHeight);
        }

        await worker.setParameters({
          tessedit_pageseg_mode: pageSegMode as never,
        });

        const meanLum = preprocessFrameForOcr(
          ctx,
          ocrWidth,
          ocrHeight,
          preprocessMode
        );
        void adjustHardwareExposureForGlare(
          streamRef.current,
          meanLum,
          exposureAdjustedRef
        );
        const {
          data: { text },
        } = await worker.recognize(canvas);

        if (cancelled) return;

        const { matchedKnown, explicitId, numericToken } =
          extractCandidateIdCode(text, knownCodesRef.current);

        const nameCourseMatch = matchedKnown
          ? null
          : matchStudentByNameAndCourse(text, studentIndexRef.current);

        if (matchedKnown) {
          setScanHint(null);
          triggerIfNotRecent(matchedKnown);
          return;
        }

        if (nameCourseMatch) {
          setScanHint(null);
          triggerIfNotRecent(nameCourseMatch.studentNumber);
          return;
        }

        if (explicitId) {
          setScanHint(null);
          triggerIfNotRecent(explicitId);
          return;
        }

        if (numericToken) {
          const now = Date.now();
          const normalizedCandidate = numericToken
            .trim()
            .toUpperCase()
            .replace(/[\s-]/g, "");
          const prev = consecutiveCandidateRef.current;
          if (prev.code === normalizedCandidate && now - prev.at < 8000) {
            const nextCount = prev.count + 1;
            consecutiveCandidateRef.current = {
              code: normalizedCandidate,
              count: nextCount,
              at: now,
            };
            if (nextCount >= 2) {
              consecutiveCandidateRef.current = { code: "", count: 0, at: 0 };
              setScanHint(null);
              triggerIfNotRecent(numericToken);
            }
          } else {
            consecutiveCandidateRef.current = {
              code: normalizedCandidate,
              count: 1,
              at: now,
            };
            setScanHint(`Verifying ID (${numericToken})...`);
          }
        } else {
          const readableLen = text.replace(/[^A-Za-z0-9]/g, "").length;
          if (readableLen >= 4) {
            setScanHint("Reading ID text...");
          } else if (Date.now() - consecutiveCandidateRef.current.at > 4000) {
            setScanHint(null);
          }
        }
      } finally {
        isBusy = false;
      }
    };

    const interval = window.setInterval(() => {
      void runScanCycle();
    }, cycleIntervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      consecutiveCandidateRef.current = { code: "", count: 0, at: 0 };
      passCounterRef.current = 0;
      setScanHint(null);
    };
  }, [active, cameraState, ocrReady]);

  // Fallback photo capture for mobile HTTP LAN browsers or devices without live stream
  const handlePhotoCapture = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setPhotoScanning(true);
    setPhotoFeedback(null);

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Could not read captured photo."));
        el.src = objectUrl;
      });

      const canvas = document.createElement("canvas");
      const maxW = 960;
      const scale = Math.min(1, maxW / img.naturalWidth);
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas context unavailable.");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const snapshotUrl = canvas.toDataURL("image/jpeg", 0.85);

      const detector = createBarcodeDetector();
      if (detector) {
        try {
          const barcodes = await detector.detect(canvas);
          const rawValue = barcodes[0]?.rawValue?.trim();
          if (rawValue) {
            onScanRef.current(rawValue, snapshotUrl);
            return;
          }
        } catch {
          // Fallback to OCR
        }
      }

      const worker = await acquireOcrWorker();
      workerRef.current = worker;
      setOcrReady(true);

      const tryModes: OcrPreprocessMode[] = ["red-inverted", "lum-normal"];
      let detected: string | null = null;

      for (const mode of tryModes) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        preprocessFrameForOcr(ctx, canvas.width, canvas.height, mode);
        const {
          data: { text },
        } = await worker.recognize(canvas);

        const { matchedKnown, explicitId, numericToken } =
          extractCandidateIdCode(text, knownCodesRef.current);
        const nameCourseMatch = matchedKnown
          ? null
          : matchStudentByNameAndCourse(text, studentIndexRef.current);

        detected =
          matchedKnown ??
          nameCourseMatch?.studentNumber ??
          explicitId ??
          numericToken;

        if (detected) break;
      }

      if (detected) {
        onScanRef.current(detected, snapshotUrl);
      } else {
        setPhotoFeedback(
          "Could not read a Student Number from that photo. Try a closer, well-lit shot of the ID."
        );
      }
    } catch (err) {
      setPhotoFeedback(
        err instanceof Error ? err.message : "Failed to scan ID photo."
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
      setPhotoScanning(false);
    }
  };

  return (
    <div className="relative w-full h-[54dvh] min-h-[340px] sm:h-[62dvh] sm:min-h-[460px] max-h-[640px] rounded-md border border-slate-300 bg-slate-900 overflow-hidden flex items-center justify-center">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePhotoCapture}
        className="hidden"
      />

      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`w-full h-full object-cover contrast-[1.05] brightness-[0.96] ${
          isMirrored ? "-scale-x-100" : ""
        } ${cameraState === "unavailable" ? "hidden" : "block"}`}
      />

      {cameraState !== "unavailable" && (
        <>
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="w-[72%] sm:w-[65%] h-[75%] rounded-lg border border-dashed border-white/50 flex items-end justify-center pb-2.5 px-2 text-center">
              <span className="px-2 py-0.5 rounded bg-slate-900/65 text-[11px] font-medium text-white/95">
                Hold ID close so Student Number fills frame
              </span>
            </div>
          </div>
          <div className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded bg-slate-900/75 text-[11px] font-medium text-white">
            {cameraState === "starting"
              ? "Opening Camera..."
              : ocrReady
                ? (scanHint ?? "Auto-Scanning Student ID...")
                : "Loading ID Reader Engine..."}
          </div>
          <button
            type="button"
            onClick={() =>
              setFacingMode((prev) =>
                prev === "environment" ? "user" : "environment"
              )
            }
            aria-label={
              facingMode === "environment"
                ? "Switch to front camera"
                : "Switch to rear camera"
            }
            className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-900/75 hover:bg-slate-900 text-[11px] font-medium text-white transition-colors min-h-[36px]"
          >
            <SwitchCamera className="w-3.5 h-3.5" />
            <span>{facingMode === "environment" ? "Rear" : "Front"}</span>
          </button>
        </>
      )}

      {cameraState === "unavailable" && (
        <div className="absolute inset-0 bg-slate-50 flex flex-col items-center justify-center p-5 sm:p-6 text-center">
          <div className="w-12 h-12 rounded-md bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center mb-3">
            <CameraOff className="w-6 h-6" />
          </div>
          <p className="text-base font-semibold text-slate-900 mb-1">
            Live Camera Unavailable
          </p>
          {errorDetail && (
            <p className="text-xs text-slate-600 max-w-sm mb-4 leading-relaxed">
              {errorDetail}
            </p>
          )}
          {photoFeedback && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2 max-w-sm mb-4">
              {photoFeedback}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={photoScanning}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 transition-colors min-h-[42px] disabled:opacity-60"
            >
              <Camera className="w-4 h-4" />
              {photoScanning ? "Reading ID Photo..." : "Capture ID Photo"}
            </button>
            <button
              type="button"
              onClick={() => setRetryToken((t) => t + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 transition-colors min-h-[42px]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Live Camera
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
