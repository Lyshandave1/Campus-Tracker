import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { Camera, Pencil, Trash2 } from "lucide-react";
import { formatCourseShort } from "../lib/formatters";
import type { AuthUser, TeacherAssignment } from "../types/portal";
import { Modal } from "./Modal";
import { PasswordInput } from "./PasswordInput";
import { UserAvatar } from "./UserAvatar";

const MAX_AVATAR_FILE_BYTES = 5 * 1024 * 1024;
const AVATAR_DIMENSION = 256;

/** Center-crops and compresses an uploaded image into a compact 256x256 data URL. */
function compressAvatarImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("Please choose a PNG, JPEG, or WebP image."));
      return;
    }
    if (file.size > MAX_AVATAR_FILE_BYTES) {
      reject(new Error("Image must be 5 MB or smaller."));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const size = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = (img.naturalWidth - size) / 2;
        const sy = (img.naturalHeight - size) / 2;

        const canvas = document.createElement("canvas");
        canvas.width = AVATAR_DIMENSION;
        canvas.height = AVATAR_DIMENSION;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Unable to process image."));
          return;
        }
        ctx.drawImage(
          img,
          sx,
          sy,
          size,
          size,
          0,
          0,
          AVATAR_DIMENSION,
          AVATAR_DIMENSION
        );

        let dataUrl = canvas.toDataURL("image/webp", 0.82);
        if (!dataUrl.startsWith("data:image/webp")) {
          dataUrl = canvas.toDataURL("image/jpeg", 0.82);
        }
        resolve(dataUrl);
      } catch {
        reject(new Error("Unable to process image."));
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Invalid or corrupted image file."));
    };
    img.src = objectUrl;
  });
}

interface ProfileModalProps {
  user: AuthUser;
  assignments?: TeacherAssignment[];
  onUserUpdated: (user: AuthUser) => void;
  onClose: () => void;
}

