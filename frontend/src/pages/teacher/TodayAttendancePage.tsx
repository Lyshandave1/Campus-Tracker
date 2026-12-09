import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Search,
  UserX,
  Users,
} from "lucide-react";
import { ClassSelect } from "../../components/ClassSelect";
import { DatePicker } from "../../components/DatePicker";
import { EmptyState } from "../../components/EmptyState";
import { ModernSelect } from "../../components/ModernSelect";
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
      const res = await apiFetch(url, {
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
      const res = await apiFetch(`/api/teacher/attendance/${studentId}`, {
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

  const summaryCounts = useMemo(() => {
    let present = 0;
    let lateOrExcused = 0;
    let absentOrUnscanned = 0;
    for (const row of todayRows) {
      if (
        row.status === "Present" ||
        row.status === "Time-In" ||
        row.status === "Time-Out" ||
        row.status === "Attendance Completed"
      ) {
        present += 1;
      } else if (row.status === "Late" || row.status === "Excused") {
        lateOrExcused += 1;
      } else {
        absentOrUnscanned += 1;
      }
    }
    return {
      total: todayRows.length,
      present,
      lateOrExcused,
      absentOrUnscanned,
    };
  }, [todayRows]);

  const handleExportToday = () => {
    const sectionLabel = selectedClass?.section || "all";
    downloadCsv(
      `attendance-${sectionLabel}-${todayDate}.csv`,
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 leading-tight">
              Total Students
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
              {summaryCounts.total}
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
              {summaryCounts.present}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 leading-tight">
              Late / Excused
            </p>
            <p className="text-xl sm:text-2xl font-bold text-amber-700 tabular-nums mt-0.5">
              {summaryCounts.lateOrExcused}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center shrink-0">
            <UserX className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 whitespace-nowrap">
              Absent
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
              {summaryCounts.absentOrUnscanned}
            </p>
          </div>
        </div>
      </div>

      {/* Main Attendance Card */}
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-5 bg-slate-50/80 border-b border-slate-200/80 flex flex-col xl:flex-row xl:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 flex-1">
            <ClassSelect
              classes={classes}
              selectedClassId={selectedClassId}
              onSelectClassId={onSelectClassId}
              className="sm:col-span-2 lg:col-span-4"
            />

            <DatePicker
              label="Date"
              value={todayDate}
              onChange={setTodayDate}
              className="lg:col-span-2"
            />

            <div className="lg:col-span-4">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                Search Student
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400">
                  <Search className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Name or Student No."
                  className="w-full pl-9 pr-3 h-11 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            <ModernSelect
              label="Status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "ALL", label: "All Status" },
                { value: "Time-In", label: "Time-In" },
                { value: "Time-Out", label: "Time-Out" },
                { value: "Not Yet Scanned", label: "Not Yet Scanned" },
                { value: "Late", label: "Late" },
                { value: "Excused", label: "Excused" },
                { value: "Absent", label: "Absent" },
              ]}
              className="lg:col-span-2"
            />
          </div>

          <button
            type="button"
            onClick={handleExportToday}
            className="w-full xl:w-auto inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition-all shrink-0"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>

        {!hasLoaded ? (
          <div className="p-8 text-sm text-slate-500 text-center">
            Loading class attendance...
          </div>
        ) : filteredTodayRows.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title={
              classes.length === 0
                ? "No Assigned Sections Yet"
                : "No Attendance Records"
            }
            message={
              classes.length === 0
                ? "Ask the school administrator to assign your sections and subjects to start tracking attendance."
                : "No students match your current section or filter criteria."
            }
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3.5">Student No.</th>
                    <th className="px-5 py-3.5">Full Name</th>
                    <th className="px-5 py-3.5">Time In</th>
                    <th className="px-5 py-3.5">Time Out</th>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Update Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTodayRows.map((row) => {
                    const selectVal = MANUAL_STATUSES.has(row.status)
                      ? row.status
                      : "";
                    return (
                      <tr
                        key={row.studentId}
                        className="hover:bg-blue-50/30 transition-colors"
                      >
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
                        <td className="px-5 py-3.5 text-right">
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
