export interface StudentProfile {
  id: number;
  rfidUid: string | null;
  studentNumber: string;
  fullName: string;
  course: string;
  yearLevel: string;
  section: string;
  photoUrl: string | null;
  enrollmentStatus: string;
}

export interface AttendanceRecord {
  logId: number;
  scanType: "TIME_IN" | "TIME_OUT";
  attendanceStatus: string;
  recordedAt: string;
  timeIn: string | null;
  timeOut: string | null;
  isCooldownDuplicate: boolean;
  alreadyCompleted: boolean;
  message: string;
}

export interface ScanSuccessResponse {
  student: StudentProfile;
  attendance: AttendanceRecord;
}

export interface ScanErrorResponse {
  code: string;
  error: string;
  rfidUid?: string;
  message: string;
}

export type TerminalViewState =
  | { status: "READY" }
  | { status: "PROCESSING"; rfidUid: string }
  | { status: "SUCCESS"; result: ScanSuccessResponse; capturedPhotoUrl?: string }
  | { status: "ERROR"; rfidUid: string; title: string; message: string };
