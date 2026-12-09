import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCheck, Download } from "lucide-react";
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

interface TodayAttendancePageProps {
  classes: TeacherAssignment[];
  selectedClassId: number | null;
  onSelectClassId: (id: number) => void;
}

const MANUAL_STATUSES = new Set(["Present", "Late", "Excused", "Absent"]);

export function TodayAttendancePage({
  classes,
  selectedClassId,
  onSelectClassId,
}: TodayAttendancePageProps) {
  const defaultToday = getLocalDateString();
  const initialUrl = selectedClassId
    ? `/api/teacher/attendance?assignmentId=${selectedClassId}&date=${encodeURIComponent(defaultToday)}`
    : null;
  const initialCached = initialUrl
    ? getCached<TeacherAttendanceRow[]>(initialUrl)
    : undefined;

  const [todayDate, setTodayDate] = useState<string>(() => defaultToday);
  const [todayRows, setTodayRows] = useState<TeacherAttendanceRow[]>(
    () => initialCached ?? []
  );
  const [hasLoaded, setHasLoaded] = useState<boolean>(
    () => initialCached !== undefined
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? null,
    [classes, selectedClassId]
  );

  const loadTodayAttendance = useCallback(async () => {
    abortRef.current?.abort();
    if (!selectedClassId) {
      setTodayRows([]);
      setHasLoaded(true);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    const url = `/api/teacher/attendance?assignmentId=${selectedClassId}&date=${encodeURIComponent(
      todayDate
    )}`;
    const cached = getCached<TeacherAttendanceRow[]>(url);
    if (cached !== undefined) {
      setTodayRows(cached);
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
      setTodayRows(list);
      setHasLoaded(true);
    } catch (err) {
      if ((err as { name?: string }).name === "AbortError") return;
    }
  }, [selectedClassId, todayDate]);

  useEffect(() => {
    void loadTodayAttendance();
    return () => abortRef.current?.abort();
  }, [loadTodayAttendance]);

  useRealtimeEvents(["attendance", "students"], () => {
    void loadTodayAttendance();
  });

  const filteredTodayRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return todayRows.filter((row) => {
      if (statusFilter !== "ALL" && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.fullName.toLowerCase().includes(q) ||
        row.studentNumber.toLowerCase().includes(q)
      );
    });
  }, [todayRows, searchQuery, statusFilter]);

  const handleManualStatus = async (
    studentId: number,
    nextStatus: "Present" | "Late" | "Excused" | "Absent"
  ) => {
    if (!selectedClassId) return;
    setUpdatingId(studentId);
    try {
      const res = await fetch(`/api/teacher/attendance/${studentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assignmentId: selectedClassId,
          date: todayDate,
          status: nextStatus,
        }),
      });
      if (res.ok) {
        const url = `/api/teacher/attendance?assignmentId=${selectedClassId}&date=${encodeURIComponent(
          todayDate
        )}`;
        setTodayRows((prev) => {
          const next = prev.map((row) =>
            row.studentId === studentId ? { ...row, status: nextStatus } : row
          );
          setCached(url, next);
          return next;
        });
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const handleExportToday = () => {
    if (!selectedClass) return;
    downloadCsv(
      `attendance-${selectedClass.section}-${todayDate}.csv`,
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
      filteredTodayRows.map((r) => [
        todayDate,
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap gap-3 flex-1">
            <ClassSelect
              classes={classes}
              selectedClassId={selectedClassId}
              onSelectClassId={onSelectClassId}
              className="w-full sm:w-auto sm:min-w-[280px]"
            />

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Date
              </label>
              <input
                type="date"
                value={todayDate}
                onChange={(e) => setTodayDate(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
              />
            </div>

            <div className="sm:col-span-2 lg:w-56">
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Search Student
              </label>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Name or Student No."
                className="w-full px-3 py-2 rounded-md border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Status
              </label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
              >
                <option value="ALL">All Status</option>
                <option value="Time-In">Time-In</option>
                <option value="Time-Out">Time-Out</option>
                <option value="Not Yet Scanned">Not Yet Scanned</option>
                <option value="Late">Late</option>
                <option value="Excused">Excused</option>
                <option value="Absent">Absent</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportToday}
            disabled={filteredTodayRows.length === 0}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-800 disabled:opacity-50 min-h-[42px] shrink-0"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>

        {!hasLoaded ? (
          <div className="p-6 text-sm text-slate-500 text-center">
            Loading class attendance...
          </div>
        ) : filteredTodayRows.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            message="No students found for this section."
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Student No.</th>
                    <th className="px-4 py-3 font-medium">Full Name</th>
                    <th className="px-4 py-3 font-medium">Time In</th>
                    <th className="px-4 py-3 font-medium">Time Out</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">
                      Update Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredTodayRows.map((row) => {
                    const selectVal = MANUAL_STATUSES.has(row.status)
                      ? row.status
                      : "";
                    return (
                      <tr key={row.studentId} className="hover:bg-slate-50/60">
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
                        <td className="px-4 py-3 text-right">
                          <select
                            aria-label={`Status for ${row.fullName}`}
                            disabled={updatingId === row.studentId}
                            value={selectVal}
                            onChange={(e) => {
                              const val = e.target.value as
                                | "Present"
                                | "Late"
                                | "Excused"
                                | "Absent";
                              if (val) void handleManualStatus(row.studentId, val);
                            }}
                            className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          >
                            <option value="" disabled>
                              Set status...
                            </option>
                            <option value="Present">Present</option>
                            <option value="Late">Late</option>
                            <option value="Excused">Excused</option>
                            <option value="Absent">Absent</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-slate-200">
              {filteredTodayRows.map((row) => {
                const selectVal = MANUAL_STATUSES.has(row.status)
                  ? row.status
                  : "";
                return (
                  <div key={row.studentId} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 break-words">
                          {row.fullName}
                        </p>
                        <p className="text-xs font-mono text-slate-500">
                          {row.studentNumber}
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

                    <select
                      aria-label={`Status for ${row.fullName}`}
                      disabled={updatingId === row.studentId}
                      value={selectVal}
                      onChange={(e) => {
                        const val = e.target.value as
                          | "Present"
                          | "Late"
                          | "Excused"
                          | "Absent";
                        if (val) void handleManualStatus(row.studentId, val);
                      }}
                      className="w-full px-3 py-2 rounded-md border border-slate-300 bg-white text-sm text-slate-800 min-h-[42px]"
                    >
                      <option value="" disabled>
                        Update status...
                      </option>
                      <option value="Present">Present</option>
                      <option value="Late">Late</option>
                      <option value="Excused">Excused</option>
                      <option value="Absent">Absent</option>
                    </select>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
