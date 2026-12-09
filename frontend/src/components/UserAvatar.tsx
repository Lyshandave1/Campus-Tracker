import { useEffect, useState } from "react";

interface UserAvatarProps {
  name: string;
  email?: string;
  avatarUrl?: string | null;
  size?: "sm" | "md" | "lg";
}

const AVATAR_COLORS = [
  "bg-blue-600",
  "bg-emerald-600",
  "bg-indigo-600",
  "bg-teal-600",
  "bg-rose-600",
  "bg-amber-600",
];

function getInitial(name: string, email?: string): string {
  const cleaned = name.trim();
  if (cleaned) {
    return cleaned[0].toUpperCase();
  }
  const mail = email?.trim();
  if (mail) {
    return mail[0].toUpperCase();
  }
  return "U";
}

function getColorClass(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function UserAvatar({
  name,
  email,
  avatarUrl,
  size = "sm",
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

  const initial = getInitial(name, email);
  const colorClass = getColorClass(email || name || "user");
  const sizeClass =
    size === "lg"
      ? "w-14 h-14 text-xl"
      : size === "md"
        ? "w-9 h-9 text-sm"
        : "w-7 h-7 text-xs";

  if (avatarUrl && !imgFailed) {
    return (
      <img
        src={avatarUrl}
        alt={name || "User avatar"}
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover shrink-0 select-none border border-slate-200 bg-slate-100`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} ${colorClass} rounded-full text-white font-semibold flex items-center justify-center shrink-0 select-none`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}
