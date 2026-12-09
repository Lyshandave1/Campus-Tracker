import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import type { Worker } from "tesseract.js";
import { Camera, CameraOff, RefreshCw, SwitchCamera } from "lucide-react";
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

// Reusable scratch buffers to avoid per-frame GC spikes on mobile browsers
let cachedPixelCapacity = 0;
let cachedLumBuffer = new Float32Array(0);
let cachedGrayBuffer = new Float32Array(0);
const tileMin = new Float32Array(64);
const tileMaxRaw = new Float32Array(64);
const tileMaxClean = new Float32Array(64);
const tileSum = new Float32Array(64);
const tilePixels = new Uint32Array(64);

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
 * Anti-glare tile contrast normalization + highlight compression + 3x3 unsharp mask.
 * Reuses preallocated typed arrays for smooth mobile/desktop frame processing.
 */
function preprocessFrameForOcr(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  invert: boolean
): number {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const pixelCount = width * height;

  if (pixelCount > cachedPixelCapacity) {
    cachedPixelCapacity = pixelCount;
    cachedLumBuffer = new Float32Array(pixelCount);
    cachedGrayBuffer = new Float32Array(pixelCount);
  }

  const grid = 8;
  tileMin.fill(255);
  tileMaxRaw.fill(0);
  tileMaxClean.fill(0);
  tileSum.fill(0);
  tilePixels.fill(0);

  let totalLumSum = 0;

  for (let y = 0; y < height; y++) {
    const ty = Math.min(grid - 1, Math.floor((y * grid) / height));
    const rowPixOffset = y * width;
    const rowByteOffset = rowPixOffset * 4;
    for (let x = 0; x < width; x++) {
      const tx = Math.min(grid - 1, Math.floor((x * grid) / width));
      const bIdx = rowByteOffset + x * 4;
      const lum =
        0.299 * data[bIdx] + 0.587 * data[bIdx + 1] + 0.114 * data[bIdx + 2];
      cachedLumBuffer[rowPixOffset + x] = lum;
      totalLumSum += lum;

      const tIdx = ty * grid + tx;
      if (lum < tileMin[tIdx]) tileMin[tIdx] = lum;
      if (lum > tileMaxRaw[tIdx]) tileMaxRaw[tIdx] = lum;
      if (lum <= 245 && lum > tileMaxClean[tIdx]) tileMaxClean[tIdx] = lum;
      tileSum[tIdx] += lum;
      tilePixels[tIdx] += 1;
    }
  }

  for (let y = 0; y < height; y++) {
    const ty = Math.min(grid - 1, Math.floor((y * grid) / height));
    const rowPixOffset = y * width;
    for (let x = 0; x < width; x++) {
      const tx = Math.min(grid - 1, Math.floor((x * grid) / width));
      const pIdx = rowPixOffset + x;
      const tIdx = ty * grid + tx;

      const tileMean =
        tilePixels[tIdx] > 0 ? tileSum[tIdx] / tilePixels[tIdx] : 128;
      const effectiveMax =
        tileMaxClean[tIdx] - tileMin[tIdx] >= 12
          ? tileMaxClean[tIdx]
          : tileMaxRaw[tIdx];
      const range = Math.max(20, effectiveMax - tileMin[tIdx]);
      const normalized = Math.max(
        0,
        Math.min(1, (cachedLumBuffer[pIdx] - tileMin[tIdx]) / range)
      );
      const gamma = tileMean > 155 ? 1.65 : 0.9;
      cachedGrayBuffer[pIdx] = Math.pow(normalized, gamma) * 255;
    }
  }

  for (let y = 0; y < height; y++) {
    const rowPixOffset = y * width;
    const rowByteOffset = rowPixOffset * 4;
    const isBorderY = y === 0 || y === height - 1;
    for (let x = 0; x < width; x++) {
      const pIdx = rowPixOffset + x;
      let val = cachedGrayBuffer[pIdx];
      if (!isBorderY && x > 0 && x < width - 1) {
        const sharp =
          5 * val -
          cachedGrayBuffer[pIdx - 1] -
          cachedGrayBuffer[pIdx + 1] -
          cachedGrayBuffer[pIdx - width] -
          cachedGrayBuffer[pIdx + width];
        val = 0.6 * sharp + 0.4 * val;
      }
      const clamped = Math.max(0, Math.min(255, Math.round(val)));
      const out = invert ? 255 - clamped : clamped;
      const bIdx = rowByteOffset + x * 4;
      data[bIdx] = out;
      data[bIdx + 1] = out;
      data[bIdx + 2] = out;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return pixelCount > 0 ? totalLumSum / pixelCount : 0;
}

function normalizeOcrDigits(token: string): string {
  return token
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/Z/g, "2")
    .replace(/S/g, "5")
    .replace(/G/g, "6")
    .replace(/B/g, "8");
}

function isEditDistanceOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    let diffs = 0;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i] && ++diffs > 1) return false;
    }
    return diffs === 1;
  }
  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i++;
      j++;
    } else if (!skipped) {
      skipped = true;
      j++;
    } else {
      return false;
    }
  }
  return true;
}

