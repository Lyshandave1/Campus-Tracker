import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Users } from "lucide-react";
import { EmptyState } from "../../components/EmptyState";
import { useRealtimeEvents } from "../../hooks/useRealtimeEvents";
import { apiFetch } from "../../lib/api";
import { formatCourseShort } from "../../lib/formatters";
import { getCached, setCached } from "../../lib/queryCache";
import type { StudentProfile } from "../../types/attendance";
import type { TeacherAssignment } from "../../types/portal";

interface MySectionsPageProps {
  classes: TeacherAssignment[];
  selectedClassId: number | null;
  onSelectClassId: (id: number) => void;
}

export function MySectionsPage({
  classes,
  selectedClassId,
  onSelectClassId,
}: MySectionsPageProps) {
  const initialUrl = selectedClassId
    ? `/api/teacher/roster?assignmentId=${selectedClassId}`
    : null;
  const initialCached = initialUrl
    ? getCached<StudentProfile[]>(initialUrl)
    : undefined;

  const [roster, setRoster] = useState<StudentProfile[]>(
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

  const loadRoster = useCallback(async () => {
    abortRef.current?.abort();
    if (!selectedClassId) {
      setRoster([]);
      setHasLoaded(true);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;

    const url = `/api/teacher/roster?assignmentId=${selectedClassId}`;
    const cached = getCached<StudentProfile[]>(url);
    if (cached !== undefined) {
      setRoster(cached);
      setHasLoaded(true);
    }

    try {
      const res = await apiFetch(url, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { students?: StudentProfile[] };
      const list = data.students ?? [];
      setCached(url, list);
      setRoster(list);
      setHasLoaded(true);
    } catch (err) {
      if ((err as { name?: string }).name === "AbortError") return;
    }
  }, [selectedClassId]);

  useEffect(() => {
    void loadRoster();
    return () => abortRef.current?.abort();
  }, [loadRoster]);

  useRealtimeEvents(["students"], () => {
    void loadRoster();
  });

  return (
    <div className="space-y-5">
      {classes.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {classes.map((c) => {
            const selected = c.id === selectedClassId;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => c.id && onSelectClassId(c.id)}
                className={`text-left p-5 rounded-2xl border transition-all shadow-sm ${
                  selected
                    ? "bg-blue-50/50 border-blue-600 ring-2 ring-blue-600/15"
                    : "bg-white border-slate-200/90 hover:border-blue-300 hover:shadow"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {c.yearLevel} • Section {c.section}
                    </p>
                    <p
                      className="text-base font-bold text-slate-900 mt-1"
                      title={c.course}
                    >
                      {formatCourseShort(c.course)}
                    </p>
                  </div>
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      selected
                        ? "bg-blue-600 text-white"
                        : "bg-blue-50 text-blue-600 border border-blue-100"
                    }`}
                  >
                    <BookOpen className="w-4 h-4" />
                  </div>
                </div>
                <p className="inline-flex items-center px-2.5 py-1 rounded-lg bg-blue-50 text-xs font-semibold text-blue-700 mt-3.5">
                  {c.subject || "Advisory / General Section"}
                </p>
              </button>
            );
          })}
        </div>
      )}

      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 bg-slate-50/80 border-b border-slate-200/80 flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 truncate">
            Student Roster{" "}
            {selectedClass
              ? `— ${selectedClass.yearLevel} Sec ${selectedClass.section}`
              : ""}
          </h2>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-600 shrink-0">
            {roster.length} student{roster.length === 1 ? "" : "s"}
          </span>
        </div>

        {!hasLoaded ? (
          <div className="p-8 text-sm text-slate-500 text-center">
            Loading roster...
          </div>
        ) : roster.length === 0 ? (
          <EmptyState
            icon={Users}
            title={
              classes.length === 0
                ? "No Assigned Sections Yet"
                : "No Enrolled Students"
            }
            message={
              classes.length === 0
                ? "Ask the school administrator to assign your sections and subjects to view your class roster."
                : "No enrolled students in this section yet."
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
                    <th className="px-5 py-3.5">Course</th>
                    <th className="px-5 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {roster.map((student) => (
                    <tr
                      key={student.id}
                      className="hover:bg-blue-50/30 transition-colors"
                    >
                      <td className="px-5 py-3.5 font-mono text-slate-700">
                        {student.studentNumber}
                      </td>
                      <td className="px-5 py-3.5 font-medium text-slate-900">
                        {student.fullName}
                      </td>
                      <td
                        className="px-5 py-3.5 text-slate-600 whitespace-nowrap"
                        title={student.course}
                      >
                        {formatCourseShort(student.course)}
                      </td>
                      <td className="px-5 py-3.5 capitalize text-slate-700">
                        {student.enrollmentStatus}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {roster.map((student) => (
                <div key={student.id} className="p-4 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {student.fullName}
                      </p>
                      <p className="text-xs font-mono text-slate-500">
                        {student.studentNumber}
                      </p>
                    </div>
                    <span className="text-xs capitalize text-slate-600 bg-slate-100 px-2 py-0.5 rounded shrink-0">
                      {student.enrollmentStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600" title={student.course}>
                    {formatCourseShort(student.course)}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
