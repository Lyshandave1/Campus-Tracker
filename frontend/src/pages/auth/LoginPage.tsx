import { useState, type FormEvent } from "react";
import { PasswordInput } from "../../components/PasswordInput";
import type { AuthUser } from "../../types/portal";

interface LoginPageProps {
  onSuccess: (user: AuthUser) => void;
  onNavigateForgot: () => void;
}

export function LoginPage({
  onSuccess,
  onNavigateForgot,
}: LoginPageProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setError(data.error || "Sign in failed.");
        return;
      }
      onSuccess(data.user);
    } catch {
      setError("Cannot connect to server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 flex flex-col justify-center px-4 py-8">
      <div className="w-full max-w-4xl mx-auto">
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-2">
          <div className="relative h-48 sm:h-56 md:h-auto bg-slate-100">
            <img
              src="/login-hero.jpg"
              alt="CampusTrack Attendance"
              className="w-full h-full md:absolute md:inset-0 object-cover"
            />
          </div>

          <div className="p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
            <div className="flex items-center gap-3 mb-6">
              <img
                src="/aics-logo.png"
                alt="AICS Logo"
                className="w-10 h-10 rounded-full object-contain shrink-0"
              />
              <div>
                <h1 className="text-lg font-bold text-slate-900 leading-tight">
                  CampusTrack Attendance
                </h1>
                <p className="text-xs text-slate-500">
                  Teacher &amp; Administrator Sign In
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-sm font-medium text-slate-700 mb-1"
                >
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@school.edu"
                  className="w-full px-3 py-2.5 rounded-md border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[44px]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="login-password"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={onNavigateForgot}
                    className="text-xs font-medium text-blue-700 hover:text-blue-800 py-1"
                  >
                    Forgot password?
                  </button>
                </div>
                <PasswordInput
                  id="login-password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={setPassword}
                  className={`w-full px-3 py-2.5 rounded-md border text-sm text-slate-900 focus:outline-none focus:ring-1 min-h-[44px] ${
                    error
                      ? "border-red-400 focus:ring-red-500 focus:border-red-500"
                      : "border-slate-300 focus:ring-blue-500 focus:border-blue-500"
                  }`}
                />
                {error && (
                  <p className="mt-1.5 text-xs text-red-600" role="alert">
                    {error}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 min-h-[44px]"
              >
                {submitting ? "Signing in..." : "Sign In"}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
