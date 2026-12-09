import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { GraduationCap, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { EmptyState } from "../../components/EmptyState";
import { ConfirmModal, Modal } from "../../components/Modal";
import { useRealtimeEvents } from "../../hooks/useRealtimeEvents";
import { formatCourseShort } from "../../lib/formatters";
import { getCached, setCached } from "../../lib/queryCache";
import type { StudentProfile } from "../../types/attendance";

interface CsvStudentRow {
  studentNumber: string;
  fullName: string;
  course: string;
  yearLevel: string;
  section: string;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[\s_-]+/g, "");
}

function parseStudentsCsv(text: string): CsvStudentRow[] {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    throw new Error("CSV must include a header row and at least one student row.");
  }

  const headers = parseCsvLine(lines[0]).map(normalizeHeader);
  const findCol = (aliases: string[]) =>
    headers.findIndex((h) => aliases.includes(h));

  const idIdx = findCol(["studentid", "studentnumber", "studentno", "id"]);
  const nameIdx = findCol(["fullname", "name", "studentname"]);
  const courseIdx = findCol(["course", "program"]);
  const yearIdx = findCol(["yearlevel", "year", "yr"]);
  const sectionIdx = findCol(["section", "sec"]);

  if (
    idIdx === -1 ||
    nameIdx === -1 ||
    courseIdx === -1 ||
    yearIdx === -1 ||
    sectionIdx === -1
  ) {
    throw new Error(
      "CSV headers must include Student ID, Full Name, Course, Year, and Section."
    );
  }

  const rows: CsvStudentRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const studentNumber = (cols[idIdx] ?? "").trim();
    const fullName = (cols[nameIdx] ?? "").trim();
    const course = (cols[courseIdx] ?? "").trim();
    const yearLevel = (cols[yearIdx] ?? "").trim();
    const section = (cols[sectionIdx] ?? "").trim();

    if (!studentNumber || !fullName || !course || !yearLevel || !section) {
      continue;
    }
    rows.push({ studentNumber, fullName, course, yearLevel, section });
  }

  if (rows.length === 0) {
    throw new Error("No valid student rows found in the CSV file.");
  }
  return rows;
}

const EMPTY_FORM = {
  studentNumber: "",
  fullName: "",
  course: "",
  yearLevel: "",
  section: "",
  rfidUid: "",
  photoUrl: "",
  enrollmentStatus: "enrolled",
};

const STUDENTS_BASE_URL = "/api/admin/students";