function extractCandidateIdCode(
  ocrText: string,
  knownLookup: Set<string>
): { matchedKnown: string | null; explicitId: string | null; numericToken: string | null } {
  const upper = ocrText.toUpperCase().replace(/(\d)\s+(?=\d)/g, "$1");
  const tokens = upper.match(/[A-Z0-9][A-Z0-9-]{3,19}/g) ?? [];

  for (const rawToken of tokens) {
    const candidates = [
      rawToken,
      rawToken.replace(/-/g, ""),
      normalizeOcrDigits(rawToken),
      normalizeOcrDigits(rawToken).replace(/-/g, ""),
    ];
    for (const candidate of candidates) {
      if (knownLookup.has(candidate)) {
        return { matchedKnown: candidate, explicitId: null, numericToken: null };
      }
    }
  }

  if (knownLookup.size > 0) {
    const knownList = Array.from(knownLookup);
    for (const rawToken of tokens) {
      const normalized = normalizeOcrDigits(rawToken).replace(/-/g, "");
      if (normalized.length < 5) continue;
      const fuzzyMatches = knownList.filter(
        (known) => known.length >= 5 && isEditDistanceOne(normalized, known)
      );
      if (fuzzyMatches.length === 1) {
        return {
          matchedKnown: fuzzyMatches[0],
          explicitId: null,
          numericToken: null,
        };
      }
    }
  }

  const labeledMatch = upper.match(
    /(?:STUDENT\s*(?:NO\.?|NUMBER|ID)|ID\s*(?:NO\.?|NUMBER))[:.\s#-]*([A-Z0-9-]{5,15})/
  );
  if (labeledMatch?.[1]) {
    return {
      matchedKnown: null,
      explicitId: labeledMatch[1],
      numericToken: null,
    };
  }

  const numericMatches = upper.match(/\b\d{5,12}\b/g) ?? [];
  return {
    matchedKnown: null,
    explicitId: null,
    numericToken: numericMatches[0] ?? null,
  };
}

const COURSE_STOP_WORDS = new Set([
  "BACHELOR",
  "ASSOCIATE",
  "OF",
  "IN",
  "AND",
  "THE",
  "FOR",
  "AT",
]);

interface StudentMatchEntry {
  studentNumber: string;
  cleanNumber: string;
  fullName: string;
  nameTokens: string[];
  courseTokens: string[];
}

function buildStudentSearchIndex(students: StudentProfile[]): StudentMatchEntry[] {
  return students.map((student) => {
    const cleanNumber = student.studentNumber.trim().toUpperCase().replace(/-/g, "");
    const nameTokens = Array.from(
      new Set(student.fullName.toUpperCase().match(/[A-Z]{3,}/g) ?? [])
    );
    const courseTokens = Array.from(
      new Set(
        (student.course.toUpperCase().match(/[A-Z]{3,}/g) ?? []).filter(
          (w) => !COURSE_STOP_WORDS.has(w)
        )
      )
    );
    return {
      studentNumber: student.studentNumber,
      cleanNumber,
      fullName: student.fullName,
      nameTokens,
      courseTokens,
    };
  });
}

function tokenMatchesOcrWords(
  target: string,
  ocrWords: string[],
  fuzzyMinLength: number
): boolean {
  for (const word of ocrWords) {
    if (word === target) return true;
    if (target.length >= fuzzyMinLength && isEditDistanceOne(target, word)) {
      return true;
    }
  }
  return false;
}

function hasPartialNumberMatch(
  cleanNumber: string,
  ocrDigits: string
): boolean {
  if (cleanNumber.length < 5 || ocrDigits.length < 4) return false;
  for (let start = 0; start <= cleanNumber.length - 4; start++) {
    const slice = cleanNumber.slice(start, start + 4);
    if (ocrDigits.includes(slice)) {
      return true;
    }
  }
  return false;
}

function matchStudentByNameAndCourse(
  ocrText: string,
  index: StudentMatchEntry[]
): { studentNumber: string; label: string } | null {
  if (index.length === 0) return null;

  const upper = ocrText.toUpperCase();
  const ocrDigits = normalizeOcrDigits(upper).replace(/[^A-Z0-9]/g, "");

  const partialMatches = index.filter((entry) =>
    hasPartialNumberMatch(entry.cleanNumber, ocrDigits)
  );
  if (partialMatches.length === 1) {
    return {
      studentNumber: partialMatches[0].studentNumber,
      label: partialMatches[0].fullName,
    };
  }

  const ocrWords = upper.match(/[A-Z]{3,}/g) ?? [];
  if (ocrWords.length === 0) return null;

  let bestScore = 0;
  let secondBestScore = 0;
  let bestEntry: StudentMatchEntry | null = null;

  for (const entry of index) {
    let nameHits = 0;
    let matchedFourPlusName = false;
    for (const token of entry.nameTokens) {
      if (tokenMatchesOcrWords(token, ocrWords, 4)) {
        nameHits += 1;
        if (token.length >= 4) {
          matchedFourPlusName = true;
        }
      }
    }

    let courseHits = 0;
    for (const token of entry.courseTokens) {
      if (tokenMatchesOcrWords(token, ocrWords, 5)) {
        courseHits += 1;
      }
    }

    const qualified =
      nameHits >= 2 ||
      (nameHits >= 1 && courseHits >= 1) ||
      (nameHits >= 1 && (index.length === 1 || matchedFourPlusName));
    if (!qualified) {
      continue;
    }

    const score = nameHits * 10 + courseHits * 4;
    if (score > bestScore) {
      secondBestScore = bestScore;
      bestScore = score;
      bestEntry = entry;
    } else if (score > secondBestScore) {
      secondBestScore = score;
    }
  }

  if (bestEntry && bestScore > secondBestScore) {
    return {
      studentNumber: bestEntry.studentNumber,
      label: bestEntry.fullName,
    };
  }

  return null;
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
let sharedPsmBlock: string = "6";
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
    sharedPsmBlock = PSM.SINGLE_BLOCK;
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

        // 2. Run fast anti-glare & sharpened Camera OCR across 4 prioritized passes
        const worker = workerRef.current;
        if (!worker) return;

        const passMode = passCounterRef.current % 4;
        passCounterRef.current += 1;

        const useCenterRoi = passMode !== 2;
        const rotate180 = passMode === 3;
        const invertContrast = passMode !== 1;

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

          ctx.save();
          if (rotate180) {
            ctx.translate(ocrWidth, ocrHeight);
            ctx.rotate(Math.PI);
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
          ctx.restore();
        } else {
          if (canvas.width !== ocrWidth || canvas.height !== ocrHeight) {
            canvas.width = ocrWidth;
            canvas.height = ocrHeight;
          }
          ctx.drawImage(video, 0, 0, ocrWidth, ocrHeight);
        }

        await worker.setParameters({
          tessedit_pageseg_mode: (passMode % 2 === 0
            ? sharedPsmSparse
            : sharedPsmBlock) as never,
        });

        const meanLum = preprocessFrameForOcr(
          ctx,
          ocrWidth,
          ocrHeight,
          invertContrast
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
          triggerIfNotRecent(matchedKnown);
          return;
        }

        if (nameCourseMatch) {
          triggerIfNotRecent(nameCourseMatch.studentNumber);
          return;
        }

        if (explicitId) {
          triggerIfNotRecent(explicitId);
          return;
        }

        if (numericToken) {
          const now = Date.now();
          const prev = consecutiveCandidateRef.current;
          if (prev.code === numericToken && now - prev.at < 4000) {
            const nextCount = prev.count + 1;
            consecutiveCandidateRef.current = {
              code: numericToken,
              count: nextCount,
              at: now,
            };
            if (nextCount >= 2) {
              consecutiveCandidateRef.current = { code: "", count: 0, at: 0 };
              triggerIfNotRecent(numericToken);
            }
          } else {
            consecutiveCandidateRef.current = {
              code: numericToken,
              count: 1,
              at: now,
            };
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

      preprocessFrameForOcr(ctx, canvas.width, canvas.height, false);
      const {
        data: { text },
      } = await worker.recognize(canvas);

      const { matchedKnown, explicitId, numericToken } = extractCandidateIdCode(
        text,
        knownCodesRef.current
      );
      const nameCourseMatch = matchedKnown
        ? null
        : matchStudentByNameAndCourse(text, studentIndexRef.current);

      const detected =
        matchedKnown ??
        nameCourseMatch?.studentNumber ??
        explicitId ??
        numericToken;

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
                ? "Auto-Scanning Student ID..."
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
