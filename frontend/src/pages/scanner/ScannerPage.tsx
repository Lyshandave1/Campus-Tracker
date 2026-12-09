import { useCallback, useEffect, useRef, useState } from "react";
import { ReadyToScanScreen } from "../../components/ReadyToScanScreen";
import { StudentScanResultView } from "../../components/StudentScanResultView";
import { UnregisteredCardNotice } from "../../components/UnregisteredCardNotice";
import { useRealtimeEvents } from "../../hooks/useRealtimeEvents";
import { useRfidScanner } from "../../hooks/useRfidScanner";
import type {
  ScanErrorResponse,
  ScanSuccessResponse,
  StudentProfile,
  TerminalViewState,
} from "../../types/attendance";

const SUCCESS_RESET_SECONDS = 5;
const ERROR_RESET_SECONDS = 4;

export function ScannerPage() {
  const [viewState, setViewState] = useState<TerminalViewState>({
    status: "READY",
  });
  const [cards, setCards] = useState<StudentProfile[]>([]);

  const activeRequestIdRef = useRef<number>(0);

  const resetToReady = useCallback(() => {
    setViewState({ status: "READY" });
  }, []);

  const loadCards = useCallback(async () => {
    try {
      const response = await fetch("/api/attendance/cards", {
        cache: "no-store",
      });
      if (!response.ok) return;
      const data = (await response.json()) as { cards?: StudentProfile[] };
      setCards(data.cards ?? []);
    } catch {
      // Keep scanning available even if background student list sync retries later
    }
  }, []);

  useEffect(() => {
    void loadCards();
  }, [loadCards]);

  useRealtimeEvents(["students"], () => {
    void loadCards();
  });

  useEffect(() => {
    if (viewState.status !== "SUCCESS" && viewState.status !== "ERROR") {
      return;
    }

    const durationMs =
      (viewState.status === "SUCCESS"
        ? SUCCESS_RESET_SECONDS
        : ERROR_RESET_SECONDS) * 1000;

    const timer = window.setTimeout(() => {
      setViewState({ status: "READY" });
    }, durationMs);

    return () => window.clearTimeout(timer);
  }, [viewState]);

  const handleScan = useCallback(
    async (scanCode: string, capturedPhotoUrl?: string) => {
      const requestId = ++activeRequestIdRef.current;
      setViewState({ status: "PROCESSING", rfidUid: scanCode });

      try {
        const response = await fetch("/api/attendance/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scanCode }),
        });

        if (requestId !== activeRequestIdRef.current) return;

        if (response.ok) {
          const result = (await response.json()) as ScanSuccessResponse;
          setViewState({
            status: "SUCCESS",
            result,
            capturedPhotoUrl,
          });
          return;
        }

        const errorData = (await response.json().catch(() => ({}))) as Partial<ScanErrorResponse>;
        setViewState({
          status: "ERROR",
          rfidUid: errorData.rfidUid || scanCode,
          title: errorData.error || "Scan Rejected",
          message:
            errorData.message ||
            "Unable to verify this Student ID right now. Please try again.",
        });
      } catch (error) {
        if (requestId !== activeRequestIdRef.current) return;
        setViewState({
          status: "ERROR",
          rfidUid: scanCode,
          title: "Connection Error",
          message:
            error instanceof Error
              ? error.message
              : "Unable to communicate with attendance API.",
        });
      }
    },
    []
  );

  const { triggerScan } = useRfidScanner({
    onScan: handleScan,
    enabled: true,
  });

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 text-slate-900 overflow-x-hidden">
      <main
        className={`flex-1 w-full ${
          viewState.status === "SUCCESS" ? "max-w-6xl" : "max-w-5xl"
        } mx-auto px-3 sm:px-6 lg:px-8 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:py-6 flex items-start sm:items-center justify-center`}
      >
        <div className="w-full">
          <div
            className={
              viewState.status === "READY" || viewState.status === "PROCESSING"
                ? "block"
                : "hidden"
            }
          >
            <ReadyToScanScreen
              isProcessing={viewState.status !== "READY"}
              lastScannedUid={
                viewState.status === "PROCESSING"
                  ? viewState.rfidUid
                  : undefined
              }
              knownStudents={cards}
              onScan={triggerScan}
            />
          </div>

          {viewState.status === "SUCCESS" && (
            <StudentScanResultView
              result={viewState.result}
              fallbackPhotoUrl={viewState.capturedPhotoUrl}
            />
          )}

          {viewState.status === "ERROR" && (
            <UnregisteredCardNotice
              rfidUid={viewState.rfidUid}
              title={viewState.title}
              message={viewState.message}
              onResetNow={resetToReady}
            />
          )}
        </div>
      </main>
    </div>
  );
}
