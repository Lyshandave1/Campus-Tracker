import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  BookOpen,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { EmptyState } from "../../components/EmptyState";
import { ConfirmModal, Modal } from "../../components/Modal";
import { PasswordInput } from "../../components/PasswordInput";
import { UserAvatar } from "../../components/UserAvatar";
import { useRealtimeEvents } from "../../hooks/useRealtimeEvents";
import { apiFetch } from "../../lib/api";
import { formatCourseShort } from "../../lib/formatters";
import { getCached, setCached } from "../../lib/queryCache";
import type { AdminTeacher, TeacherAssignment } from "../../types/portal";

function emptyAssignment(): TeacherAssignment {
  return { course: "", yearLevel: "", section: "", subject: "" };
}

interface GroupedSection {
  key: string;
  course: string;
  yearLevel: string;
  section: string;
  subjects: string[];
}

/** Merges multiple subjects under the same (course, yearLevel, section) into one compact pill. */
function groupAssignmentsBySection(
  assignments: TeacherAssignment[]
): GroupedSection[] {
  const map = new Map<string, GroupedSection>();
  for (const a of assignments) {
    const shortCourse = formatCourseShort(a.course);
    const key = `${shortCourse.toLowerCase()}|${a.yearLevel.trim().toLowerCase()}|${a.section.trim().toLowerCase()}`;
    const existing = map.get(key);
    if (existing) {
      if (a.subject && !existing.subjects.includes(a.subject)) {
        existing.subjects.push(a.subject);
      }
    } else {
      map.set(key, {
        key,
        course: a.course,
        yearLevel: a.yearLevel,
        section: a.section,
        subjects: a.subject ? [a.subject] : [],
      });
    }
  }
  return Array.from(map.values());
}

const TEACHERS_URL = "/api/admin/teachers";
const MAX_VISIBLE_SECTION_CHIPS = 3;

