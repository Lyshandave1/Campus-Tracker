import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardList, Download } from "lucide-react";
import { EmptyState } from "../../components/EmptyState";
import { useRealtimeEvents } from "../../hooks/useRealtimeEvents";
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
      const res = await fetch(url, {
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

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 flex-1">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                From
              </label>
              <input
                type="date"
                value={logFrom}
                onChange={(e) => setLogFrom(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                To
              </label>
              <input
                type="date"
                value={logTo}
                onChange={(e) => setLogTo(e.target.value)}
                className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Course
              </label>
              <input
                type="text"
                value={logCourse}
                onChange={(e) => setLogCourse(e.target.value)}
                placeholder="All courses"
                className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Section
              </label>
              <input
                type="text"
                value={logSection}
                onChange={(e) => setLogSection(e.target.value)}
                placeholder="All sections"
                className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Search
              </label>
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Name or Student No."
                className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportLogs}
            disabled={logs.length === 0}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-800 disabled:opacity-50 min-h-[42px] shrink-0"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>

        {!hasLoaded ? (
          <div className="p-6 text-sm text-slate-500 text-center">
            Loading logs...
          </div>
        ) : logs.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            message="No attendance logs found for these filters."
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
                    <th className="px-4 py-3 font-medium">Course</th>
                    <th className="px-4 py-3 font-medium">Year Level</th>
                    <th className="px-4 py-3 font-medium">Section</th>
                    <th className="px-4 py-3 font-medium">Time In</th>
                    <th className="px-4 py-3 font-medium">Time Out</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {logs.map((row, idx) => (
                    <tr
                      key={`${row.date}-${row.studentId}-${idx}`}
                      className="hover:bg-slate-50/60"
                    >
                      <td className="px-4 py-3 tabular-nums text-slate-700 whitespace-nowrap">
                        {row.date}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                        {row.studentNumber}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {row.fullName}
                      </td>
                      <td
                        className="px-4 py-3 text-slate-600 whitespace-nowrap"
                        title={row.course}
                      >
                        {formatCourseShort(row.course)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {row.yearLevel}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {row.section}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-600 whitespace-nowrap">
                        {formatTime(row.timeIn)}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-600 whitespace-nowrap">
                        {formatTime(row.timeOut)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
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
              {logs.map((row, idx) => (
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
                  <p className="text-xs text-slate-600" title={row.course}>
                    {formatCourseShort(row.course)} • {row.yearLevel} •{" "}
                    {row.section}
                  </p>
                  <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums pt-0.5">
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
