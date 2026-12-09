import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  GraduationCap,
  Users,
} from "lucide-react";
import {
  ProfileModal,
  SettingsModal,
} from "./components/AccountModalPanels";
import { PortalLayout, type SidebarNavItem } from "./components/PortalLayout";
import { useRealtimeEvents } from "./hooks/useRealtimeEvents";
import { useTeacherClasses } from "./hooks/useTeacherClasses";
import { getLocalDateString } from "./lib/formatters";
import { clearQueryCache, prefetchJson } from "./lib/queryCache";
import { AttendanceLogsPage } from "./pages/admin/AttendanceLogsPage";
import { StudentsPage } from "./pages/admin/StudentsPage";
import { TeachersPage } from "./pages/admin/TeachersPage";
import { ForgotPasswordPage } from "./pages/auth/ForgotPasswordPage";
import { LoginPage } from "./pages/auth/LoginPage";
import { ResetPasswordPage } from "./pages/auth/ResetPasswordPage";
import { AttendanceHistoryPage } from "./pages/teacher/AttendanceHistoryPage";
import { MySectionsPage } from "./pages/teacher/MySectionsPage";
import { TodayAttendancePage } from "./pages/teacher/TodayAttendancePage";
import type { StudentProfile } from "./types/attendance";
import type {
  AdminAttendanceRow,
  AdminTeacher,
  AuthUser,
} from "./types/portal";

const ScannerPage = lazy(() =>
  import("./pages/scanner/ScannerPage").then((m) => ({
    default: m.ScannerPage,
  }))
);

const ADMIN_NAV_ITEMS: SidebarNavItem[] = [
  {
    id: "students",
    label: "Students",
    icon: <GraduationCap className="w-4 h-4" />,
  },
  {
    id: "teachers",
    label: "Teachers",
    icon: <Users className="w-4 h-4" />,
  },
  {
    id: "logs",
    label: "Attendance Logs",
    icon: <ClipboardList className="w-4 h-4" />,
  },
];

const TEACHER_NAV_ITEMS: SidebarNavItem[] = [
  {
    id: "today",
    label: "Today's Attendance",
    icon: <ClipboardCheck className="w-4 h-4" />,
  },
  {
    id: "sections",
    label: "My Sections & Subjects",
    icon: <BookOpen className="w-4 h-4" />,
  },
  {
    id: "history",
    label: "Attendance History",
    icon: <CalendarDays className="w-4 h-4" />,
  },
];

const ADMIN_TITLES: Record<string, string> = {
  students: "Students Masterlist",
  teachers: "Teachers & Class Assignments",
  logs: "Attendance Logs",
};

const TEACHER_TITLES: Record<string, string> = {
  today: "Today's Attendance",
  sections: "My Sections & Subjects",
  history: "Attendance History",
};

function normalizePathname(raw: string): string {
  if (!raw || raw === "/") return "/";
  return raw.replace(/\/+$/, "") || "/";
}

function isPortalPath(path: string): boolean {
  return (
    path === "/admin" ||
    path.startsWith("/admin/") ||
    path === "/teacher" ||
    path.startsWith("/teacher/")
  );
}

function getAdminSection(path: string): "students" | "teachers" | "logs" {
  if (path === "/admin/teachers") return "teachers";
  if (path === "/admin/logs") return "logs";
  return "students";
}

function getTeacherSection(path: string): "today" | "sections" | "history" {
  if (path === "/teacher/sections") return "sections";
  if (path === "/teacher/history") return "history";
  return "today";
}

function PageFallback({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="min-h-dvh bg-slate-50 flex items-center justify-center text-sm text-slate-500 px-4">
      {label}
    </div>
  );
}

