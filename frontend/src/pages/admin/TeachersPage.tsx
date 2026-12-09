import { useCallback, useEffect, useState, type FormEvent } from "react";
import { KeyRound, Pencil, Plus, Trash2, Users } from "lucide-react";
import { EmptyState } from "../../components/EmptyState";
import { ConfirmModal, Modal } from "../../components/Modal";
import { PasswordInput } from "../../components/PasswordInput";
import { useRealtimeEvents } from "../../hooks/useRealtimeEvents";
import { getCached, setCached } from "../../lib/queryCache";
import type { StudentProfile } from "../../types/attendance";
import type { AdminTeacher, TeacherAssignment } from "../../types/portal";

function emptyAssignment(): TeacherAssignment {
  return { course: "", yearLevel: "", section: "", subject: "" };
}

function buildHints(list: StudentProfile[]) {
  return {
    courses: Array.from(new Set(list.map((s) => s.course).filter(Boolean))).sort(),
    yearLevels: Array.from(
      new Set(list.map((s) => s.yearLevel).filter(Boolean))
    ).sort(),
    sections: Array.from(
      new Set(list.map((s) => s.section).filter(Boolean))
    ).sort(),
  };
}

const TEACHERS_URL = "/api/admin/teachers";
const STUDENTS_URL = "/api/admin/students";

