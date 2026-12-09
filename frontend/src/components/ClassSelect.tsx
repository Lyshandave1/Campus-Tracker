import { BookOpen } from "lucide-react";
import { formatClassLabel } from "../lib/formatters";
import type { TeacherAssignment } from "../types/portal";
import { ModernSelect } from "./ModernSelect";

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
    <ModernSelect
      label="Section / Subject"
      value={selectedClassId !== null ? String(selectedClassId) : ""}
      options={classes
        .filter((c): c is TeacherAssignment & { id: number } => c.id != null)
        .map((c) => ({
          value: String(c.id),
          label: formatClassLabel(c),
        }))}
      onChange={(nextVal) => onSelectClassId(Number(nextVal))}
      placeholder="No sections assigned yet"
      leadingIcon={<BookOpen className="w-4 h-4" />}
      disabled={classes.length === 0}
      className={className}
    />
  );
}
