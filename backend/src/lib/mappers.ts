export interface StudentDbRow {
  id: number;
  rfid_uid?: string | null;
  student_number: string;
  full_name: string;
  course: string;
  year_level: string;
  section: string;
  photo_url: string | null;
  enrollment_status: string;
}

export interface AssignmentDbRow {
  id: number;
  teacher_id?: number;
  course: string;
  year_level: string;
  section: string;
  subject: string;
}

export interface AttendanceSummaryDbRow {
  attendance_date: string;
  student_id: number;
  student_number: string;
  full_name: string;
  course?: string;
  year_level?: string;
  section?: string;
  time_in: string | null;
  time_out: string | null;
  status: string;
}

export function formatStudentRow(row: StudentDbRow) {
  return {
    id: row.id,
    rfidUid: row.rfid_uid ?? null,
    studentNumber: row.student_number,
    fullName: row.full_name,
    course: row.course,
    yearLevel: row.year_level,
    section: row.section,
    photoUrl: row.photo_url,
    enrollmentStatus: row.enrollment_status.trim().toLowerCase(),
  };
}

export function formatAssignmentRow(row: AssignmentDbRow) {
  return {
    id: row.id,
    course: row.course,
    yearLevel: row.year_level,
    section: row.section,
    subject: row.subject,
  };
}

export function formatLocalDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatAttendanceSummaryRow(row: AttendanceSummaryDbRow) {
  return {
    date: row.attendance_date,
    studentId: row.student_id,
    studentNumber: row.student_number,
    fullName: row.full_name,
    ...(row.course !== undefined ? { course: row.course } : {}),
    ...(row.year_level !== undefined ? { yearLevel: row.year_level } : {}),
    ...(row.section !== undefined ? { section: row.section } : {}),
    timeIn: row.time_in,
    timeOut: row.time_out,
    status: row.status,
  };
}