export function TeachersPage() {
  const initialCached = getCached<AdminTeacher[]>(TEACHERS_URL);
  const initialStudents = getCached<StudentProfile[]>(STUDENTS_URL);

  const [teachers, setTeachers] = useState<AdminTeacher[]>(
    () => initialCached ?? []
  );
  const [sectionHints, setSectionHints] = useState(() =>
    buildHints(initialStudents ?? [])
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

  const [resetModal, setResetModal] = useState<AdminTeacher | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [savingReset, setSavingReset] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminTeacher | null>(null);
  const [deletingTeacher, setDeletingTeacher] = useState(false);

  const loadTeachers = useCallback(async () => {
    try {
      const res = await fetch(TEACHERS_URL, { cache: "no-store" });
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

  const loadSectionHints = useCallback(async () => {
    try {
      const res = await fetch(STUDENTS_URL, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { students?: StudentProfile[] };
      const list = data.students ?? [];
      setCached(STUDENTS_URL, list);
      setSectionHints(buildHints(list));
    } catch {
      // Optional autocomplete hints
    }
  }, []);

  useEffect(() => {
    void loadTeachers();
    void loadSectionHints();
  }, [loadTeachers, loadSectionHints]);

  useRealtimeEvents(["teachers"], () => {
    void loadTeachers();
  });

  useRealtimeEvents(["students"], () => {
    void loadSectionHints();
  });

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
              course: a.course,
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
      assignments: prev.assignments.map((item, i) =>
        i === idx ? { ...item, [field]: value } : item
      ),
    }));
  };

  const handleSaveTeacher = async (e: FormEvent) => {
    e.preventDefault();
    setTeacherError(null);

    const cleanedAssignments = teacherForm.assignments.filter(
      (a) => a.course.trim() && a.yearLevel.trim() && a.section.trim()
    );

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

      const res = await fetch(url, {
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

  const handleResetTeacherPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetModal) return;
    setResetError(null);
    setSavingReset(true);
    try {
      const res = await fetch(
        `/api/admin/teachers/${resetModal.id}/reset-password`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ newPassword: resetPasswordValue }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setResetError(data.error || "Failed to reset password.");
        return;
      }
      setResetModal(null);
      setResetPasswordValue("");
    } catch {
      setResetError("Network error.");
    } finally {
      setSavingReset(false);
    }
  };

  const handleConfirmDeleteTeacher = async () => {
    if (!deleteTarget) return;
    setDeletingTeacher(true);
    try {
      const target = deleteTarget;
      const res = await fetch(`/api/admin/teachers/${target.id}`, {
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

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Create teacher accounts and assign their sections &amp; subjects.
        </p>
        <button
          type="button"
          onClick={openCreateTeacher}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium min-h-[42px] shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Teacher
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {!hasLoaded ? (
          <div className="p-6 text-sm text-slate-500 text-center">
            Loading teachers...
          </div>
        ) : teachers.length === 0 ? (
          <EmptyState
            icon={Users}
            message="No teacher accounts yet. Click “Add Teacher” to create one."
          />
        ) : (
          <div className="divide-y divide-slate-200">
            {teachers.map((t) => (
              <div
                key={t.id}
                className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900">
                      {t.fullName}
                    </p>
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-medium border capitalize ${
                        t.accountStatus === "active"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-slate-100 text-slate-600 border-slate-200"
                      }`}
                    >
                      {t.accountStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 break-all">
                    {t.email} • {t.department || "No department"}
                  </p>

                  {t.assignments.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {t.assignments.map((a, idx) => (
                        <span
                          key={a.id ?? idx}
                          className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-xs text-slate-700"
                        >
                          {a.course} ({a.yearLevel} - {a.section})
                          {a.subject ? ` • ${a.subject}` : ""}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 pt-1">
                      No assigned sections yet
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditTeacher(t)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[38px]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResetError(null);
                      setResetPasswordValue("");
                      setResetModal(t);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[38px]"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Reset Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(t)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-red-200 text-xs font-medium text-red-600 hover:bg-red-50 min-h-[38px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* TEACHER CREATE / EDIT MODAL */}
      {teacherModal.open && (
        <Modal
          title={
            teacherModal.editing
              ? "Edit Teacher & Sections"
              : "Create Teacher Account"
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
                    className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm min-h-[42px]"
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
                    className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm min-h-[42px]"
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
                    placeholder="e.g. Computer Studies"
                    className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm min-h-[42px]"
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
                          accountStatus: e.target.value as
                            | "active"
                            | "disabled",
                        }))
                      }
                      className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm bg-white min-h-[42px]"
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
                      minLength={6}
                      value={teacherForm.password}
                      onChange={(val) =>
                        setTeacherForm((p) => ({
                          ...p,
                          password: val,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm min-h-[42px]"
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

                <div className="space-y-2.5">
                  <datalist id="ct-courses-list">
                    {sectionHints.courses.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  <datalist id="ct-years-list">
                    {sectionHints.yearLevels.map((y) => (
                      <option key={y} value={y} />
                    ))}
                  </datalist>
                  <datalist id="ct-sections-list">
                    {sectionHints.sections.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                  {teacherForm.assignments.map((a, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-2.5 rounded-md border border-slate-200 bg-slate-50"
                    >
                      <input
                        list="ct-courses-list"
                        placeholder="Course (e.g. BSCS)"
                        value={a.course}
                        onChange={(e) =>
                          updateAssignmentField(idx, "course", e.target.value)
                        }
                        className="sm:col-span-4 px-2.5 py-2 rounded border border-slate-300 bg-white text-xs min-h-[38px]"
                      />
                      <input
                        list="ct-years-list"
                        placeholder="Year (e.g. 3rd Year)"
                        value={a.yearLevel}
                        onChange={(e) =>
                          updateAssignmentField(
                            idx,
                            "yearLevel",
                            e.target.value
                          )
                        }
                        className="sm:col-span-2 px-2.5 py-2 rounded border border-slate-300 bg-white text-xs min-h-[38px]"
                      />
                      <input
                        list="ct-sections-list"
                        placeholder="Section"
                        value={a.section}
                        onChange={(e) =>
                          updateAssignmentField(idx, "section", e.target.value)
                        }
                        className="sm:col-span-2 px-2.5 py-2 rounded border border-slate-300 bg-white text-xs min-h-[38px]"
                      />
                      <input
                        placeholder="Subject (e.g. CS 301)"
                        value={a.subject}
                        onChange={(e) =>
                          updateAssignmentField(idx, "subject", e.target.value)
                        }
                        className="sm:col-span-3 px-2.5 py-2 rounded border border-slate-300 bg-white text-xs min-h-[38px]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setTeacherForm((p) => ({
                            ...p,
                            assignments: p.assignments.filter(
                              (_, i) => i !== idx
                            ),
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
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
                  {teacherError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    setTeacherModal({ open: false, editing: null })
                  }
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

      {/* RESET TEACHER PASSWORD MODAL */}
      {resetModal && (
        <Modal
          title="Reset Teacher Password"
          onClose={() => setResetModal(null)}
          size="md"
        >
          <p className="text-xs text-slate-500 -mt-2 mb-4">
            {resetModal.fullName} ({resetModal.email})
          </p>
          <form onSubmit={handleResetTeacherPassword} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                New Password
              </label>
              <PasswordInput
                required
                minLength={6}
                value={resetPasswordValue}
                onChange={setResetPasswordValue}
                className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm min-h-[42px]"
              />
            </div>
            {resetError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
                {resetError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResetModal(null)}
                className="px-4 py-2 rounded-md border border-slate-300 text-sm font-medium text-slate-700 min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingReset}
                className="px-4 py-2 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium disabled:opacity-60 min-h-[42px]"
              >
                {savingReset ? "Resetting..." : "Reset Password"}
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
