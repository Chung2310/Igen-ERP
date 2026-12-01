import { ChevronRight, Play } from "lucide-react";
import { HEYGEN_THEME } from "./heygenTheme";

interface HeyGenLegacyVoiceOptionProps {
  selectedVoiceName?: string;
  selectedVoiceLanguage?: string;
  onClick: () => void;
}

export function HeyGenLegacyVoiceOption({
  selectedVoiceName,
  selectedVoiceLanguage,
  onClick,
}: HeyGenLegacyVoiceOptionProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-3 rounded-xl border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} p-2.5 text-left transition-colors duration-150 hover:border-primary/60 hover:bg-surface-container-low/60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface">
          <Play className="ml-0.5 size-4 fill-current" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-on-surface">{selectedVoiceName || "Chọn giọng đọc"}</p>
          <p className="truncate text-xs text-on-surface-variant">{selectedVoiceLanguage || "Thư viện giọng đọc HeyGen AI"}</p>
        </div>
      </div>
      <ChevronRight className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
    </button>
  );
}
