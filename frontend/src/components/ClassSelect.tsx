import { formatClassLabel } from "../lib/formatters";
import type { TeacherAssignment } from "../types/portal";

interface ClassSelectProps {
  classes: TeacherAssignment[];
  selectedClassId: number | null;
  onSelectClassId: (id: number) => void;
  className?: string;
}

export function ClassSelect({
  classes,
  selectedClassId,
  onSelectClassId,
  className = "",
}: ClassSelectProps) {
  return (
    <div className={className}>
      <label className="block text-xs font-medium text-slate-500 mb-1">
        Section / Subject
      </label>
      <select
        value={selectedClassId ?? ""}
        onChange={(e) => onSelectClassId(Number(e.target.value))}
        className="w-full px-3 py-2 rounded-md border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[42px]"
      >
        {classes.map((c) => (
          <option key={c.id} value={c.id}>
            {formatClassLabel(c)}
          </option>
        ))}
      </select>
    </div>
  );
}
