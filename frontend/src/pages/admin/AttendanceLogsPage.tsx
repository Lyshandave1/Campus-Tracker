import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Search,
} from "lucide-react";
import { DatePicker } from "../../components/DatePicker";
import { EmptyState } from "../../components/EmptyState";
import { useRealtimeEvents } from "../../hooks/useRealtimeEvents";
import { apiFetch } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import {
  formatCourseShort,
  formatTime,
  getLocalDateString,
  statusBadgeClass,
} from "../../lib/formatters";
import { getCached, setCached } from "../../lib/queryCache";
import type { AdminAttendanceRow } from "../../types/portal";

export function AttendanceLogsPage() {
  const defaultToday = getLocalDateString();
  const initialUrl = `/api/admin/attendance?from=${encodeURIComponent(defaultToday)}&to=${encodeURIComponent(defaultToday)}`;
  const initialCached = getCached<AdminAttendanceRow[]>(initialUrl);

  const [logs, setLogs] = useState<AdminAttendanceRow[]>(
    () => initialCached ?? []
  );
  const [hasLoaded, setHasLoaded] = useState<boolean>(
    () => initialCached !== undefined
  );
  const [logFrom, setLogFrom] = useState(() => defaultToday);
  const [logTo, setLogTo] = useState(() => defaultToday);
  const [logCourse, setLogCourse] = useState("");
  const [logSection, setLogSection] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [debouncedFilters, setDebouncedFilters] = useState({
    course: "",
    section: "",
    search: "",
  });
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedFilters({
        course: logCourse.trim(),
        section: logSection.trim(),
        search: logSearch.trim(),
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [logCourse, logSection, logSearch]);

  const loadLogs = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const params = new URLSearchParams({ from: logFrom, to: logTo });
    if (debouncedFilters.course) params.set("course", debouncedFilters.course);
    if (debouncedFilters.section) params.set("section", debouncedFilters.section);
    if (debouncedFilters.search) params.set("search", debouncedFilters.search);
    const url = `/api/admin/attendance?${params.toString()}`;

    const cached = getCached<AdminAttendanceRow[]>(url);
    if (cached !== undefined) {
      setLogs(cached);
      setHasLoaded(true);
    }

    try {
      const res = await apiFetch(url, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { records?: AdminAttendanceRow[] };
      const list = data.records ?? [];
      setCached(url, list);
      setLogs(list);
      setHasLoaded(true);
    } catch (err) {
      if ((err as { name?: string }).name === "AbortError") return;
    }
  }, [logFrom, logTo, debouncedFilters]);

  useEffect(() => {
    void loadLogs();
    return () => abortRef.current?.abort();
  }, [loadLogs]);

  useRealtimeEvents(["attendance", "students"], () => {
    void loadLogs();
  });

  const handleExportLogs = () => {
    downloadCsv(
      `campustrack-logs-${logFrom}-to-${logTo}.csv`,
      [
        "Date",
        "Student Number",
        "Full Name",
        "Course",
        "Year Level",
        "Section",
        "Time In",
        "Time Out",
        "Status",
      ],
      logs.map((r) => [
        r.date,
        r.studentNumber,
        r.fullName,
        r.course,
        r.yearLevel,
        r.section,
        formatTime(r.timeIn),
        formatTime(r.timeOut),
        r.status,
      ])
    );
  };

  const logStats = useMemo(() => {
    let present = 0;
    let flagged = 0;
    for (const r of logs) {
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
    return { total: logs.length, present, flagged };
  }, [logs]);

  return (
    <div className="space-y-5">
      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-3.5">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
            <ClipboardList className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 leading-tight">
              Total Logs
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
              {logStats.total}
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
              {logStats.present}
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
              {logStats.flagged}
            </p>
          </div>
        </div>
      </div>

      {/* Main Logs Card */}
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-5 bg-slate-50/80 border-b border-slate-200/80 flex flex-col xl:flex-row xl:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 flex-1">
            <DatePicker label="From" value={logFrom} onChange={setLogFrom} />
            <DatePicker label="To" value={logTo} onChange={setLogTo} />
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                Course
              </label>
              <input
                type="text"
                value={logCourse}
                onChange={(e) => setLogCourse(e.target.value)}
                placeholder="All courses"
                className="w-full px-3 h-11 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                Section
              </label>
              <input
                type="text"
                value={logSection}
                onChange={(e) => setLogSection(e.target.value)}
                placeholder="All sections"
                className="w-full px-3 h-11 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                Search
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400">
                  <Search className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Name or Student No."
                  className="w-full pl-9 pr-3 h-11 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportLogs}
            className="w-full xl:w-auto inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition-all shrink-0"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>

        {!hasLoaded ? (
          <div className="p-8 text-sm text-slate-500 text-center">
            Loading logs...
          </div>
        ) : logs.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No Attendance Logs"
            message="No attendance logs found for the selected date range and filters."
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
                    <th className="px-5 py-3.5">Course</th>
                    <th className="px-5 py-3.5">Year Level</th>
                    <th className="px-5 py-3.5">Section</th>
                    <th className="px-5 py-3.5">Time In</th>
                    <th className="px-5 py-3.5">Time Out</th>
                    <th className="px-5 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.map((row, idx) => (
                    <tr
                      key={`${row.date}-${row.studentId}-${idx}`}
                      className="hover:bg-blue-50/30 transition-colors"
                    >
                      <td className="px-5 py-3.5 tabular-nums text-slate-700 whitespace-nowrap">
                        {row.date}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-slate-700 whitespace-nowrap">
                        {row.studentNumber}
                      </td>
                      <td className="px-5 py-3.5 font-medium text-slate-900">
                        {row.fullName}
                      </td>
                      <td
                        className="px-5 py-3.5 text-slate-600 whitespace-nowrap"
                        title={row.course}
                      >
                        {formatCourseShort(row.course)}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 whitespace-nowrap">
                        {row.yearLevel}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 whitespace-nowrap">
                        {row.section}
                      </td>
                      <td className="px-5 py-3.5 tabular-nums text-slate-600 whitespace-nowrap">
                        {formatTime(row.timeIn)}
                      </td>
                      <td className="px-5 py-3.5 tabular-nums text-slate-600 whitespace-nowrap">
                        {formatTime(row.timeOut)}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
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
            <div className="md:hidden divide-y divide-slate-100">
              {logs.map((row, idx) => (
                <div
                  key={`${row.date}-${row.studentId}-${idx}`}
                  className="p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {row.fullName}
                      </p>
                      <p className="text-xs font-mono text-slate-500 mt-0.5">
                        {row.studentNumber} • {row.date}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full border text-xs font-medium shrink-0 ${statusBadgeClass(
                        row.status
                      )}`}
                    >
                      {row.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      title={row.course}
                      className="px-2 py-0.5 rounded-lg bg-slate-100 text-xs font-medium text-slate-700"
                    >
                      {formatCourseShort(row.course)}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-xs font-medium text-slate-700">
                      {row.yearLevel} • {row.section}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-0.5 text-xs tabular-nums">
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100 text-slate-600">
                      <span className="text-slate-400 mr-1">In:</span>
                      <span className="font-medium text-slate-800">
                        {formatTime(row.timeIn)}
                      </span>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100 text-slate-600">
                      <span className="text-slate-400 mr-1">Out:</span>
                      <span className="font-medium text-slate-800">
                        {formatTime(row.timeOut)}
                      </span>
                    </div>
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
