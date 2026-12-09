CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  rfid_uid VARCHAR(64) UNIQUE,
  student_number VARCHAR(50) NOT NULL UNIQUE,
  first_name VARCHAR(100),
  middle_name VARCHAR(100),
  last_name VARCHAR(100),
  full_name VARCHAR(250) NOT NULL,
  course VARCHAR(150) NOT NULL,
  year_level VARCHAR(50) NOT NULL,
  section VARCHAR(50) NOT NULL,
  photo_url TEXT,
  enrollment_status VARCHAR(30) NOT NULL DEFAULT 'enrolled',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_students_rfid_uid ON students(rfid_uid);
CREATE INDEX IF NOT EXISTS idx_students_student_number ON students(student_number);
CREATE INDEX IF NOT EXISTS idx_students_course_year_section
  ON students(LOWER(course), LOWER(year_level), LOWER(section));

CREATE TABLE IF NOT EXISTS attendance_logs (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  rfid_uid VARCHAR(64),
  attendance_date DATE NOT NULL DEFAULT CURRENT_DATE,
  scan_type VARCHAR(20) NOT NULL CHECK (scan_type IN ('TIME_IN', 'TIME_OUT')),
  attendance_status VARCHAR(30) NOT NULL DEFAULT 'Present',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attendance_student_date
  ON attendance_logs(student_id, attendance_date, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_date
  ON attendance_logs(attendance_date DESC);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name VARCHAR(200) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'teacher')),
  department VARCHAR(120),
  avatar_url TEXT,
  account_status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'disabled')),
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_lower_email
  ON users(LOWER(email));

CREATE TABLE IF NOT EXISTS teacher_assignments (
  id SERIAL PRIMARY KEY,
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course VARCHAR(150) NOT NULL,
  year_level VARCHAR(50) NOT NULL,
  section VARCHAR(50) NOT NULL,
  subject VARCHAR(150) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (teacher_id, course, year_level, section, subject)
);

CREATE INDEX IF NOT EXISTS idx_teacher_assignments_teacher
  ON teacher_assignments(teacher_id);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_user
  ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_expires
  ON password_reset_tokens(expires_at);

CREATE TABLE IF NOT EXISTS security_audit_logs (
  id SERIAL PRIMARY KEY,
  event_type VARCHAR(80) NOT NULL,
  actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_email VARCHAR(160),
  ip_address VARCHAR(64),
  user_agent VARCHAR(255),
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_security_audit_created
  ON security_audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  key VARCHAR(80) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sections (
  id SERIAL PRIMARY KEY,
  code VARCHAR(50) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
