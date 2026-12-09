import { useState, type FormEvent } from "react";
import { ArrowLeft } from "lucide-react";

interface ForgotPasswordPageProps {
  onNavigateLogin: () => void;
  onNavigateReset: (token: string) => void;
}

export function ForgotPasswordPage({
  onNavigateLogin,
  onNavigateReset,
}: ForgotPasswordPageProps) {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    message: string;
    devResetToken?: string;
  } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json()) as {
        message?: string;
        error?: string;
        devResetToken?: string;
      };
      if (!res.ok) {
        setError(data.error || "Unable to process request.");
        return;
      }
      setResult({
        message:
          data.message ||
          "If an active account exists for that email, a reset link has been generated.",
        devResetToken: data.devResetToken,
      });
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 flex flex-col justify-center px-4 py-8">
      <div className="w-full max-w-md mx-auto bg-white border border-slate-200 rounded-lg p-6 sm:p-8 shadow-sm">
        <h1 className="text-lg font-bold text-slate-900">Forgot Password</h1>
        <p className="text-sm text-slate-500 mt-1 mb-5">
          Enter your registered email address to reset your password, or ask the
          school administrator to reset it directly.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="forgot-email"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Email
            </label>
            <input
              id="forgot-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@school.edu"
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

          {result && (
            <div className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md p-3 space-y-2">
              <p>{result.message}</p>
              {result.devResetToken && (
                <button
                  type="button"
                  onClick={() => onNavigateReset(result.devResetToken!)}
                  className="inline-block text-xs font-semibold text-blue-700 underline hover:text-blue-800"
                >
                  Open Password Reset Form
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60 min-h-[44px]"
          >
            {submitting ? "Sending..." : "Request Reset Link"}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-slate-200">
          <button
            type="button"
            onClick={onNavigateLogin}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Sign In
          </button>
        </div>
      </div>
    </div>
  );
}
