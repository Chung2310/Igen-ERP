import { useEffect, useRef } from "react";
import { cn } from "../../../../student-management/lib/utils";

export interface SocialAccountOption {
  value: string;
  label: string;
}

interface SocialAccountMultiSelectProps {
  ariaLabel: string;
  options: SocialAccountOption[];
  selectedValues: string[];
  onChange: (nextValues: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
}

export function SocialAccountMultiSelect({
  ariaLabel,
  options,
  selectedValues,
  onChange,
  placeholder = "Chưa có tài khoản được kết nối",
  disabled = false,
}: SocialAccountMultiSelectProps) {
  const selectAllRef = useRef<HTMLInputElement>(null);
  const selectedSet = new Set(selectedValues);
  const selectedCount = options.filter((opt) => selectedSet.has(opt.value)).length;
  const allSelected = options.length > 0 && selectedCount === options.length;
  const someSelected = selectedCount > 0 && selectedCount < options.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  const toggleAll = () => {
    if (disabled) return;
    if (allSelected) {
      onChange([]);
    } else {
      onChange(options.map((opt) => opt.value));
    }
  };

  const toggleOne = (value: string) => {
    if (disabled) return;
    if (selectedSet.has(value)) {
      onChange(selectedValues.filter((item) => item !== value));
    } else {
      onChange([...selectedValues, value]);
    }
  };

  if (options.length === 0) {
    return (
      <div className="rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-sm text-on-surface-variant">
        {placeholder}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest"
    >
      {options.length > 1 && (
        <label
          className={cn(
            "flex items-center gap-2.5 border-b border-outline-variant bg-surface/60 px-3 py-2 text-sm text-on-surface",
            disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-primary/5",
          )}
        >
          <input
            ref={selectAllRef}
            type="checkbox"
            checked={allSelected}
            disabled={disabled}
            onChange={toggleAll}
            className="size-4 cursor-pointer accent-primary disabled:cursor-not-allowed"
          />
          <span className="font-medium tabular-nums">
            Chọn tất cả ({options.length})
          </span>
        </label>
      )}

      <div className="max-h-56 divide-y divide-outline-variant/40 overflow-y-auto">
        {options.map((option) => {
          const checked = selectedSet.has(option.value);
          return (
            <label
              key={option.value}
              className={cn(
                "flex items-center gap-2.5 px-3 py-2 text-sm transition-colors",
                disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                checked
                  ? "bg-primary/10 text-on-surface"
                  : "text-on-surface hover:bg-primary/5",
              )}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={() => toggleOne(option.value)}
                className="size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed"
              />
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
