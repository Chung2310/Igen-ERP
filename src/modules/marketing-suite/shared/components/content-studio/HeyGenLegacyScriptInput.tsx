import { ChevronRight, UserRound } from "lucide-react";
import { HEYGEN_THEME } from "./heygenTheme";

interface HeyGenLegacyScriptInputProps {
  value: string;
  onChange: (val: string) => void;
  title?: string;
  placeholder?: string;
  avatarImage?: string;
  avatarName?: string;
}

export function HeyGenLegacyScriptInput({
  value,
  onChange,
  title = "Kịch bản",
  placeholder = "Nhập kịch bản của bạn...",
  avatarImage,
  avatarName,
}: HeyGenLegacyScriptInputProps) {
  return (
    <aside
      aria-label="Kịch bản video"
      className={`order-2 flex w-full shrink-0 flex-col lg:order-1 lg:h-full lg:w-[272px] xl:w-[300px] ${HEYGEN_THEME.card}`}
    >
      <div className={`flex items-center justify-between gap-2 border-b ${HEYGEN_THEME.border} px-4 py-3`}>
        <h4 className="text-balance truncate text-sm font-semibold text-on-surface">{title}</h4>
        <span className="shrink-0 rounded-full bg-surface-container-low px-2 py-0.5 text-[11px] font-medium tabular-nums text-on-surface-variant">
          {(value || "").length} ký tự
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col p-3.5">
        <div className="flex min-h-0 flex-1 items-start gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 transition-colors focus-within:border-primary">
          <div className="mt-0.5 flex shrink-0 items-center gap-1">
            {avatarImage ? (
              <img
                src={avatarImage}
                alt={avatarName || "Avatar"}
                className="size-7 rounded-full border border-outline-variant object-cover"
              />
            ) : (
              <span className="flex size-7 items-center justify-center rounded-full border border-outline-variant bg-surface-container-low text-on-surface-variant">
                <UserRound className="size-3.5" aria-hidden="true" />
              </span>
            )}
            <ChevronRight className="size-3.5 text-on-surface-variant/70" aria-hidden="true" />
          </div>

          <textarea
            aria-label={title}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="min-h-28 flex-1 resize-none bg-transparent text-sm leading-relaxed text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none lg:h-full"
          />
        </div>
      </div>
    </aside>
  );
}
