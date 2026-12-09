import { useState, type FormEvent } from "react";
import { PasswordInput } from "../../components/PasswordInput";

interface ResetPasswordPageProps {
  token: string;
  onNavigateLogin: () => void;
  onNavigateForgot?: () => void;
}

export function ResetPasswordPage({
  token,
  onNavigateLogin,
  onNavigateForgot,
}: ResetPasswordPageProps) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token.trim()) {
      setError("Reset token is missing. Request a new password reset link.");
      return;
    }
    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Failed to reset password.");
        return;
      }
      setSuccess(data.message || "Password reset complete.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 flex flex-col justify-center px-4 py-8">
      <div className="w-full max-w-md mx-auto bg-white border border-slate-200 rounded-lg p-6 sm:p-8 shadow-sm">
        <h1 className="text-lg font-bold text-slate-900">Set New Password</h1>
        <p className="text-sm text-slate-500 mt-1 mb-5">
          Choose a new password for your CampusTrack account.
        </p>

        {!token.trim() ? (
          <div className="space-y-4">
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md p-3">
              No reset token found in this link. Please request a new password
              reset link.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              {onNavigateForgot && (
                <button
                  type="button"
                  onClick={onNavigateForgot}
                  className="flex-1 py-2.5 px-4 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold min-h-[44px]"
                >
                  Request Reset Link
                </button>
              )}
              <button
                type="button"
                onClick={onNavigateLogin}
                className="flex-1 py-2.5 px-4 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold min-h-[44px]"
              >
                Back to Sign In
              </button>
            </div>
          </div>
        ) : success ? (
          <div className="space-y-4">
            <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md p-3">
              {success}
            </p>
            <button
              type="button"
              onClick={onNavigateLogin}
              className="w-full py-2.5 px-4 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold min-h-[44px]"
            >
              Sign In
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                New Password
              </label>
              <PasswordInput
                required
                minLength={6}
                autoComplete="new-password"
                value={newPassword}
                onChange={setNewPassword}
                className="w-full px-3 py-2.5 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Confirm New Password
              </label>
              <PasswordInput
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                className={`w-full px-3 py-2.5 rounded-md border text-sm focus:outline-none focus:ring-1 min-h-[44px] ${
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
              className="w-full py-2.5 px-4 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60 min-h-[44px]"
            >
              {submitting ? "Saving..." : "Reset Password"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
