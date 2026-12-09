import {
  useEffect,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { Eye, EyeOff } from "lucide-react";

interface PasswordInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "onChange"
  > {
  value: string;
  onChange: (value: string) => void;
  leadingIcon?: ReactNode;
}

export function PasswordInput({
  value,
  onChange,
  leadingIcon,
  className = "",
  ...rest
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (value.length === 0 && visible) {
      setVisible(false);
    }
  }, [value, visible]);

  return (
    <div className="relative">
      {leadingIcon && (
        <span className="pointer-events-none absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
          {leadingIcon}
        </span>
      )}
      <input
        {...rest}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${className} ${leadingIcon ? "pl-10" : ""} ${
          value.length > 0 ? "pr-10" : ""
        }`}
      />
      {value.length > 0 && (
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 px-3.5 flex items-center text-slate-400 hover:text-slate-700 transition-colors"
        >
          {visible ? (
            <EyeOff className="w-4 h-4" />
          ) : (
            <Eye className="w-4 h-4" />
          )}
        </button>
      )}
    </div>
  );
}