export function ProfileModal({
  user,
  assignments = [],
  onUserUpdated,
  onClose,
}: ProfileModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [department, setDepartment] = useState(user.department ?? "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(
    user.avatarUrl ?? null
  );
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isEditing) {
      setFullName(user.fullName);
      setEmail(user.email);
      setDepartment(user.department ?? "");
      setAvatarUrl(user.avatarUrl ?? null);
    }
  }, [user, isEditing]);

  const startEditing = () => {
    setFullName(user.fullName);
    setEmail(user.email);
    setDepartment(user.department ?? "");
    setAvatarUrl(user.avatarUrl ?? null);
    setAvatarError(null);
    setFormError(null);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setFullName(user.fullName);
    setEmail(user.email);
    setDepartment(user.department ?? "");
    setAvatarUrl(user.avatarUrl ?? null);
    setAvatarError(null);
    setFormError(null);
    setIsEditing(false);
  };

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAvatarError(null);
    try {
      const compressed = await compressAvatarImage(file);
      setAvatarUrl(compressed);
    } catch (err) {
      setAvatarError(
        err instanceof Error ? err.message : "Failed to load image."
      );
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setAvatarError(null);

    if (fullName.trim().length < 2) {
      setFormError("Full name must be at least 2 characters.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          department: user.role === "teacher" ? department.trim() : undefined,
          avatarUrl,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setFormError(data.error || "Unable to save profile changes.");
        return;
      }
      onUserUpdated(data.user);
      setIsEditing(false);
    } catch {
      setFormError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const inputBaseClass =
    "w-full px-3 py-2 rounded-md border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 min-h-[40px]";

  return (
    <Modal title="Profile" onClose={onClose} size="lg">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleAvatarChange}
        className="hidden"
      />

      {isEditing ? (
        <form onSubmit={handleSave} className="space-y-5">
          <div className="flex flex-wrap items-center gap-4 pb-5 border-b border-slate-200">
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Upload profile photo"
                className="relative block rounded-full focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <UserAvatar
                  name={fullName || user.fullName}
                  email={email || user.email}
                  avatarUrl={avatarUrl}
                  size="lg"
                />
                <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-blue-700 hover:bg-blue-800 text-white border-2 border-white flex items-center justify-center shadow-sm transition-colors">
                  <Camera className="w-3.5 h-3.5" />
                </span>
              </button>
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-semibold text-slate-900 truncate">
                {fullName || user.fullName}
              </h3>
              <p className="text-sm text-slate-500 truncate">
                {email || user.email}
              </p>
              {avatarUrl && (
                <button
                  type="button"
                  onClick={() => setAvatarUrl(null)}
                  className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove photo
                </button>
              )}
              {avatarError && (
                <p className="mt-1 text-xs text-red-600" role="alert">
                  {avatarError}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="profile-full-name"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Full Name
              </label>
              <input
                id="profile-full-name"
                type="text"
                required
                minLength={2}
                maxLength={200}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={inputBaseClass}
              />
            </div>

            <div>
              <label
                htmlFor="profile-email"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Email
              </label>
              <input
                id="profile-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputBaseClass}
              />
            </div>

            {user.role === "teacher" && (
              <div className="sm:col-span-2">
                <label
                  htmlFor="profile-department"
                  className="block text-xs font-medium text-slate-600 mb-1"
                >
                  Department
                </label>
                <input
                  id="profile-department"
                  type="text"
                  maxLength={120}
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="e.g. Computer Studies"
                  className={inputBaseClass}
                />
              </div>
            )}
          </div>

          {formError && (
            <p className="text-xs text-red-600" role="alert">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={cancelEditing}
              disabled={saving}
              className="px-4 py-2 rounded-md border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[40px] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium min-h-[40px] disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex items-center justify-between gap-4 pb-5 mb-5 border-b border-slate-200">
            <div className="flex items-center gap-4 min-w-0">
              <UserAvatar
                name={user.fullName}
                email={user.email}
                avatarUrl={user.avatarUrl}
                size="lg"
              />
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 truncate">
                  {user.fullName}
                </h3>
                <p className="text-sm text-slate-500 truncate">{user.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={startEditing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 shrink-0 min-h-[36px]"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit Profile
            </button>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                Full Name
              </dt>
              <dd className="mt-1 font-medium text-slate-900">
                {user.fullName}
              </dd>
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
                      <span
                        className="font-medium text-slate-900"
                        title={a.course}
                      >
                        {formatCourseShort(a.course)} — {a.yearLevel} • Section{" "}
                        {a.section}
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
        </>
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
  const [fieldError, setFieldError] = useState<{
    field: "current" | "new" | "confirm";
    text: string;
  } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFieldError(null);

    if (newPassword.length < 6) {
      setFieldError({
        field: "new",
        text: "New password must be at least 6 characters.",
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFieldError({
        field: "confirm",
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
        setFieldError({
          field: "current",
          text: data.error || "Failed to update password.",
        });
        return;
      }
      onClose();
    } catch {
      setFieldError({
        field: "confirm",
        text: "Network error. Please try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  const getInputClass = (hasError: boolean) =>
    `w-full px-3 py-2 rounded-md border text-sm text-slate-900 focus:outline-none focus:ring-1 min-h-[42px] ${
      hasError
        ? "border-red-400 focus:ring-red-500 focus:border-red-500"
        : "border-slate-300 focus:ring-blue-500 focus:border-blue-500"
    }`;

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
            onChange={(val) => {
              setCurrentPassword(val);
              if (fieldError?.field === "current") setFieldError(null);
            }}
            className={getInputClass(fieldError?.field === "current")}
          />
          {fieldError?.field === "current" && (
            <p className="mt-1.5 text-xs text-red-600" role="alert">
              {fieldError.text}
            </p>
          )}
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
            onChange={(val) => {
              setNewPassword(val);
              if (fieldError?.field === "new") setFieldError(null);
            }}
            className={getInputClass(fieldError?.field === "new")}
          />
          {fieldError?.field === "new" && (
            <p className="mt-1.5 text-xs text-red-600" role="alert">
              {fieldError.text}
            </p>
          )}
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
            onChange={(val) => {
              setConfirmPassword(val);
              if (fieldError?.field === "confirm") setFieldError(null);
            }}
            className={getInputClass(fieldError?.field === "confirm")}
          />
          {fieldError?.field === "confirm" && (
            <p className="mt-1.5 text-xs text-red-600" role="alert">
              {fieldError.text}
            </p>
          )}
        </div>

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
