# CampusTrack — Student ID Camera OCR, Barcode & RFID Attendance System

A full-stack **Student Attendance Web Application** built with **React 19, TypeScript, Tailwind CSS, Node.js, Express.js, PostgreSQL 16, Server-Sent Events (SSE), and pgAdmin 4**.

CampusTrack provides:
- **ID Attendance Scanner (`/`)**: Live webcam/mobile camera scanning using lazy-loaded on-device **Camera OCR (`tesseract.js`)**, native browser **`BarcodeDetector`**, a **mobile photo-capture fallback**, and a background **USB HID RFID reader** listener.
- **Admin Portal (`/admin`)**: Manage the Student Masterlist (add, edit, bulk CSV import, archive/remove), Teacher accounts & multi-section/subject assignments, school-wide Attendance Logs with CSV export, and Scanner Cooldown settings.
- **Teacher Portal (`/teacher`)**: Live Today's Attendance with manual status overrides, My Sections & Student Roster, and Attendance History with CSV export.
- **Realtime Updates**: Single-connection SSE (`/api/events/stream`) with automatic reconnect and mobile visibility/online resync so scans and edits reflect immediately across all open desktop and mobile browsers.

---

## Tech Stack

### Frontend
![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite_6-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Lucide Icons](https://img.shields.io/badge/Lucide_Icons-F56565?style=for-the-badge&logo=lucide&logoColor=white)
![Tesseract.js](https://img.shields.io/badge/Tesseract.js_OCR-1F2937?style=for-the-badge)
![BarcodeDetector](https://img.shields.io/badge/BarcodeDetector_API-0F766E?style=for-the-badge)

### Backend
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Express.js](https://img.shields.io/badge/Express.js-000000?style=for-the-badge&logo=express&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-3E67B1?style=for-the-badge&logo=zod&logoColor=white)
![SSE](https://img.shields.io/badge/Server--Sent_Events-0284C7?style=for-the-badge)

### Database & Infrastructure
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_16-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![pgAdmin 4](https://img.shields.io/badge/pgAdmin_4-326690?style=for-the-badge&logo=postgresql&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker_Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white)

### Testing
![Vitest](https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white)
![Supertest](https://img.shields.io/badge/Supertest-4B5563?style=for-the-badge)

---

## Project Structure

```text
CampusTrack/
├── .env.example                            # Sample environment variables
├── .gitignore                              # Git ignore rules
├── docker-compose.yml                      # PostgreSQL 16 & pgAdmin 4 services
├── package.json                            # Root scripts (dev, build, db:init, test)
├── README.md                               # Project documentation
├── docker/
│   └── pgadmin/
│       └── servers.json                    # Pre-configured pgAdmin PostgreSQL server
├── backend/
│   ├── package.json                        # Backend dependencies & scripts
│   ├── tsconfig.json                       # Backend TypeScript config
│   ├── src/
│   │   ├── app.ts                          # Express app setup, middleware & routes
│   │   ├── server.ts                       # HTTP server entrypoint
│   │   ├── db/
│   │   │   ├── index.ts                    # PostgreSQL connection pool
│   │   │   ├── init.ts                     # Schema initializer & initial admin seeding
│   │   │   └── schema.sql                  # Database tables & indexes
│   │   ├── lib/
│   │   │   ├── auth.ts                     # Password hashing, sessions & auth middleware
│   │   │   ├── events.ts                   # Realtime SSE event broadcaster
│   │   │   └── mappers.ts                  # Database row-to-API response mappers
│   │   └── routes/
│   │       ├── admin.ts                    # Admin endpoints (students, teachers, logs, settings)
│   │       ├── attendance.ts               # Public scanner lookup & scan logging endpoints
│   │       ├── auth.ts                     # Login, logout, password change & reset endpoints
│   │       ├── events.ts                   # SSE stream endpoint (/api/events/stream)
│   │       └── teacher.ts                  # Teacher endpoints (sections, today's attendance, history)
│   └── tests/
│       ├── attendance.test.ts              # Attendance & scanner API tests
│       └── portal.test.ts                  # Auth, Admin & Teacher portal API tests
└── frontend/
    ├── index.html                          # Vite HTML entry
    ├── package.json                        # Frontend dependencies & scripts
    ├── postcss.config.js                   # PostCSS configuration
    ├── tailwind.config.js                  # Tailwind CSS configuration
    ├── tsconfig.json                       # Frontend TypeScript config
    ├── vite.config.ts                      # Vite config & API proxy
    ├── public/
    │   ├── aics-logo.png                   # School logo asset
    │   └── students/
    │       └── 241023.jpg                  # Sample student ID photo
    └── src/
        ├── App.tsx                         # Root router & auth session state
        ├── main.tsx                        # React DOM entrypoint
        ├── index.css                       # Global Tailwind styles
        ├── components/
        │   ├── AccountModalPanels.tsx      # Profile & change-password modal panels
        │   ├── CameraIdScanner.tsx         # Live camera OCR, BarcodeDetector & photo fallback
        │   ├── ClassSelect.tsx             # Section/subject dropdown selector
        │   ├── Modal.tsx                   # Reusable dialog modal
        │   ├── PasswordInput.tsx           # Password field with visibility toggle
        │   ├── PortalLayout.tsx            # Shared sidebar/header layout for portals
        │   ├── ReadyToScanScreen.tsx       # Idle scanner kiosk screen
        │   ├── StudentScanResultView.tsx   # Student attendance confirmation card
        │   ├── UnregisteredCardNotice.tsx  # Unregistered ID/RFID alert banner
        │   └── UserAvatar.tsx              # User initials/avatar badge
        ├── hooks/
        │   ├── useRealtimeEvents.ts        # SSE subscription & auto-resync hook
        │   ├── useRfidScanner.ts           # USB HID RFID keyboard-wedge listener hook
        │   └── useTeacherClasses.ts        # Teacher assigned sections/classes loader hook
        ├── lib/
        │   ├── csv.ts                      # CSV parsing & export helpers
        │   ├── formatters.ts               # Date, time & status formatting helpers
        │   └── queryCache.ts               # Lightweight client-side fetch cache
        ├── pages/
        │   ├── admin/
        │   │   ├── AttendanceLogsPage.tsx  # School-wide attendance logs & CSV export
        │   │   ├── StudentsPage.tsx        # Student masterlist CRUD & bulk CSV import
        │   │   └── TeachersPage.tsx        # Teacher accounts & section assignments
        │   ├── auth/
        │   │   ├── ForgotPasswordPage.tsx  # Password reset request page
        │   │   ├── LoginPage.tsx           # Staff sign-in page
        │   │   └── ResetPasswordPage.tsx   # Token-based password reset page
        │   ├── scanner/
        │   │   └── ScannerPage.tsx         # Main ID & RFID attendance scanner kiosk
        │   └── teacher/
        │       ├── AttendanceHistoryPage.tsx # Historical attendance logs & CSV export
        │       ├── MySectionsPage.tsx      # Assigned sections & student roster
        │       └── TodayAttendancePage.tsx # Live daily attendance & manual overrides
        └── types/
            ├── attendance.ts               # Scanner & attendance TypeScript types
            └── portal.ts                   # Auth, admin & teacher portal types
```

---

## Services & Ports

| Service | URL / Port | Credentials (from `.env`) |
| :--- | :--- | :--- |
| **Web App (Scanner + Portals)** | `http://localhost:5173` | Staff Login at `/login` |
| **Attendance API** | `http://localhost:4000` | — |
| **pgAdmin 4** | `http://localhost:5052` | `admin@campustrack.com` / `admin123` |
| **PostgreSQL 16** | `127.0.0.1:5433` (`campustrack_db`) | `postgres` / `postgres` |

---

## Quick Start

### 1. Start PostgreSQL & pgAdmin

```bash
docker compose up -d --wait
```

### 2. Install Dependencies

```bash
npm --prefix backend install
npm --prefix frontend install
```

### 3. Initialize Database Schema

```bash
npm run db:init
```

### 4. Start Development Servers

```bash
npm run dev
```

Open **`http://localhost:5173`** for the ID Attendance Scanner, or **`http://localhost:5173/login`** to sign in as an Administrator or Teacher.

### 5. Run Tests

```bash
npm test
```
