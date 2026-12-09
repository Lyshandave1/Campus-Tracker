import { useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Lock,
} from "lucide-react";
import { AuthLayout } from "../../components/AuthLayout";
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
    if (
      newPassword.length < 8 ||
      !/[A-Za-z]/.test(newPassword) ||
      !/\d/.test(newPassword)
    ) {
      setError(
        "Password must be at least 8 characters and include a letter and a number."
      );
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
    <AuthLayout
      title="Set a new password"
      subtitle="Choose a strong new password to regain access to your CampusTrack account."
    >
      {!token.trim() ? (
        <div className="space-y-5">
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-800">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <p className="text-xs sm:text-sm leading-relaxed">
              No reset token was found in this link. Please request a new
              password reset link.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            {onNavigateForgot && (
              <button
                type="button"
                onClick={onNavigateForgot}
                className="flex-1 h-12 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold shadow-sm shadow-blue-700/20 transition-colors"
              >
                Request Reset Link
              </button>
            )}
            <button
              type="button"
              onClick={onNavigateLogin}
              className="flex-1 h-12 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Sign In
            </button>
          </div>
        </div>
      ) : success ? (
        <div className="space-y-5">
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-sm text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <p className="text-xs sm:text-sm leading-relaxed">{success}</p>
          </div>
          <button
            type="button"
            onClick={onNavigateLogin}
            className="w-full h-12 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold shadow-sm shadow-blue-700/20 transition-colors inline-flex items-center justify-center gap-2"
          >
            Continue to Sign In
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="reset-new-password"
              className="block text-sm font-semibold text-slate-700 mb-1.5"
            >
              New Password
            </label>
            <PasswordInput
              id="reset-new-password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="Min. 8 chars (letter + number)"
              value={newPassword}
              onChange={setNewPassword}
              leadingIcon={<Lock className="w-4 h-4" />}
              className="w-full pr-3.5 h-12 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="reset-confirm-password"
              className="block text-sm font-semibold text-slate-700 mb-1.5"
            >
              Confirm New Password
            </label>
            <PasswordInput
              id="reset-confirm-password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="Re-enter your new password"
              value={confirmPassword}
              onChange={setConfirmPassword}
              leadingIcon={<Lock className="w-4 h-4" />}
              className={`w-full pr-3.5 h-12 rounded-xl border bg-slate-50/70 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:bg-white focus:outline-none focus:ring-2 ${
                error
                  ? "border-red-300 focus:ring-red-500/20 focus:border-red-500"
                  : "border-slate-200 focus:ring-blue-600/20 focus:border-blue-600"
              }`}
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-medium text-red-700"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.99] text-white text-sm font-semibold shadow-sm shadow-blue-700/20 transition-all disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                Reset Password
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onNavigateLogin}
            className="w-full h-11 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Sign In
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
