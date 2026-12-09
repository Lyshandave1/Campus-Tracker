import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, History } from "lucide-react";
import { ClassSelect } from "../../components/ClassSelect";
import { EmptyState } from "../../components/EmptyState";
import { useRealtimeEvents } from "../../hooks/useRealtimeEvents";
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
      const res = await fetch(url, {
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

  const handleExportHistory = () => {
    if (!selectedClass) return;
    downloadCsv(
      `attendance-history-${selectedClass.section}-${fromDate}-to-${toDate}.csv`,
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
        selectedClass.course,
        selectedClass.yearLevel,
        selectedClass.section,
        selectedClass.subject,
        formatTime(r.timeIn),
        formatTime(r.timeOut),
        r.status,
      ])
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
            <ClassSelect
              classes={classes}
              selectedClassId={selectedClassId}
              onSelectClassId={onSelectClassId}
            />
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                From Date
              </label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-slate-300 bg-white text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                To Date
              </label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-slate-300 bg-white text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportHistory}
            disabled={historyRows.length === 0}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-800 disabled:opacity-50 min-h-[42px] shrink-0"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>

        {!hasLoaded ? (
          <div className="p-6 text-sm text-slate-500 text-center">
            Loading attendance history...
          </div>
        ) : historyRows.length === 0 ? (
          <EmptyState
            icon={History}
            message="No attendance logs recorded for this date range."
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">Student No.</th>
                    <th className="px-4 py-3 font-medium">Full Name</th>
                    <th className="px-4 py-3 font-medium">Time In</th>
                    <th className="px-4 py-3 font-medium">Time Out</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {historyRows.map((row, idx) => (
                    <tr
                      key={`${row.date}-${row.studentId}-${idx}`}
                      className="hover:bg-slate-50/60"
                    >
                      <td className="px-4 py-3 text-slate-700 tabular-nums">
                        {row.date}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700">
                        {row.studentNumber}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {row.fullName}
                      </td>
                      <td className="px-4 py-3 text-slate-600 tabular-nums">
                        {formatTime(row.timeIn)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 tabular-nums">
                        {formatTime(row.timeOut)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded border text-xs font-medium ${statusBadgeClass(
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
