import type { AttendanceRecord } from "../types/attendance";
import type { TeacherAssignment } from "../types/portal";

export function getScanResultLabel(a: AttendanceRecord): string {
  if (a.alreadyCompleted) return "Attendance Completed";
  if (a.isCooldownDuplicate) return "Already Scanned";
  if (a.scanType === "TIME_OUT") return "Time-Out";
  return "Time-In";
}

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function formatTimeWithSeconds(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

export function formatDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case "Time-In":
    case "Present":
    case "Attendance Completed":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "Time-Out":
    case "Time-Out Recorded":
      return "bg-indigo-50 text-indigo-700 border-indigo-200";
    case "Late":
    case "Duplicate Scan":
    case "Already Scanned":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "Excused":
      return "bg-blue-50 text-blue-700 border-blue-200";
    case "Absent":
      return "bg-red-50 text-red-700 border-red-200";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
}

const COURSE_ABBREVIATIONS: Record<string, string> = {
  "BACHELOR OF SCIENCE IN COMPUTER SCIENCE": "BSCS",
  "BACHELOR OF SCIENCE IN INFORMATION TECHNOLOGY": "BSIT",
  "BACHELOR OF SCIENCE IN INFORMATION SYSTEMS": "BSIS",
  "BACHELOR OF SCIENCE IN COMPUTER ENGINEERING": "BSCpE",
  "BACHELOR OF SCIENCE IN ENTERTAINMENT AND MULTIMEDIA COMPUTING": "BSEMC",
  "BACHELOR OF SCIENCE IN BUSINESS ADMINISTRATION": "BSBA",
  "BACHELOR OF SCIENCE IN ACCOUNTANCY": "BSA",
  "BACHELOR OF SCIENCE IN HOSPITALITY MANAGEMENT": "BSHM",
  "BACHELOR OF SCIENCE IN TOURISM MANAGEMENT": "BSTM",
  "BACHELOR OF SCIENCE IN OFFICE ADMINISTRATION": "BSOA",
  "BACHELOR OF SCIENCE IN CRIMINOLOGY": "BSCrim",
  "BACHELOR OF SCIENCE IN PSYCHOLOGY": "BSPsych",
  "BACHELOR OF SCIENCE IN NURSING": "BSN",
  "BACHELOR OF ELEMENTARY EDUCATION": "BEEd",
  "BACHELOR OF SECONDARY EDUCATION": "BSEd",
  "ASSOCIATE IN COMPUTER TECHNOLOGY": "ACT",
};

/** Abbreviates full degree names (e.g. "BACHELOR OF SCIENCE IN COMPUTER SCIENCE" -> "BSCS"). */
export function formatCourseShort(course: string): string {
  const cleaned = course.trim();
  if (!cleaned) return "";
  const normalized = cleaned.toUpperCase().replace(/\s+/g, " ");
  if (COURSE_ABBREVIATIONS[normalized]) {
    return COURSE_ABBREVIATIONS[normalized];
  }
  const bsMatch = normalized.match(/^BACHELOR OF SCIENCE IN (.+)$/);
  if (bsMatch) {
    const initials = bsMatch[1]
      .split(/\s+/)
      .filter((w) => w && !["OF", "AND", "IN", "THE"].includes(w))
      .map((w) => w[0])
      .join("");
    if (initials.length >= 2 && initials.length <= 5) {
      return `BS${initials}`;
    }
  }
  return cleaned;
}

export function formatClassLabel(a: TeacherAssignment): string {
  const base = `${formatCourseShort(a.course)} — ${a.yearLevel} • Sec ${a.section}`;
  return a.subject ? `${base} (${a.subject})` : base;
}
