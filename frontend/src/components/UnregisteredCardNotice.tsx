import { AlertCircle, ArrowLeft } from "lucide-react";

interface UnregisteredCardNoticeProps {
  rfidUid: string;
  title: string;
  message: string;
  onResetNow: () => void;
}

export function UnregisteredCardNotice({
  rfidUid,
  title,
  message,
  onResetNow,
}: UnregisteredCardNoticeProps) {
  return (
    <section
      aria-label="RFID Verification Error"
      className="w-full bg-white border border-red-200 rounded-lg overflow-hidden"
    >
      <div className="h-1.5 w-full bg-red-600" />
      <div className="px-6 py-10 sm:px-10 text-center">
        <div className="mx-auto w-12 h-12 rounded-md bg-red-50 border border-red-200 flex items-center justify-center text-red-700 mb-4">
          <AlertCircle className="w-6 h-6" strokeWidth={2} />
        </div>

        <p className="text-xs font-semibold uppercase tracking-wider text-red-700 mb-1.5">
          Scan Rejected
        </p>
        <h2 className="text-xl font-bold text-slate-900 mb-2">{title}</h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto mb-5 leading-relaxed">
          {message}
        </p>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded bg-slate-100 border border-slate-200 text-xs font-mono text-slate-700 mb-6">
          <span>Card UID:</span>
          <span className="font-semibold text-slate-900">{rfidUid}</span>
        </div>

        <div>
          <button
            type="button"
            onClick={onResetNow}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Return to Ready Screen
          </button>
        </div>
      </div>
    </section>
  );
}
