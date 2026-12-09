import { useCallback, useEffect, useState } from "react";
import { useRealtimeEvents } from "./useRealtimeEvents";
import { apiFetch } from "../lib/api";
import { getLocalDateString } from "../lib/formatters";
import { getCached, prefetchJson, setCached } from "../lib/queryCache";
import type { StudentProfile } from "../types/attendance";
import type { TeacherAssignment, TeacherAttendanceRow } from "../types/portal";

const CLASSES_CACHE_KEY = "/api/teacher/classes";

export function useTeacherClasses(enabled: boolean) {
  const cachedClasses = enabled
    ? getCached<TeacherAssignment[]>(CLASSES_CACHE_KEY)
    : undefined;

  const [classes, setClasses] = useState<TeacherAssignment[]>(
    () => cachedClasses ?? []
  );
  const [selectedClassId, setSelectedClassId] = useState<number | null>(
    () => cachedClasses?.[0]?.id ?? null
  );
  const [loadingClasses, setLoadingClasses] = useState<boolean>(
    () => enabled && cachedClasses === undefined
  );

  const loadClasses = useCallback(async () => {
    if (!enabled) {
      setClasses([]);
      setSelectedClassId(null);
      setLoadingClasses(false);
      return;
    }

    try {
      const res = await apiFetch(CLASSES_CACHE_KEY, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { classes?: TeacherAssignment[] };
      const list = data.classes ?? [];
      setCached(CLASSES_CACHE_KEY, list);
      setClasses(list);
      setSelectedClassId((prev) => {
        if (prev !== null && list.some((c) => c.id === prev)) {
          return prev;
        }
        return list[0]?.id ?? null;
      });
    } finally {
      setLoadingClasses(false);
    }
  }, [enabled]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  // Prefetch sibling teacher views for the selected class so tab switching is instant
  useEffect(() => {
    if (!enabled || !selectedClassId) return;
    const today = getLocalDateString();
    const weekAgoDate = new Date();
    weekAgoDate.setDate(weekAgoDate.getDate() - 7);
    const weekAgo = getLocalDateString(weekAgoDate);

    prefetchJson<TeacherAttendanceRow[]>(
      `/api/teacher/attendance?assignmentId=${selectedClassId}&date=${encodeURIComponent(today)}`,
      (d) => (d as { records?: TeacherAttendanceRow[] }).records ?? []
    );
    prefetchJson<StudentProfile[]>(
      `/api/teacher/roster?assignmentId=${selectedClassId}`,
      (d) => (d as { students?: StudentProfile[] }).students ?? []
    );
    prefetchJson<TeacherAttendanceRow[]>(
      `/api/teacher/attendance?assignmentId=${selectedClassId}&from=${encodeURIComponent(weekAgo)}&to=${encodeURIComponent(today)}`,
      (d) => (d as { records?: TeacherAttendanceRow[] }).records ?? []
    );
  }, [enabled, selectedClassId]);

  useRealtimeEvents(enabled ? ["teachers"] : [], () => {
    void loadClasses();
  });

  return {
    classes,
    selectedClassId,
    setSelectedClassId,
    loadingClasses,
  };
}
