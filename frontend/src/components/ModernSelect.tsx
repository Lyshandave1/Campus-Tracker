import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export interface SelectOption {
  value: string;
  label: string;
}

interface ModernSelectProps {
  label?: string;
  value: string;
  options: SelectOption[];
  onChange: (nextValue: string) => void;
  placeholder?: string;
  leadingIcon?: ReactNode;
  disabled?: boolean;
  className?: string;
}

export function ModernSelect({
  label,
  value,
  options,
  onChange,
  placeholder = "Select option",
  leadingIcon,
  disabled = false,
  className = "",
}: ModernSelectProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
  }>({ top: 0, left: 0, width: 200 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((o) => o.value === value);

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = Math.max(rect.width, 180);
    const maxMenuHeight = 260;
    const margin = 12;

    let left = rect.left;
    if (left + width > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - width - margin);
    }

    let top = rect.bottom + 8;
    if (
      top + maxMenuHeight > window.innerHeight - margin &&
      rect.top - maxMenuHeight - 8 > margin
    ) {
      top = rect.top - Math.min(maxMenuHeight, options.length * 44 + 16) - 8;
    }

    setCoords({ top, left, width });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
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
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        aria-expanded={open}
        className={`w-full px-3 h-11 rounded-xl border text-sm font-medium shadow-sm transition-all flex items-center justify-between gap-2 text-left ${
          disabled
            ? "border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed"
            : open
              ? "border-blue-600 bg-white ring-2 ring-blue-600/20 text-slate-900"
              : "border-slate-200 bg-white text-slate-900 hover:border-slate-300"
        }`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          {leadingIcon && (
            <span className="text-slate-400 shrink-0">{leadingIcon}</span>
          )}
          <span
            className={`truncate ${
              selectedOption && !disabled ? "text-slate-900" : "text-slate-400"
            }`}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-blue-600" : ""
          }`}
        />
      </button>

      {open &&
        !disabled &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              top: coords.top,
              left: coords.left,
              width: coords.width,
            }}
            className="fixed z-[100] rounded-2xl bg-white border border-slate-200/90 shadow-xl shadow-slate-900/10 py-1.5 max-h-72 overflow-y-auto no-scrollbar"
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-3.5 py-2.5 text-sm flex items-center justify-between gap-3 text-left transition-colors ${
                    isSelected
                      ? "bg-blue-50/80 text-blue-600 font-semibold"
                      : "text-slate-700 hover:bg-slate-50 font-medium"
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && (
                    <Check className="w-4 h-4 text-blue-600 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}