export function StudentsPage() {
  const initialCached = getCached<StudentProfile[]>(STUDENTS_BASE_URL);
  const [students, setStudents] = useState<StudentProfile[]>(
    () => initialCached ?? []
  );
  const [studentSearch, setStudentSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [hasLoaded, setHasLoaded] = useState<boolean>(
    () => initialCached !== undefined
  );
  const [studentModal, setStudentModal] = useState<{
    open: boolean;
    editing: StudentProfile | null;
  }>({ open: false, editing: null });
  const [deleteTarget, setDeleteTarget] = useState<StudentProfile | null>(null);
  const [deletingStudent, setDeletingStudent] = useState(false);
  const [studentForm, setStudentForm] = useState(EMPTY_FORM);
  const [studentError, setStudentError] = useState<string | null>(null);
  const [savingStudent, setSavingStudent] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(studentSearch.trim());
    }, 180);
    return () => window.clearTimeout(timer);
  }, [studentSearch]);

  const loadStudents = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const url = debouncedSearch
      ? `${STUDENTS_BASE_URL}?search=${encodeURIComponent(debouncedSearch)}`
      : STUDENTS_BASE_URL;

    const cached = getCached<StudentProfile[]>(url);
    if (cached !== undefined) {
      setStudents(cached);
      setHasLoaded(true);
    }

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { students?: StudentProfile[] };
      const list = data.students ?? [];
      setCached(url, list);
      setStudents(list);
      setHasLoaded(true);
    } catch (err) {
      if ((err as { name?: string }).name === "AbortError") return;
    }
  }, [debouncedSearch]);

  useEffect(() => {
    void loadStudents();
    return () => abortRef.current?.abort();
  }, [loadStudents]);

  useRealtimeEvents(["students"], () => {
    void loadStudents();
  });

  const handleImportCsv = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImporting(true);
    try {
      const content = await file.text();
      const parsedRows = parseStudentsCsv(content);
      const res = await fetch("/api/admin/students/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ students: parsedRows }),
      });
      if (res.ok) {
        await loadStudents();
      }
    } catch {
      // Silently ignore invalid CSV file selection
    } finally {
      setImporting(false);
    }
  };

  const openCreateStudent = () => {
    setStudentError(null);
    setStudentForm(EMPTY_FORM);
    setStudentModal({ open: true, editing: null });
  };

  const openEditStudent = (s: StudentProfile) => {
    setStudentError(null);
    const normalizedStatus = s.enrollmentStatus.trim().toLowerCase();
    const safeStatus =
      normalizedStatus === "inactive" || normalizedStatus === "graduated"
        ? normalizedStatus
        : "enrolled";
    setStudentForm({
      studentNumber: s.studentNumber,
      fullName: s.fullName,
      course: formatCourseShort(s.course),
      yearLevel: s.yearLevel,
      section: s.section,
      rfidUid: s.rfidUid ?? "",
      photoUrl: s.photoUrl ?? "",
      enrollmentStatus: safeStatus,
    });
    setStudentModal({ open: true, editing: s });
  };

  const handleSaveStudent = async (e: FormEvent) => {
    e.preventDefault();
    setStudentError(null);
    setSavingStudent(true);
    try {
      const isEditing = Boolean(studentModal.editing);
      const url = isEditing
        ? `/api/admin/students/${studentModal.editing!.id}`
        : "/api/admin/students";
      const res = await fetch(url, {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentNumber: studentForm.studentNumber,
          fullName: studentForm.fullName,
          course: formatCourseShort(studentForm.course),
          yearLevel: studentForm.yearLevel,
          section: studentForm.section,
          rfidUid: studentForm.rfidUid || null,
          photoUrl: studentForm.photoUrl || null,
          enrollmentStatus: studentForm.enrollmentStatus,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        student?: StudentProfile;
        error?: string;
      };
      if (!res.ok) {
        setStudentError(data.error || "Failed to save student.");
        return;
      }
      if (data.student) {
        const saved = data.student;
        const mergeStudent = (list: StudentProfile[]) =>
          isEditing
            ? list.map((item) => (item.id === saved.id ? saved : item))
            : [...list, saved].sort((a, b) =>
                a.fullName.localeCompare(b.fullName)
              );

        setStudents((prev) => mergeStudent(prev));
        const baseCached = getCached<StudentProfile[]>(STUDENTS_BASE_URL);
        if (baseCached) {
          setCached(STUDENTS_BASE_URL, mergeStudent(baseCached));
        }
      }
      setStudentModal({ open: false, editing: null });
      void loadStudents();
    } catch {
      setStudentError("Network error while saving student.");
    } finally {
      setSavingStudent(false);
    }
  };

  const handleConfirmDeleteStudent = async () => {
    if (!deleteTarget) return;
    setDeletingStudent(true);
    try {
      const target = deleteTarget;
      const res = await fetch(`/api/admin/students/${target.id}`, {
        method: "DELETE",
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as {
        archived?: boolean;
      };
      const applyDelete = (list: StudentProfile[]) =>
        data.archived
          ? list.map((item) =>
              item.id === target.id
                ? { ...item, enrollmentStatus: "inactive" }
                : item
            )
          : list.filter((item) => item.id !== target.id);

      setStudents((prev) => applyDelete(prev));
      const baseCached = getCached<StudentProfile[]>(STUDENTS_BASE_URL);
      if (baseCached) {
        setCached(STUDENTS_BASE_URL, applyDelete(baseCached));
      }
      setDeleteTarget(null);
    } catch {
      // Ignore transient network error
    } finally {
      setDeletingStudent(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <input
            type="text"
            value={studentSearch}
            onChange={(e) => setStudentSearch(e.target.value)}
            placeholder="Search student number, name, course, or section..."
            className="w-full sm:max-w-sm px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
          />
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportCsv}
            className="hidden"
          />
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium min-h-[42px] disabled:opacity-60"
            >
              <Upload className="w-4 h-4" />
              {importing ? "Importing..." : "Import CSV"}
            </button>
            <button
              type="button"
              onClick={openCreateStudent}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium min-h-[42px]"
            >
              <Plus className="w-4 h-4" />
              Add Student
            </button>
          </div>
        </div>

        {!hasLoaded ? (
          <div className="p-6 text-sm text-slate-500 text-center">
            Loading students...
          </div>
        ) : students.length === 0 ? (
          <EmptyState icon={GraduationCap} message="No students found." />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Student No.</th>
                    <th className="px-4 py-3 font-medium">Full Name</th>
                    <th className="px-4 py-3 font-medium">Course</th>
                    <th className="px-4 py-3 font-medium">Year Level</th>
                    <th className="px-4 py-3 font-medium">Section</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {students.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">
                        {s.studentNumber}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {s.fullName}
                      </td>
                      <td
                        className="px-4 py-3 text-slate-600 whitespace-nowrap"
                        title={s.course}
                      >
                        {formatCourseShort(s.course)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {s.yearLevel}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {s.section}
                      </td>
                      <td className="px-4 py-3 capitalize text-slate-700 whitespace-nowrap">
                        {s.enrollmentStatus}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditStudent(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-red-200 text-xs font-medium text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {students.map((s) => (
                <div key={s.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {s.fullName}
                      </p>
                      <p className="text-xs font-mono text-slate-500">
                        {s.studentNumber}
                      </p>
                    </div>
                    <span className="text-xs capitalize text-slate-600 bg-slate-100 px-2 py-0.5 rounded shrink-0">
                      {s.enrollmentStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600" title={s.course}>
                    {formatCourseShort(s.course)} • {s.yearLevel} • {s.section}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openEditStudent(s)}
                      className="flex-1 py-2.5 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[40px]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(s)}
                      className="flex-1 py-2.5 rounded border border-red-200 text-xs font-medium text-red-600 hover:bg-red-50 min-h-[40px]"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* STUDENT CREATE / EDIT MODAL */}
      {studentModal.open && (
        <Modal
          title={studentModal.editing ? "Edit Student" : "Add Student"}
          onClose={() => setStudentModal({ open: false, editing: null })}
          size="lg"
        >
          <form onSubmit={handleSaveStudent} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Student Number
                  </label>
                  <input
                    required
                    value={studentForm.studentNumber}
                    onChange={(e) =>
                      setStudentForm((p) => ({
                        ...p,
                        studentNumber: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Enrollment Status
                  </label>
                  <select
                    value={studentForm.enrollmentStatus}
                    onChange={(e) =>
                      setStudentForm((p) => ({
                        ...p,
                        enrollmentStatus: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
                  >
                    <option value="enrolled">Enrolled</option>
                    <option value="inactive">Inactive</option>
                    <option value="graduated">Graduated</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name
                </label>
                <input
                  required
                  value={studentForm.fullName}
                  onChange={(e) =>
                    setStudentForm((p) => ({ ...p, fullName: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Course
                </label>
                <input
                  required
                  value={studentForm.course}
                  onChange={(e) =>
                    setStudentForm((p) => ({ ...p, course: e.target.value }))
                  }
                  placeholder="e.g. BSCS"
                  className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Year Level
                  </label>
                  <input
                    required
                    value={studentForm.yearLevel}
                    onChange={(e) =>
                      setStudentForm((p) => ({
                        ...p,
                        yearLevel: e.target.value,
                      }))
                    }
                    placeholder="e.g. 3rd Year"
                    className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Section
                  </label>
                  <input
                    required
                    value={studentForm.section}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, section: e.target.value }))
                    }
                    placeholder="e.g. BS6MA"
                    className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Photo URL (optional)
                  </label>
                  <input
                    value={studentForm.photoUrl}
                    onChange={(e) =>
                      setStudentForm((p) => ({
                        ...p,
                        photoUrl: e.target.value,
                      }))
                    }
                    placeholder="/students/241023.jpg"
                    className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    RFID UID (optional)
                  </label>
                  <input
                    value={studentForm.rfidUid}
                    onChange={(e) =>
                      setStudentForm((p) => ({ ...p, rfidUid: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[42px]"
                  />
                </div>
              </div>

              {studentError && (
                <p className="text-xs text-red-600" role="alert">
                  {studentError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    setStudentModal({ open: false, editing: null })
                  }
                  className="px-4 py-2 rounded-md border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[42px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStudent}
                  className="px-4 py-2 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium disabled:opacity-60 min-h-[42px]"
                >
                  {savingStudent ? "Saving..." : "Save Student"}
                </button>
              </div>
          </form>
        </Modal>
      )}

      {/* REMOVE / ARCHIVE STUDENT CONFIRM MODAL */}
      {deleteTarget && (
        <ConfirmModal
          title="Remove Student"
          description={`Remove or archive ${deleteTarget.fullName} (${deleteTarget.studentNumber})? Students with existing attendance logs will be marked inactive.`}
          confirmLabel="Remove"
          busy={deletingStudent}
          onConfirm={() => void handleConfirmDeleteStudent()}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