export function TeachersPage() {
  const initialCached = getCached<AdminTeacher[]>(TEACHERS_URL);

  const [teachers, setTeachers] = useState<AdminTeacher[]>(
    () => initialCached ?? []
  );
  const [teacherSearch, setTeacherSearch] = useState("");
  const [expandedTeacherIds, setExpandedTeacherIds] = useState<Set<number>>(
    () => new Set()
  );
  const [hasLoaded, setHasLoaded] = useState<boolean>(
    () => initialCached !== undefined
  );
  const [teacherModal, setTeacherModal] = useState<{
    open: boolean;
    editing: AdminTeacher | null;
  }>({ open: false, editing: null });
  const [teacherForm, setTeacherForm] = useState({
    fullName: "",
    email: "",
    department: "",
    password: "",
    accountStatus: "active" as "active" | "disabled",
    assignments: [emptyAssignment()],
  });
  const [teacherError, setTeacherError] = useState<string | null>(null);
  const [savingTeacher, setSavingTeacher] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminTeacher | null>(null);
  const [deletingTeacher, setDeletingTeacher] = useState(false);

  const loadTeachers = useCallback(async () => {
    try {
      const res = await apiFetch(TEACHERS_URL, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { teachers?: AdminTeacher[] };
      const list = data.teachers ?? [];
      setCached(TEACHERS_URL, list);
      setTeachers(list);
      setHasLoaded(true);
    } catch {
      // Keep cached data visible
    }
  }, []);

  useEffect(() => {
    void loadTeachers();
  }, [loadTeachers]);

  useRealtimeEvents(["teachers"], () => {
    void loadTeachers();
  });

  const toggleExpandTeacher = (teacherId: number) => {
    setExpandedTeacherIds((prev) => {
      const next = new Set(prev);
      if (next.has(teacherId)) {
        next.delete(teacherId);
      } else {
        next.add(teacherId);
      }
      return next;
    });
  };

  const openCreateTeacher = () => {
    setTeacherError(null);
    setTeacherForm({
      fullName: "",
      email: "",
      department: "",
      password: "",
      accountStatus: "active",
      assignments: [emptyAssignment()],
    });
    setTeacherModal({ open: true, editing: null });
  };

  const openEditTeacher = (t: AdminTeacher) => {
    setTeacherError(null);
    setTeacherForm({
      fullName: t.fullName,
      email: t.email,
      department: t.department,
      password: "",
      accountStatus: t.accountStatus,
      assignments:
        t.assignments.length > 0
          ? t.assignments.map((a) => ({
              course: formatCourseShort(a.course),
              yearLevel: a.yearLevel,
              section: a.section,
              subject: a.subject,
            }))
          : [emptyAssignment()],
    });
    setTeacherModal({ open: true, editing: t });
  };

  const updateAssignmentField = (
    idx: number,
    field: keyof TeacherAssignment,
    value: string
  ) => {
    setTeacherForm((prev) => ({
      ...prev,
      assignments: prev.assignments.map((a, i) =>
        i === idx ? { ...a, [field]: value } : a
      ),
    }));
  };

  const handleSaveTeacher = async (e: FormEvent) => {
    e.preventDefault();
    setTeacherError(null);

    const cleanedAssignments = teacherForm.assignments
      .map((a) => ({
        course: formatCourseShort(a.course),
        yearLevel: a.yearLevel.trim(),
        section: a.section.trim(),
        subject: a.subject.trim(),
      }))
      .filter((a) => a.course || a.yearLevel || a.section || a.subject);

    for (const a of cleanedAssignments) {
      if (!a.course || !a.yearLevel || !a.section) {
        setTeacherError(
          "Each assigned section must include Course, Year Level, and Section."
        );
        return;
      }
    }

    setSavingTeacher(true);
    try {
      const isEditing = Boolean(teacherModal.editing);
      const url = isEditing
        ? `/api/admin/teachers/${teacherModal.editing!.id}`
        : TEACHERS_URL;
      const payload = isEditing
        ? {
            fullName: teacherForm.fullName,
            email: teacherForm.email,
            department: teacherForm.department,
            accountStatus: teacherForm.accountStatus,
            assignments: cleanedAssignments,
          }
        : {
            fullName: teacherForm.fullName,
            email: teacherForm.email,
            department: teacherForm.department,
            password: teacherForm.password,
            assignments: cleanedAssignments,
          };

      const res = await apiFetch(url, {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        teacher?: AdminTeacher;
        error?: string;
      };
      if (!res.ok) {
        setTeacherError(data.error || "Failed to save teacher.");
        return;
      }
      if (data.teacher) {
        const saved = data.teacher;
        setTeachers((prev) => {
          const next = isEditing
            ? prev.map((item) => (item.id === saved.id ? saved : item))
            : [...prev, saved].sort((a, b) =>
                a.fullName.localeCompare(b.fullName)
              );
          setCached(TEACHERS_URL, next);
          return next;
        });
      }
      setTeacherModal({ open: false, editing: null });
      void loadTeachers();
    } catch {
      setTeacherError("Network error while saving teacher.");
    } finally {
      setSavingTeacher(false);
    }
  };

  const handleConfirmDeleteTeacher = async () => {
    if (!deleteTarget) return;
    setDeletingTeacher(true);
    try {
      const target = deleteTarget;
      const res = await apiFetch(`/api/admin/teachers/${target.id}`, {
        method: "DELETE",
      });
      if (!res.ok) return;
      setTeachers((prev) => {
        const next = prev.filter((item) => item.id !== target.id);
        setCached(TEACHERS_URL, next);
        return next;
      });
      setDeleteTarget(null);
    } catch {
      // Ignore transient error
    } finally {
      setDeletingTeacher(false);
    }
  };

  const filteredTeachers = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return teachers;
    return teachers.filter((t) => {
      if (
        t.fullName.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        (t.department || "").toLowerCase().includes(q)
      ) {
        return true;
      }
      return t.assignments.some(
        (a) =>
          a.course.toLowerCase().includes(q) ||
          formatCourseShort(a.course).toLowerCase().includes(q) ||
          a.yearLevel.toLowerCase().includes(q) ||
          a.section.toLowerCase().includes(q) ||
          (a.subject || "").toLowerCase().includes(q)
      );
    });
  }, [teachers, teacherSearch]);

  const teacherStats = useMemo(() => {
    let active = 0;
    let totalAssignments = 0;
    for (const t of teachers) {
      if (t.accountStatus === "active") active += 1;
      totalAssignments += t.assignments.length;
    }
    return { total: teachers.length, active, totalAssignments };
  }, [teachers]);

  const inputClass =
    "w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 min-h-[42px]";

  return (
    <div className="space-y-5">
      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-3.5">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 whitespace-nowrap">
              Teachers
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
              {teacherStats.total}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
            <UserCheck className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 whitespace-nowrap">
              Active
            </p>
            <p className="text-xl sm:text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
              {teacherStats.active}
            </p>
          </div>
        </div>

        <div className="col-span-2 sm:col-span-1 bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm flex items-center gap-2.5 sm:gap-3.5">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-sky-50 border border-sky-100 text-sky-600 flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-normal sm:tracking-wider text-slate-500 leading-tight">
              Assigned Classes
            </p>
            <p className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
              {teacherStats.totalAssignments}
            </p>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 bg-slate-50/80 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="relative w-full sm:max-w-sm">
            <span className="pointer-events-none absolute inset-y-0 left-0 pl-3 flex items-center text-slate-400">
              <Search className="w-4 h-4" />
            </span>
            <input
              type="text"
              value={teacherSearch}
              onChange={(e) => setTeacherSearch(e.target.value)}
              placeholder="Search teacher name, email, department, or section..."
              className="w-full pl-9 pr-3 h-11 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
          <button
            type="button"
            onClick={openCreateTeacher}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 h-11 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.99] text-white text-sm font-semibold shadow-sm shadow-blue-700/20 transition-all shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Teacher
          </button>
        </div>

        {!hasLoaded ? (
          <div className="p-8 text-sm text-slate-500 text-center">
            Loading teachers...
          </div>
        ) : filteredTeachers.length === 0 ? (
          <EmptyState
            icon={Users}
            title={
              teachers.length === 0 ? "No Teacher Accounts Yet" : "No Matches"
            }
            message={
              teachers.length === 0
                ? "Click “Add Teacher” to create a faculty account and assign classes."
                : "No teachers match your search."
            }
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredTeachers.map((t) => {
              const grouped = groupAssignmentsBySection(t.assignments);
              const isExpanded = expandedTeacherIds.has(t.id);
              const visibleGroups = isExpanded
                ? grouped
                : grouped.slice(0, MAX_VISIBLE_SECTION_CHIPS);
              const hiddenCount = grouped.length - visibleGroups.length;

              return (
                <div
                  key={t.id}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-blue-50/20 transition-colors"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <UserAvatar
                      name={t.fullName}
                      email={t.email}
                      avatarUrl={t.avatarUrl}
                      size="md"
                    />
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900">
                          {t.fullName}
                        </p>
                        {t.accountStatus === "disabled" ? (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-medium border bg-slate-100 text-slate-600 border-slate-200">
                            Disabled
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-medium border bg-emerald-50 text-emerald-700 border-emerald-200">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 break-all">
                        {t.email} • {t.department || "No department"}
                      </p>

                      {grouped.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {visibleGroups.map((g) => (
                            <span
                              key={g.key}
                              title={g.course}
                              className="px-2.5 py-0.5 rounded-lg bg-blue-50/70 border border-blue-100 text-xs font-medium text-blue-800"
                            >
                              {formatCourseShort(g.course)} ({g.yearLevel} -{" "}
                              {g.section})
                              {g.subjects.length > 0
                                ? ` • ${g.subjects.join(", ")}`
                                : ""}
                            </span>
                          ))}
                          {hiddenCount > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleExpandTeacher(t.id)}
                              className="px-2.5 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-200/70"
                            >
                              +{hiddenCount} more
                            </button>
                          )}
                          {isExpanded &&
                            grouped.length > MAX_VISIBLE_SECTION_CHIPS && (
                              <button
                                type="button"
                                onClick={() => toggleExpandTeacher(t.id)}
                                className="px-2 py-0.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-700"
                              >
                                Show less
                              </button>
                            )}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400 pt-1">
                          No assigned sections yet
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => openEditTeacher(t)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 h-10 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(t)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 h-10 rounded-xl border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* TEACHER CREATE / EDIT MODAL */}
      {teacherModal.open && (
        <Modal
          title={
            teacherModal.editing ? "Edit Teacher & Sections" : "Add Teacher"
          }
          onClose={() => setTeacherModal({ open: false, editing: null })}
          size="2xl"
        >
          <form onSubmit={handleSaveTeacher} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name
                </label>
                <input
                  required
                  value={teacherForm.fullName}
                  onChange={(e) =>
                    setTeacherForm((p) => ({
                      ...p,
                      fullName: e.target.value,
                    }))
                  }
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={teacherForm.email}
                  onChange={(e) =>
                    setTeacherForm((p) => ({ ...p, email: e.target.value }))
                  }
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Department
                </label>
                <input
                  required
                  value={teacherForm.department}
                  onChange={(e) =>
                    setTeacherForm((p) => ({
                      ...p,
                      department: e.target.value,
                    }))
                  }
                  placeholder="e.g. BSCS"
                  className={inputClass}
                />
              </div>

              {teacherModal.editing ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Account Status
                  </label>
                  <select
                    value={teacherForm.accountStatus}
                    onChange={(e) =>
                      setTeacherForm((p) => ({
                        ...p,
                        accountStatus: e.target.value as "active" | "disabled",
                      }))
                    }
                    className={`${inputClass} bg-white`}
                  >
                    <option value="active">Active</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Initial Password
                  </label>
                  <PasswordInput
                    required
                    minLength={8}
                    placeholder="Min. 8 chars (letter + number)"
                    value={teacherForm.password}
                    onChange={(val) =>
                      setTeacherForm((p) => ({
                        ...p,
                        password: val,
                      }))
                    }
                    className={inputClass}
                  />
                </div>
              )}
            </div>

            {/* Multi-Section & Subjects */}
            <div className="pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Assigned Sections &amp; Subjects
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setTeacherForm((p) => ({
                      ...p,
                      assignments: [...p.assignments, emptyAssignment()],
                    }))
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 py-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Section
                </button>
              </div>

              <div className="max-h-56 overflow-y-auto no-scrollbar space-y-2.5">
                {teacherForm.assignments.map((a, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-2.5 rounded-md border border-slate-200 bg-slate-50"
                  >
                    <input
                      placeholder="Course (e.g. BSCS)"
                      value={a.course}
                      onChange={(e) =>
                        updateAssignmentField(idx, "course", e.target.value)
                      }
                      className="sm:col-span-4 px-2.5 py-2 rounded border border-slate-300 bg-white text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[38px]"
                    />
                    <input
                      placeholder="Year (e.g. 3rd Year)"
                      value={a.yearLevel}
                      onChange={(e) =>
                        updateAssignmentField(idx, "yearLevel", e.target.value)
                      }
                      className="sm:col-span-2 px-2.5 py-2 rounded border border-slate-300 bg-white text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[38px]"
                    />
                    <input
                      placeholder="Section"
                      value={a.section}
                      onChange={(e) =>
                        updateAssignmentField(idx, "section", e.target.value)
                      }
                      className="sm:col-span-2 px-2.5 py-2 rounded border border-slate-300 bg-white text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[38px]"
                    />
                    <input
                      placeholder="Subject (e.g. CS 301)"
                      value={a.subject}
                      onChange={(e) =>
                        updateAssignmentField(idx, "subject", e.target.value)
                      }
                      className="sm:col-span-3 px-2.5 py-2 rounded border border-slate-300 bg-white text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[38px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setTeacherForm((p) => ({
                          ...p,
                          assignments: p.assignments.filter((_, i) => i !== idx),
                        }))
                      }
                      className="sm:col-span-1 flex items-center justify-center p-2 rounded text-red-600 hover:bg-red-50 min-h-[38px]"
                      aria-label="Remove section"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {teacherError && (
              <p className="text-xs text-red-600" role="alert">
                {teacherError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTeacherModal({ open: false, editing: null })}
                className="px-4 py-2 rounded-md border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTeacher}
                className="px-4 py-2 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium disabled:opacity-60 min-h-[42px]"
              >
                {savingTeacher ? "Saving..." : "Save Teacher"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* DELETE TEACHER CONFIRM MODAL */}
      {deleteTarget && (
        <ConfirmModal
          title="Delete Teacher"
          description={`Delete teacher account ${deleteTarget.fullName} (${deleteTarget.email})? This will also remove all assigned sections for this teacher.`}
          confirmLabel="Delete"
          busy={deletingTeacher}
          onConfirm={() => void handleConfirmDeleteTeacher()}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
