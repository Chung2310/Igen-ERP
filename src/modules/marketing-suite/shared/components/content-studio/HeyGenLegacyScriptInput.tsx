import { ArrowLeftRight, ChevronRight, Megaphone, Plus, Sparkles, UserRound, X } from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";
import { HEYGEN_THEME, HEYGEN_VOICE_ENHANCE_KEYWORDS, type HeyGenVoiceSettings } from "./heygenTheme";

interface HeyGenLegacyScriptInputProps {
  value: string;
  onChange: (val: string) => void;
  title?: string;
  placeholder?: string;
  avatarImage?: string;
  avatarName?: string;
  voiceSettings?: HeyGenVoiceSettings;
  onOpenDelivery?: () => void;
  onPrependKeyword?: (tag: string) => void;
}

const KNOWN_ENHANCE_TAGS = new Map<string, string>(
  HEYGEN_VOICE_ENHANCE_KEYWORDS.map((item) => [item.tag.toLowerCase(), item.label]),
);

function splitLeadingEnhanceTags(value: string): { tags: string[]; body: string } {
  const tags: string[] = [];
  let body = (value || "").trimStart();
  while (true) {
    const match = /^(\[[a-z]+\])\s*/i.exec(body);
    if (!match || !KNOWN_ENHANCE_TAGS.has(match[1].toLowerCase())) break;
    tags.push(match[1].toLowerCase());
    body = body.slice(match[0].length);
  }
  return { tags, body };
}

export function HeyGenLegacyScriptInput({
  value,
  onChange,
  title = "Kịch bản",
  placeholder = "Nhập kịch bản của bạn...",
  avatarImage,
  avatarName,
  voiceSettings,
  onOpenDelivery,
  onPrependKeyword,
}: HeyGenLegacyScriptInputProps) {
  const isHeyGenVoice = voiceSettings?.engine === "heygen";
  const deliveryMode = voiceSettings?.deliveryMode ?? "none";
  const { tags: activeTags, body: scriptBody } = isHeyGenVoice
    ? splitLeadingEnhanceTags(value)
    : { tags: [], body: value };

  const handleBodyChange = (nextBody: string) => {
    if (activeTags.length === 0) {
      onChange(nextBody);
      return;
    }
    onChange(`${activeTags.join(" ")} ${nextBody}`.trimStart());
  };

  const handleRemoveTag = (tagToRemove: string) => {
    const nextTags = activeTags.filter((item) => item !== tagToRemove);
    onChange(nextTags.length > 0 ? `${nextTags.join(" ")} ${scriptBody}`.trim() : scriptBody);
  };

  return (
    <aside
      aria-label="Kịch bản video"
      className={cn(
        "order-2 flex w-full shrink-0 flex-col transition-colors duration-150 focus-within:border-primary lg:order-1 lg:h-full lg:w-[272px] xl:w-[300px]",
        HEYGEN_THEME.card,
      )}
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <h4 className="text-balance truncate text-sm font-semibold text-on-surface">{title}</h4>
        <span className="shrink-0 text-[11px] font-medium tabular-nums text-on-surface-variant">
          {(value || "").length} ký tự
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col px-4 py-2">
        <div className="flex min-h-0 flex-1 items-start gap-2.5">
          <div className="mt-0.5 flex shrink-0 items-center gap-1">
            {avatarImage ? (
              <img
                src={avatarImage}
                alt={avatarName || "Avatar"}
                className="size-7 rounded-full border border-outline-variant/70 object-cover"
              />
            ) : (
              <span className="flex size-7 items-center justify-center rounded-full border border-outline-variant/70 bg-surface-container-low text-on-surface-variant">
                <UserRound className="size-3.5" aria-hidden="true" />
              </span>
            )}
            <ChevronRight className="size-3.5 text-on-surface-variant/70" aria-hidden="true" />
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5 lg:h-full">
            {activeTags.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {activeTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/12 px-2 py-0.5 text-xs font-semibold text-primary"
                  >
                    <span>{tag}</span>
                    <button
                      type="button"
                      aria-label={`Xóa nhãn ${tag}`}
                      onClick={() => handleRemoveTag(tag)}
                      className="cursor-pointer rounded-full p-0.5 text-primary/80 transition-colors hover:bg-primary/20 hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <textarea
              aria-label={title}
              value={scriptBody}
              onChange={(e) => handleBodyChange(e.target.value)}
              placeholder={placeholder}
              className="min-h-32 flex-1 resize-none border-0! bg-transparent text-sm leading-relaxed text-on-surface shadow-none! outline-none! ring-0! placeholder:text-on-surface-variant/60 focus:border-0! focus:outline-none! focus:ring-0!"
            />
          </div>
        </div>

        {onOpenDelivery ? (
          <div className="mt-2 space-y-2 pt-1">
            <button
              type="button"
              onClick={onOpenDelivery}
              className={cn(
                "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                deliveryMode === "mirror" || (isHeyGenVoice && deliveryMode !== "none")
                  ? "border-primary/50 bg-primary/10 text-primary hover:bg-primary/15"
                  : `${HEYGEN_THEME.border} bg-surface-container-lowest text-on-surface-variant hover:border-primary/50 hover:text-on-surface`,
              )}
            >
              {isHeyGenVoice && deliveryMode === "direct" ? (
                <>
                  <Megaphone className="size-3.5" aria-hidden="true" />
                  <span>Giọng trực tiếp</span>
                </>
              ) : isHeyGenVoice && deliveryMode === "enhance" ? (
                <>
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>Tăng cường giọng nói</span>
                </>
              ) : deliveryMode === "mirror" ? (
                <>
                  <ArrowLeftRight className="size-3.5" aria-hidden="true" />
                  <span>Phản chiếu giọng nói</span>
                </>
              ) : (
                <>
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>Cải thiện giao hàng</span>
                </>
              )}
            </button>

            {isHeyGenVoice && deliveryMode === "enhance" && onPrependKeyword ? (
              <div className="flex flex-wrap gap-1">
                {HEYGEN_VOICE_ENHANCE_KEYWORDS.slice(0, 6).map((kw) => {
                  const isActive = activeTags.includes(kw.tag.toLowerCase());
                  return (
                    <button
                      key={kw.tag}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => onPrependKeyword(kw.tag)}
                      className={cn(
                        "cursor-pointer rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary",
                        isActive
                          ? "border-primary bg-primary/12 text-primary"
                          : `${HEYGEN_THEME.border} bg-surface-container-low/70 text-on-surface-variant hover:border-primary hover:bg-primary/10 hover:text-primary`,
                      )}
                    >
                      {kw.tag}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="px-4 pt-2 pb-3.5">
        <button
          type="button"
          disabled
          className="flex h-10 w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-xl border border-outline-variant/70 bg-surface-container-lowest px-3 text-xs font-medium text-on-surface opacity-45"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>Thêm cảnh</span>
        </button>
      </div>
    </aside>
  );
}
