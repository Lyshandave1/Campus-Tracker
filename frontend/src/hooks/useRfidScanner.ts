import { useCallback, useEffect, useRef } from "react";

interface UseRfidScannerOptions {
  onScan: (rfidUid: string, capturedPhotoUrl?: string) => void;
  enabled?: boolean;
}

/**
 * Unified RFID input abstraction supporting both:
 * 1. Physical USB HID keyboard-wedge RFID readers (rapid keystrokes ending in Enter)
 * 2. Camera OCR / Barcode scans via triggerScan(uid, capturedPhotoUrl)
 */
export function useRfidScanner({
  onScan,
  enabled = true,
}: UseRfidScannerOptions) {
  const bufferRef = useRef<string>("");
  const lastKeyTimeRef = useRef<number>(0);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const triggerScan = useCallback(
    (rawUid: string, capturedPhotoUrl?: string) => {
      if (!enabled) return;
      const cleaned = rawUid.trim().replace(/\s+/g, "").toUpperCase();
      if (cleaned.length >= 3) {
        onScanRef.current(cleaned, capturedPhotoUrl);
      }
    },
    [enabled]
  );

  useEffect(() => {
    if (!enabled) return;

    const MAX_INTER_KEY_MS = 120;
    const MIN_UID_LENGTH = 3;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }

      const now = performance.now();
      const timeSinceLastKey = now - lastKeyTimeRef.current;

      if (event.key === "Enter") {
        if (bufferRef.current.length >= MIN_UID_LENGTH) {
          event.preventDefault();
          const scannedUid = bufferRef.current;
          bufferRef.current = "";
          lastKeyTimeRef.current = 0;
          triggerScan(scannedUid);
        } else {
          bufferRef.current = "";
        }
        return;
      }

      if (/^[a-zA-Z0-9:-]$/.test(event.key)) {
        if (timeSinceLastKey > MAX_INTER_KEY_MS) {
          bufferRef.current = "";
        }
        bufferRef.current += event.key;
        lastKeyTimeRef.current = now;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [enabled, triggerScan]);

  return { triggerScan };
}
