import { useState, type FormEvent } from "react";
import type { AuthUser, TeacherAssignment } from "../types/portal";
import { Modal } from "./Modal";
import { PasswordInput } from "./PasswordInput";
import { UserAvatar } from "./UserAvatar";

interface ProfileModalProps {
  user: AuthUser;
  assignments?: TeacherAssignment[];
  onClose: () => void;
}

export function ProfileModal({
  user,
  assignments = [],
  onClose,
}: ProfileModalProps) {
  return (
    <Modal title="Profile" onClose={onClose} size="lg">
      <div className="flex items-center gap-4 pb-5 mb-5 border-b border-slate-200">
        <UserAvatar name={user.fullName} email={user.email} size="lg" />
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-slate-900 truncate">
            {user.fullName}
          </h3>
          <p className="text-sm text-slate-500 truncate">{user.email}</p>
        </div>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Full Name
          </dt>
          <dd className="mt-1 font-medium text-slate-900">{user.fullName}</dd>
        </div>

        <div>
          <dt className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Email
          </dt>
          <dd className="mt-1 font-medium text-slate-900 break-all">
            {user.email}
          </dd>
        </div>

        <div>
          <dt className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            {user.role === "teacher" ? "Department" : "Role"}
          </dt>
          <dd className="mt-1 font-medium text-slate-900">
            {user.role === "teacher"
              ? user.department || "Not assigned"
              : "Administrator"}
          </dd>
        </div>

        <div>
          <dt className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Account Status
          </dt>
          <dd className="mt-1 font-medium text-emerald-700 capitalize">
            {user.accountStatus}
          </dd>
        </div>
      </dl>

      {user.role === "teacher" && (
        <div className="mt-5 pt-5 border-t border-slate-200">
          <h4 className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-3">
            Assigned Sections &amp; Subjects
          </h4>
          {assignments.length === 0 ? (
            <p className="text-sm text-slate-500">
              No sections assigned yet. Ask the administrator to assign your
              classes.
            </p>
          ) : (
            <div className="space-y-2">
              {assignments.map((a, idx) => (
                <div
                  key={a.id ?? idx}
                  className="px-3.5 py-2.5 rounded-md border border-slate-200 bg-slate-50 text-sm flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="font-medium text-slate-900">
                    {a.course} — {a.yearLevel} • Section {a.section}
                  </span>
                  {a.subject && (
                    <span className="text-xs font-medium text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded">
                      {a.subject}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

interface SettingsModalProps {
  onClose: () => void;
}

export function SettingsModal({ onClose }: SettingsModalProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (newPassword.length < 6) {
      setMessage({
        type: "error",
        text: "New password must be at least 6 characters.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessage({
        type: "error",
        text: "New password and confirmation do not match.",
      });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setMessage({
          type: "error",
          text: data.error || "Failed to update password.",
        });
      } else {
        setMessage({
          type: "success",
          text: data.message || "Password updated.",
        });
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch {
      setMessage({ type: "error", text: "Network error. Please try again." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Change Password" onClose={onClose} size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">
            Current Password
          </label>
          <PasswordInput
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={setCurrentPassword}
            className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 min-h-[42px]"
          />
        </div>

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
            className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 min-h-[42px]"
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
            className="w-full px-3 py-2 rounded-md border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 min-h-[42px]"
          />
        </div>

        {message && (
          <p
            className={`text-sm px-3 py-2 rounded-md border ${
              message.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-red-50 border-red-200 text-red-700"
            }`}
          >
            {message.text}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[42px]"
          >
            Close
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium disabled:opacity-60 min-h-[42px]"
          >
            {saving ? "Saving..." : "Update Password"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
