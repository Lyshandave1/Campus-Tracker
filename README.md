# CampusTrack — Student ID Camera OCR, Barcode & RFID Attendance System

A full-stack **Student Attendance Web Application** built with **React 19, TypeScript, Tailwind CSS, Node.js, Express.js, PostgreSQL 16, Server-Sent Events (SSE), and pgAdmin 4**.

CampusTrack provides:
- **ID Attendance Scanner (`/`)**: Live webcam/mobile camera scanning using lazy-loaded on-device **Camera OCR (`tesseract.js`)**, native browser **`BarcodeDetector`**, a **mobile photo-capture fallback**, and a background **USB HID RFID reader** listener.
- **Admin Portal (`/admin`)**: Manage the Student Masterlist (add, edit, bulk CSV import, archive/remove), Teacher accounts & multi-section/subject assignments, school-wide Attendance Logs with CSV export, and Scanner Cooldown settings.
- **Teacher Portal (`/teacher`)**: Live Today's Attendance with manual status overrides, My Sections & Student Roster, and Attendance History with CSV export.
- **Realtime Updates**: Single-connection SSE (`/api/events/stream`) with automatic reconnect and mobile visibility/online resync so scans and edits reflect immediately across all open desktop and mobile browsers.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS 3.4, lazy-loaded `tesseract.js`, native `BarcodeDetector`, Lucide Icons
- **Backend**: Node.js, Express.js 4, TypeScript, Zod validation, SSE realtime stream
- **Database & Admin**: PostgreSQL 16 (`pg` connection pool) + pgAdmin 4 (`dpage/pgadmin4:latest`)
- **Testing**: Vitest + Supertest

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
