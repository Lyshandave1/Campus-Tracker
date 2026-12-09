import { useEffect, useState } from "react";
import {
  formatDate,
  formatTimeWithSeconds,
  getScanResultStatus,
  statusBadgeClass,
  type ScanResultTone,
} from "../lib/formatters";
import type { ScanSuccessResponse } from "../types/attendance";

const BANNER_TONE_CLASS: Record<ScanResultTone, string> = {
  success: "bg-emerald-600 text-white",
  timeout: "bg-indigo-600 text-white",
  duplicate: "bg-amber-500 text-white",
  completed: "bg-emerald-700 text-white",
};

interface StudentScanResultViewProps {
  result: ScanSuccessResponse;
  fallbackPhotoUrl?: string;
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function StudentScanResultView({
  result,
  fallbackPhotoUrl,
}: StudentScanResultViewProps) {
  const { student, attendance } = result;
  const status = getScanResultStatus(attendance);
  const [imgError, setImgError] = useState<boolean>(false);

  useEffect(() => {
    setImgError(false);
  }, [student.photoUrl, fallbackPhotoUrl]);

  const displayPhotoUrl = !imgError
    ? (student.photoUrl ?? fallbackPhotoUrl ?? null)
    : null;

  return (
    <section
      aria-label="Student Attendance Confirmation"
      className="w-full bg-white border border-slate-200 rounded-lg overflow-hidden"
    >
      {/* Scan Outcome Banner */}
      <div
        role="status"
        className={`px-6 py-3 sm:px-8 ${BANNER_TONE_CLASS[status.tone]}`}
      >
        <p className="text-base sm:text-lg font-bold tracking-tight">
          {status.headline}
        </p>
        {status.detail && (
          <p className="text-xs sm:text-sm opacity-90 mt-0.5">{status.detail}</p>
        )}
      </div>

      {/* Student Identity Profile */}
      <div className="flex flex-col md:flex-row">
        {/* Left Column: Enlarged Photo + Student Number */}
        <div className="md:w-72 lg:w-80 shrink-0 bg-slate-50/80 border-b md:border-b-0 md:border-r border-slate-200 p-6 sm:p-8 flex flex-col items-center justify-center text-center">
          <div className="w-44 h-52 sm:w-56 sm:h-64 rounded-md border border-slate-200 bg-white overflow-hidden mb-5 flex items-center justify-center">
            {displayPhotoUrl ? (
              <img
                src={displayPhotoUrl}
                alt={`${student.fullName} profile`}
                onError={() => setImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-slate-100 flex flex-col items-center justify-center text-slate-600">
                <span className="text-4xl font-bold tracking-tight text-slate-700">
                  {getInitials(student.fullName)}
                </span>
                <span className="text-xs font-medium text-slate-500 mt-1">
                  No Photo Set
                </span>
              </div>
            )}
          </div>

          <h2 className="md:hidden text-xl font-bold text-slate-900 tracking-tight mb-2">
            {student.fullName}
          </h2>

          <div className="inline-flex items-center px-3 py-1.5 rounded bg-white border border-slate-200 text-sm font-mono font-semibold text-slate-800 tabular-nums">
            ID: {student.studentNumber}
          </div>
        </div>

        {/* Right Column: Structured Academic & Attendance Details */}
        <div className="flex-1 p-6 sm:p-8 lg:p-10 min-w-0">
          <div className="hidden md:block pb-5 mb-6 border-b border-slate-200">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              {student.fullName}
            </h2>
          </div>

          <dl className="grid grid-cols-2 gap-x-8 gap-y-6">
            <div className="col-span-2 sm:col-span-1">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Full Name
              </dt>
              <dd className="mt-1 text-base sm:text-lg font-semibold text-slate-900 break-words">
                {student.fullName}
              </dd>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Student Number
              </dt>
              <dd className="mt-1 text-base sm:text-lg font-mono font-semibold text-slate-900 tabular-nums">
                {student.studentNumber}
              </dd>
            </div>

            <div className="col-span-2">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Course / Program
              </dt>
              <dd className="mt-1 text-base sm:text-lg font-semibold text-slate-900 break-words">
                {student.course}
              </dd>
            </div>

            <div className="col-span-1">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Year Level
              </dt>
              <dd className="mt-1 text-base sm:text-lg font-semibold text-slate-900">
                {student.yearLevel}
              </dd>
            </div>

            <div className="col-span-1">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Section
              </dt>
              <dd className="mt-1 text-base sm:text-lg font-semibold text-slate-900">
                {student.section}
              </dd>
            </div>

            <div className="col-span-2 pt-5 border-t border-slate-200">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Attendance Status
              </dt>
              <dd className="mt-2">
                <span
                  className={`inline-flex items-center px-3 py-1 rounded text-sm font-semibold border ${statusBadgeClass(
                    status.label
                  )}`}
                >
                  {status.label}
                </span>
              </dd>
            </div>

            <div className="col-span-1">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Time In
              </dt>
              <dd className="mt-1 text-base sm:text-lg font-mono font-semibold text-slate-900 tabular-nums">
                {formatTimeWithSeconds(attendance.timeIn)}
              </dd>
              <dd className="text-xs text-slate-500 tabular-nums mt-0.5">
                {formatDate(attendance.timeIn)}
              </dd>
            </div>

            <div className="col-span-1">
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Time Out
              </dt>
              <dd className="mt-1 text-base sm:text-lg font-mono font-semibold text-slate-900 tabular-nums">
                {formatTimeWithSeconds(attendance.timeOut)}
              </dd>
              <dd className="text-xs text-slate-500 tabular-nums mt-0.5">
                {formatDate(attendance.timeOut)}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}