export function App() {
  const [pathname, setPathname] = useState<string>(() =>
    normalizePathname(window.location.pathname)
  );
  const [resetToken, setResetToken] = useState<string>(
    () => new URLSearchParams(window.location.search).get("token") ?? ""
  );
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [accountModal, setAccountModal] = useState<
    "profile" | "settings" | null
  >(null);

  const navigate = useCallback(
    (nextPath: string, token = "", replace = false) => {
      const cleanPath = normalizePathname(nextPath);
      const url = token
        ? `${cleanPath}?token=${encodeURIComponent(token)}`
        : cleanPath;
      if (replace) {
        window.history.replaceState({}, "", url);
      } else {
        window.history.pushState({}, "", url);
      }
      setPathname(cleanPath);
      setResetToken(token);
    },
    []
  );

  useEffect(() => {
    const onPopState = () => {
      setPathname(normalizePathname(window.location.pathname));
      setResetToken(
        new URLSearchParams(window.location.search).get("token") ?? ""
      );
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const refreshAuthUser = useCallback(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: AuthUser } | null) => {
        if (data?.user) {
          setAuthUser(data.user);
        }
      })
      .catch(() => {
        // Ignore transient background refresh errors
      });
  }, []);

  useRealtimeEvents(["profile", "teachers"], () => {
    if (authUser) {
      refreshAuthUser();
    }
  });

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: AuthUser } | null) => {
        if (!active) return;
        setAuthUser(data?.user ?? null);
        setAuthChecked(true);
      })
      .catch(() => {
        if (!active) return;
        setAuthUser(null);
        setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authChecked || !authUser) return;
    const defaultRoute =
      authUser.role === "admin" ? "/admin/students" : "/teacher/today";

    if (pathname === "/login") {
      navigate(defaultRoute, "", true);
    } else if (
      authUser.role === "admin" &&
      (pathname === "/admin" ||
        pathname === "/teacher" ||
        pathname.startsWith("/teacher/"))
    ) {
      navigate("/admin/students", "", true);
    } else if (
      authUser.role === "teacher" &&
      (pathname === "/teacher" ||
        pathname === "/admin" ||
        pathname.startsWith("/admin/"))
    ) {
      navigate("/teacher/today", "", true);
    }
  }, [authChecked, authUser, pathname, navigate]);

  // Warm admin cache in the background so switching tabs is instant with zero blink
  useEffect(() => {
    if (!authChecked || authUser?.role !== "admin" || !isPortalPath(pathname)) {
      return;
    }
    const today = getLocalDateString();
    prefetchJson<StudentProfile[]>("/api/admin/students", (d) =>
      (d as { students?: StudentProfile[] }).students ?? []
    );
    prefetchJson<AdminTeacher[]>("/api/admin/teachers", (d) =>
      (d as { teachers?: AdminTeacher[] }).teachers ?? []
    );
    prefetchJson<AdminAttendanceRow[]>(
      `/api/admin/attendance?from=${encodeURIComponent(today)}&to=${encodeURIComponent(today)}`,
      (d) => (d as { records?: AdminAttendanceRow[] }).records ?? []
    );
  }, [authChecked, authUser?.role, pathname]);

  const isTeacherPortalActive =
    authChecked && authUser?.role === "teacher" && isPortalPath(pathname);

  const { classes, selectedClassId, setSelectedClassId, loadingClasses } =
    useTeacherClasses(isTeacherPortalActive);

  const handleSignOut = useCallback(async () => {
    setAccountModal(null);
    clearQueryCache();
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setAuthUser(null);
    navigate("/login");
  }, [navigate]);

  if (pathname === "/login") {
    if (authChecked && authUser) {
      return <PageFallback label="Opening portal..." />;
    }
    return (
      <LoginPage
        onSuccess={(user) => {
          setAuthUser(user);
          navigate(
            user.role === "admin" ? "/admin/students" : "/teacher/today"
          );
        }}
        onNavigateForgot={() => navigate("/forgot-password")}
      />
    );
  }

  if (pathname === "/forgot-password") {
    return (
      <ForgotPasswordPage
        onNavigateLogin={() => navigate("/login")}
        onNavigateReset={(token) => navigate("/reset-password", token)}
      />
    );
  }

  if (pathname === "/reset-password") {
    return (
      <ResetPasswordPage
        token={resetToken}
        onNavigateLogin={() => navigate("/login")}
        onNavigateForgot={() => navigate("/forgot-password")}
      />
    );
  }

  if (isPortalPath(pathname)) {
    if (!authChecked) {
      return <PageFallback label="Loading account..." />;
    }
    if (!authUser) {
      return (
        <LoginPage
          onSuccess={(user) => {
            setAuthUser(user);
            navigate(
              user.role === "admin" ? "/admin/students" : "/teacher/today"
            );
          }}
          onNavigateForgot={() => navigate("/forgot-password")}
        />
      );
    }

    if (authUser.role === "admin") {
      const activeSection = getAdminSection(pathname);
      return (
        <>
          <PortalLayout
            user={authUser}
            pageTitle={ADMIN_TITLES[activeSection] ?? "Admin Portal"}
            navItems={ADMIN_NAV_ITEMS}
            activeTab={activeSection}
            onSelectTab={(tab) => navigate(`/admin/${tab}`)}
            onOpenProfile={() => setAccountModal("profile")}
            onOpenSettings={() => setAccountModal("settings")}
            onSignOut={handleSignOut}
          >
            {activeSection === "students" && <StudentsPage />}
            {activeSection === "teachers" && <TeachersPage />}
            {activeSection === "logs" && <AttendanceLogsPage />}
          </PortalLayout>

          {accountModal === "profile" && (
            <ProfileModal
              user={authUser}
              onUserUpdated={setAuthUser}
              onClose={() => setAccountModal(null)}
            />
          )}
          {accountModal === "settings" && (
            <SettingsModal onClose={() => setAccountModal(null)} />
          )}
        </>
      );
    }

    const activeSection = getTeacherSection(pathname);
    return (
      <>
        <PortalLayout
          user={authUser}
          pageTitle={TEACHER_TITLES[activeSection] ?? "Teacher Portal"}
          navItems={TEACHER_NAV_ITEMS}
          activeTab={activeSection}
          onSelectTab={(tab) => navigate(`/teacher/${tab}`)}
          onOpenProfile={() => setAccountModal("profile")}
          onOpenSettings={() => setAccountModal("settings")}
          onSignOut={handleSignOut}
        >
          {!loadingClasses && classes.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6 text-center">
              <p className="text-sm font-medium text-slate-900">
                No sections or subjects assigned yet
              </p>
              <p className="text-sm text-slate-500 mt-1">
                Ask the school administrator to assign your sections and
                subjects.
              </p>
            </div>
          ) : classes.length > 0 ? (
            <>
              {activeSection === "today" && (
                <TodayAttendancePage
                  classes={classes}
                  selectedClassId={selectedClassId}
                  onSelectClassId={setSelectedClassId}
                />
              )}
              {activeSection === "sections" && (
                <MySectionsPage
                  classes={classes}
                  selectedClassId={selectedClassId}
                  onSelectClassId={setSelectedClassId}
                />
              )}
              {activeSection === "history" && (
                <AttendanceHistoryPage
                  classes={classes}
                  selectedClassId={selectedClassId}
                  onSelectClassId={setSelectedClassId}
                />
              )}
            </>
          ) : null}
        </PortalLayout>

        {accountModal === "profile" && (
          <ProfileModal
            user={authUser}
            assignments={classes}
            onUserUpdated={setAuthUser}
            onClose={() => setAccountModal(null)}
          />
        )}
        {accountModal === "settings" && (
          <SettingsModal onClose={() => setAccountModal(null)} />
        )}
      </>
    );
  }

  return (
    <Suspense fallback={<PageFallback />}>
      <ScannerPage />
    </Suspense>
  );
}

export default App;
