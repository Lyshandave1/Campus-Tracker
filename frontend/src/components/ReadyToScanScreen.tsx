import { memo, useEffect, useState } from "react";
import { CameraIdScanner } from "./CameraIdScanner";
import type { StudentProfile } from "../types/attendance";

interface ReadyToScanScreenProps {
  isProcessing?: boolean;
  lastScannedUid?: string;
  knownStudents: StudentProfile[];
  onScan: (code: string, capturedImageUrl?: string) => void;
}

const LiveClock = memo(function LiveClock() {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const formattedTime = now.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  const formattedDate = now.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <div className="text-right leading-tight shrink-0 whitespace-nowrap">
      <div className="text-xs sm:text-sm font-mono font-semibold text-slate-900 tabular-nums">
        {formattedTime}
      </div>
      <div className="text-[11px] text-slate-500 tabular-nums">
        {formattedDate}
      </div>
    </div>
  );
});

export function ReadyToScanScreen({
  isProcessing = false,
  lastScannedUid,
  knownStudents,
  onScan,
}: ReadyToScanScreenProps) {
  return (
    <section
      aria-label="Student ID Auto-Scanner Terminal"
      className="w-full bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      <div className="p-3 sm:p-6">
        <div className="mb-3 sm:mb-4 flex items-center justify-between gap-2 sm:gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-xl font-bold text-slate-900 tracking-tight leading-snug truncate">
              {isProcessing
                ? `Verifying ${lastScannedUid ?? "ID"}...`
                : "Scan Your ID"}
            </h2>
          </div>

          <LiveClock />
        </div>

        <CameraIdScanner
          active={!isProcessing}
          knownStudents={knownStudents}
          onScan={onScan}
        />
      </div>
    </section>
  );
}
