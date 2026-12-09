import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { getLocalDateString } from "../lib/formatters";

interface DatePickerProps {
  label?: string;
  value: string; // YYYY-MM-DD
  onChange: (nextDate: string) => void;
  onClear?: () => void;
  placeholder?: string;
  className?: string;
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function parseIsoDate(raw: string): { year: number; month: number; day: number } | null {
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function toIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(
    2,
    "0"
  )}`;
}

function formatDisplayDate(raw: string): string {
  const parsed = parseIsoDate(raw);
  if (!parsed) return "";
  return `${SHORT_MONTHS[parsed.month]} ${String(parsed.day).padStart(
    2,
    "0"
  )}, ${parsed.year}`;
}

interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
}

function buildCalendarGrid(year: number, month: number): CalendarCell[] {
  const firstOfMonth = new Date(year, month, 1);
  const startWeekday = firstOfMonth.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();

  const cells: CalendarCell[] = [];

  // Leading days from previous month
  const prevMonthDate = new Date(year, month - 1, 1);
  const prevYear = prevMonthDate.getFullYear();
  const prevMonth = prevMonthDate.getMonth();
  for (let i = startWeekday - 1; i >= 0; i--) {
    const day = daysInPrevMonth - i;
    cells.push({
      iso: toIsoDate(prevYear, prevMonth, day),
      day,
      inCurrentMonth: false,
    });
  }

  // Current month days
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({
      iso: toIsoDate(year, month, day),
      day,
      inCurrentMonth: true,
    });
  }

  // Trailing days from next month to fill full weeks (35 or 42 cells)
  const totalCells = cells.length <= 35 ? 35 : 42;
  const nextMonthDate = new Date(year, month + 1, 1);
  const nextYear = nextMonthDate.getFullYear();
  const nextMonth = nextMonthDate.getMonth();
  for (let day = 1; cells.length < totalCells; day++) {
    cells.push({
      iso: toIsoDate(nextYear, nextMonth, day),
      day,
      inCurrentMonth: false,
    });
  }

  return cells;
}

export function DatePicker({
  label,
  value,
  onChange,
  onClear,
  placeholder = "Select date",
  className = "",
}: DatePickerProps) {
  const todayIso = getLocalDateString();
  const initial = parseIsoDate(value) ?? parseIsoDate(todayIso)!;

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.month);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const cells = useMemo(
    () => buildCalendarGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popoverWidth = 296;
    const popoverHeight = 356;
    const margin = 12;

    let left = rect.left;
    if (left + popoverWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popoverWidth - margin);
    }

    let top = rect.bottom + 8;
    if (
      top + popoverHeight > window.innerHeight - margin &&
      rect.top - popoverHeight - 8 > margin
    ) {
      top = rect.top - popoverHeight - 8;
    }

    setCoords({ top, left });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    const handleReposition = () => updatePosition();

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open]);

  const toggleOpen = () => {
    if (!open) {
      const target = parseIsoDate(value) ?? parseIsoDate(todayIso)!;
      setViewYear(target.year);
      setViewMonth(target.month);
    }
    setOpen((prev) => !prev);
  };

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (iso: string) => {
    onChange(iso);
    setOpen(false);
  };

  const handleToday = () => {
    const t = getLocalDateString();
    const parsed = parseIsoDate(t)!;
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
    onChange(t);
    setOpen(false);
  };

  const handleClear = () => {
    if (onClear) {
      onClear();
    } else {
      onChange(getLocalDateString());
    }
    setOpen(false);
  };

  const displayText = formatDisplayDate(value);

  return (
    <div className={className}>
      {label && (
        <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
          {label}
        </label>
      )}
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        className={`w-full px-3 h-11 rounded-xl border bg-white text-sm font-medium shadow-sm transition-all flex items-center justify-between gap-2 text-left ${
          open
            ? "border-blue-600 ring-2 ring-blue-600/20"
            : "border-slate-200 hover:border-slate-300"
        }`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
          <span
            className={`truncate tabular-nums ${
              displayText ? "text-slate-900" : "text-slate-400"
            }`}
          >
            {displayText || placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-blue-600" : ""
          }`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-[100] w-[296px] rounded-2xl bg-white border border-slate-200/90 shadow-xl shadow-slate-900/10 p-4 select-none"
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-3.5">
              <button
                type="button"
                onClick={goPrevMonth}
                aria-label="Previous month"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-bold text-slate-900 tracking-tight">
                {MONTH_NAMES[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={goNextMonth}
                aria-label="Next month"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Weekday labels */}
            <div className="grid grid-cols-7 mb-1.5">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="h-8 flex items-center justify-center text-xs font-semibold text-slate-400"
                >
                  {day}
                </div>
              ))}
            </div>

            {/* Day grid */}
            <div className="grid grid-cols-7 gap-y-1">
              {cells.map((cell) => {
                const isSelected = cell.iso === value;
                const isToday = cell.iso === todayIso;

                let cellStyle = cell.inCurrentMonth
                  ? "text-slate-700 hover:bg-slate-100"
                  : "text-slate-300 hover:bg-slate-50";

                if (isSelected) {
                  cellStyle =
                    "bg-blue-600 text-white font-semibold shadow-sm shadow-blue-600/30 hover:bg-blue-700";
                } else if (isToday) {
                  cellStyle =
                    "bg-blue-50/80 border border-blue-300 text-blue-600 font-semibold hover:bg-blue-100/70";
                }

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => handleSelectDay(cell.iso)}
                    className={`h-9 w-9 mx-auto rounded-xl text-xs tabular-nums flex items-center justify-center transition-colors ${cellStyle}`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                onClick={handleClear}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg hover:bg-slate-50 transition-colors"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={handleToday}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 px-2 py-1 rounded-lg hover:bg-blue-50 transition-colors"
              >
                Today
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
