import type { ReactNode } from "react";
import { Radio, ScanLine, ShieldCheck } from "lucide-react";

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  return (
    <div className="min-h-dvh w-full bg-white grid grid-cols-1 lg:grid-cols-12">
      {/* Left Hero Image & Branding Panel */}
      <aside className="relative lg:col-span-7 flex flex-col justify-between overflow-hidden min-h-[220px] sm:min-h-[260px] lg:min-h-dvh bg-slate-900">
        <img
          src="/login-hero.jpg?v=2"
          alt="CampusTrack Campus"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />

        {/* Layered gradient scrim for clean contrast over photography */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-slate-950/80 via-blue-950/40 to-slate-950/90"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-slate-950/45 via-transparent to-transparent"
        />

        {/* Top-left: AICS Logo & CampusTrack Attendance Branding */}
        <div className="relative z-10 p-6 sm:p-8 lg:p-12">
          <div className="inline-flex items-center gap-3.5">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white/95 p-1 shadow-lg ring-2 ring-white/25 shrink-0 flex items-center justify-center">
              <img
                src="/aics-logo.png"
                alt="AICS Logo"
                className="w-full h-full rounded-full object-contain"
              />
            </div>
            <div>
              <p className="text-lg sm:text-2xl font-bold text-white tracking-tight leading-tight drop-shadow-sm">
                CampusTrack Attendance
              </p>
              <p className="text-xs sm:text-sm font-medium text-blue-100/90 mt-0.5">
                Asian Institute of Computer Studies
              </p>
            </div>
          </div>
        </div>

        {/* Bottom-left: Editorial Headline & Feature Chips */}
        <div className="relative z-10 p-6 sm:p-8 lg:p-12 pt-0">
          <div className="hidden lg:block max-w-xl">
            <h2 className="text-3xl xl:text-4xl font-bold text-white tracking-tight leading-[1.15] drop-shadow-sm">
              Smart Campus Attendance, Simplified.
            </h2>
            <p className="text-sm xl:text-base text-slate-200/90 mt-3.5 leading-relaxed max-w-lg">
              Monitor daily student check-ins, manage class sections, and review
              real-time attendance logs from one unified faculty and
              administrator portal.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 mt-6">
              <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/15 text-xs font-medium text-white/95">
                <ScanLine className="w-3.5 h-3.5 text-blue-300" />
                RFID &amp; ID Scanning
              </span>
              <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/15 text-xs font-medium text-white/95">
                <Radio className="w-3.5 h-3.5 text-emerald-300" />
                Real-Time Sync
              </span>
              <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/15 text-xs font-medium text-white/95">
                <ShieldCheck className="w-3.5 h-3.5 text-sky-300" />
                Faculty &amp; Admin Portal
              </span>
            </div>
          </div>

          <p className="lg:hidden text-xs sm:text-sm text-blue-100/90 max-w-md">
            Real-time RFID &amp; smart attendance monitoring for teachers and
            administrators.
          </p>
        </div>
      </aside>

      {/* Right Form Panel */}
      <main className="lg:col-span-5 flex flex-col justify-center bg-white px-6 py-8 sm:px-10 sm:py-12 lg:px-14 xl:px-16">
        <div className="w-full max-w-[420px] mx-auto">
          <div className="mb-8">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {title}
            </h1>
            <p className="text-sm text-slate-500 mt-2 leading-relaxed">
              {subtitle}
            </p>
          </div>

          {children}
        </div>
      </main>
    </div>
  );
}
