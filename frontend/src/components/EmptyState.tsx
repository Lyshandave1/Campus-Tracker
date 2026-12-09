import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title?: string;
  message: string;
}

/** Centered empty-state card content with a tinted icon badge and message. */
export function EmptyState({ icon: Icon, title, message }: EmptyStateProps) {
  return (
    <div className="px-6 py-14 sm:py-16 flex flex-col items-center justify-center text-center gap-3">
      <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shadow-sm">
        <Icon className="w-6 h-6" />
      </div>
      {title && (
        <p className="text-sm font-semibold text-slate-800">{title}</p>
      )}
      <p className="text-sm text-slate-500 max-w-sm leading-relaxed">
        {message}
      </p>
    </div>
  );
}
