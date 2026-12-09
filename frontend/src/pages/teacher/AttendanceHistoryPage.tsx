import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  History,
} from "lucide-react";
import { ClassSelect } from "../../components/ClassSelect";
import { DatePicker } from "../../components/DatePicker";
import { EmptyState } from "../../components/EmptyState";
import { useRealtimeEvents } from "../../hooks/useRealtimeEvents";
import { apiFetch } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import {
  formatTime,
  getLocalDateString,
  statusBadgeClass,
} from "../../lib/formatters";
import { getCached, setCached } from "../../lib/queryCache";
import type {
  TeacherAssignment,
  TeacherAttendanceRow,
} from "../../types/portal";

interface AttendanceHistoryPageProps {
  classes: TeacherAssignment[];
  selectedClassId: number | null;
  onSelectClassId: (id: number) => void;
}

export function AttendanceHistoryPage({
  classes,
  selectedClassId,
  onSelectClassId,
}: AttendanceHistoryPageProps) {
  const defaultTo = getLocalDateString();
  const defaultFrom = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return getLocalDateString(d);
  })();
  const initialUrl = selectedClassId
    ? `/api/teacher/attendance?assignmentId=${selectedClassId}&from=${encodeURIComponent(defaultFrom)}&to=${encodeURIComponent(defaultTo)}`
    : null;
  const initialCached = initialUrl
    ? getCached<TeacherAttendanceRow[]>(initialUrl)
    : undefined;

  const [fromDate, setFromDate] = useState<string>(() => defaultFrom);
  const [toDate, setToDate] = useState<string>(() => defaultTo);
  const [historyRows, setHistoryRows] = useState<TeacherAttendanceRow[]>(
    () => initialCached ?? []
  );
  const [hasLoaded, setHasLoaded] = useState<boolean>(
    () => initialCached !== undefined
  );
  const abortRef = useRef<AbortController | null>(null);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? null,
    [classes, selectedClassId]
  );

  const loadHistory = useCallback(async () => {
    abortRef.current?.abort();
    if (!selectedClassId) {
      setHistoryRows([]);
      setHasLoaded(true);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    const url = `/api/teacher/attendance?assignmentId=${selectedClassId}&from=${encodeURIComponent(
      fromDate
    )}&to=${encodeURIComponent(toDate)}`;
    const cached = getCached<TeacherAttendanceRow[]>(url);
    if (cached !== undefined) {
      setHistoryRows(cached);
      setHasLoaded(true);
    }

    try {
      const res = await apiFetch(url, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { records?: TeacherAttendanceRow[] };
      const list = data.records ?? [];
      setCached(url, list);
      setHistoryRows(list);
      setHasLoaded(true);
    } catch (err) {
      if ((err as { name?: string }).name === "AbortError") return;
    }
  }, [selectedClassId, fromDate, toDate]);

  useEffect(() => {
    void loadHistory();
    return () => abortRef.current?.abort();
  }, [loadHistory]);

  useRealtimeEvents(["attendance"], () => {
    void loadHistory();
  });

  const historyStats = useMemo(() => {
    let present = 0;
    let flagged = 0;
    for (const r of historyRows) {
      if (
        r.status === "Present" ||
        r.status === "Time-In" ||
        r.status === "Time-Out" ||
        r.status === "Attendance Completed"
      ) {
        present += 1;
      } else {
        flagged += 1;
      }
    }
    return { total: historyRows.length, present, flagged };
  }, [historyRows]);

  const handleExportHistory = () => {
    const sectionLabel = selectedClass?.section || "all";
    downloadCsv(
      `attendance-history-${sectionLabel}-${fromDate}-to-${toDate}.csv`,
      [
        "Date",
        "Student Number",
        "Full Name",
        "Course",
        "Year",
        "Section",
        "Subject",
        "Time In",
        "Time Out",
        "Status",
      ],
      historyRows.map((r) => [
        r.date,
        r.studentNumber,
        r.fullName,
        selectedClass?.course ?? "",
        selectedClass?.yearLevel ?? "",
        selectedClass?.section ?? "",
        selectedClass?.subject ?? "",
        formatTime(r.timeIn),
        formatTime(r.timeOut),
        r.status,
      ])
    );
  };

  return (
    <div className="space-y-5">
      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-3.5">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
            <ClipboardList className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 whitespace-nowrap">
              Total Logs
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
              {historyStats.total}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 whitespace-nowrap">
              Present
            </p>
            <p className="text-xl sm:text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
              {historyStats.present}
            </p>
          </div>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 whitespace-nowrap">
              Late / Absent
            </p>
            <p className="text-xl sm:text-2xl font-bold text-amber-700 tabular-nums mt-0.5">
              {historyStats.flagged}
            </p>
          </div>
        </div>
      </div>

      {/* Main History Card */}
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-5 bg-slate-50/80 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 flex-1">
            <ClassSelect
              classes={classes}
              selectedClassId={selectedClassId}
              onSelectClassId={onSelectClassId}
              className="sm:col-span-6"
            />
            <DatePicker
              label="From Date"
              value={fromDate}
              onChange={setFromDate}
              className="sm:col-span-3"
            />
            <DatePicker
              label="To Date"
              value={toDate}
              onChange={setToDate}
              className="sm:col-span-3"
            />
          </div>

          <button
            type="button"
            onClick={handleExportHistory}
            className="w-full lg:w-auto inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition-all shrink-0"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>

        {!hasLoaded ? (
          <div className="p-8 text-sm text-slate-500 text-center">
            Loading attendance history...
          </div>
        ) : historyRows.length === 0 ? (
          <EmptyState
            icon={History}
            title={
              classes.length === 0
                ? "No Assigned Sections Yet"
                : "No Attendance Logs"
            }
            message={
              classes.length === 0
                ? "Ask the school administrator to assign your sections and subjects to view attendance history."
                : "No attendance logs recorded for this date range."
            }
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3.5">Date</th>
                    <th className="px-5 py-3.5">Student No.</th>
                    <th className="px-5 py-3.5">Full Name</th>
                    <th className="px-5 py-3.5">Time In</th>
                    <th className="px-5 py-3.5">Time Out</th>
                    <th className="px-5 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyRows.map((row, idx) => (
                    <tr
                      key={`${row.date}-${row.studentId}-${idx}`}
                      className="hover:bg-blue-50/30 transition-colors"
                    >
                      <td className="px-5 py-3.5 text-slate-700 tabular-nums">
                        {row.date}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-slate-700">
                        {row.studentNumber}
                      </td>
                      <td className="px-5 py-3.5 font-medium text-slate-900">
                        {row.fullName}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 tabular-nums">
                        {formatTime(row.timeIn)}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 tabular-nums">
                        {formatTime(row.timeOut)}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full border text-xs font-medium ${statusBadgeClass(
                            row.status
                          )}`}
                        >
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {historyRows.map((row, idx) => (
                <div
                  key={`${row.date}-${row.studentId}-${idx}`}
                  className="p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {row.fullName}
                      </p>
                      <p className="text-xs font-mono text-slate-500">
                        {row.studentNumber} • {row.date}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded border text-xs font-medium shrink-0 ${statusBadgeClass(
                        row.status
                      )}`}
                    >
                      {row.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                    <span>In: {formatTime(row.timeIn)}</span>
                    <span>Out: {formatTime(row.timeOut)}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
