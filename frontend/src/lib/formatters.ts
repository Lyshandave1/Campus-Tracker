import type { AttendanceRecord } from "../types/attendance";
import type { TeacherAssignment } from "../types/portal";

export type ScanResultTone = "success" | "timeout" | "duplicate" | "completed";

export interface ScanResultStatus {
  label: string;
  tone: ScanResultTone;
  headline: string;
  detail: string;
}

export function getScanResultStatus(a: AttendanceRecord): ScanResultStatus {
  if (a.alreadyCompleted) {
    return {
      label: "Attendance Completed",
      tone: "completed",
      headline: "Tapos na ang Time-In at Time-Out ngayong araw",
      detail: a.message,
    };
  }
  if (a.isCooldownDuplicate) {
    return {
      label: "Already Scanned",
      tone: "duplicate",
      headline: "Na-scan na ang ID na ito",
      detail: a.message,
    };
  }
  if (a.scanType === "TIME_OUT") {
    return {
      label: "Time-Out",
      tone: "timeout",
      headline: "Time-Out naitala",
      detail: a.message,
    };
  }
  return {
    label: "Time-In",
    tone: "success",
    headline: "Time-In naitala",
    detail: a.message,
  };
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

export function formatClassLabel(a: TeacherAssignment): string {
  const base = `${a.course} — ${a.yearLevel} • Sec ${a.section}`;
  return a.subject ? `${base} (${a.subject})` : base;
}
