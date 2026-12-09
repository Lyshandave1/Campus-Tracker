export type UserRole = "admin" | "teacher";

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  department: string | null;
  avatarUrl?: string | null;
  accountStatus: "active" | "disabled";
}

export interface TeacherAssignment {
  id?: number;
  course: string;
  yearLevel: string;
  section: string;
  subject: string;
}

export interface TeacherAttendanceRow {
  date: string;
  studentId: number;
  studentNumber: string;
  fullName: string;
  photoUrl?: string | null;
  timeIn: string | null;
  timeOut: string | null;
  status: string;
}

export interface AdminTeacher {
  id: number;
  email: string;
  fullName: string;
  department: string;
  avatarUrl?: string | null;
  accountStatus: "active" | "disabled";
  createdAt?: string;
  assignments: TeacherAssignment[];
}

export interface AdminAttendanceRow {
  date: string;
  studentId: number;
  studentNumber: string;
  fullName: string;
  course: string;
  yearLevel: string;
  section: string;
  timeIn: string | null;
  timeOut: string | null;
  status: string;
}
