import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  message: string;
}

/** Centered empty-state card content with an icon badge and message. */
export function EmptyState({ icon: Icon, message }: EmptyStateProps) {
  return (
    <div className="px-6 py-12 sm:py-14 flex flex-col items-center justify-center text-center gap-3">
      <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center">
        <Icon className="w-5 h-5" />
      </div>
      <p className="text-sm text-slate-500 max-w-sm">{message}</p>
    </div>
  );
}
