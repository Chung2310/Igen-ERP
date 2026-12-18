import {
  Captions,
  CircleUserRound,
  Image,
  Layers,
  LayoutTemplate,
  Music,
  Shapes,
  Sparkles,
  SwatchBook,
  Video,
} from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";
import { HEYGEN_THEME } from "./heygenTheme";

export type HeyGenTab = "avatar" | "captions";

interface HeyGenVerticalToolbarProps {
  activeTab: HeyGenTab;
  isDrawerOpen?: boolean;
  onChangeTab: (tab: HeyGenTab) => void;
}

type ToolbarItem = {
  id: string;
  label: string;
  icon: typeof CircleUserRound;
  tab?: HeyGenTab;
};

const TOOLBAR_ITEMS: readonly ToolbarItem[] = [
  { id: "avatar", label: "Avatar", icon: CircleUserRound, tab: "avatar" },
  { id: "brand", label: "Thương hiệu", icon: SwatchBook },
  { id: "ai-tools", label: "Công cụ AI", icon: Sparkles },
  { id: "media", label: "Phương tiện", icon: Image },
  { id: "elements", label: "Thành phần", icon: Shapes },
  { id: "music", label: "Nhạc", icon: Music },
  { id: "captions", label: "Phụ đề", icon: Captions, tab: "captions" },
  { id: "screen-recorder", label: "Trình ghi màn hình", icon: Video },
  { id: "templates", label: "Mẫu", icon: LayoutTemplate },
  { id: "layers", label: "Lớp", icon: Layers },
];

export function HeyGenVerticalToolbar({
  activeTab,
  isDrawerOpen = true,
  onChangeTab,
}: HeyGenVerticalToolbarProps) {
  return (
    <nav
      aria-label="Thanh công cụ chỉnh sửa video"
      className={cn(
        "flex w-full shrink-0 flex-row items-center gap-1 overflow-x-auto px-2 py-2 scrollbar-none lg:h-full lg:w-20 lg:flex-col lg:justify-start lg:overflow-x-hidden lg:overflow-y-auto lg:px-1.5 lg:py-2.5",
        HEYGEN_THEME.card,
      )}
      style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
    >
      <div className="flex flex-row items-center gap-1 lg:w-full lg:flex-col lg:gap-1.5">
        {TOOLBAR_ITEMS.map((item) => {
          const Icon = item.icon;
          const tabId = item.tab;
          const isActive = Boolean(tabId) && isDrawerOpen && activeTab === tabId;

          if (!tabId) {
            return (
              <button
                key={item.id}
                type="button"
                disabled
                className="flex shrink-0 cursor-not-allowed flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-on-surface-variant opacity-40 lg:w-full lg:px-1"
              >
                <span className="flex size-8 items-center justify-center rounded-xl">
                  <Icon className="size-4.5" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="max-w-16 text-center text-[10px] leading-tight font-medium">
                  {item.label}
                </span>
              </button>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => onChangeTab(tabId)}
              className={cn(
                "group flex shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface lg:w-full lg:px-1",
                isActive
                  ? "text-on-surface"
                  : "text-on-surface hover:bg-surface-container-low",
              )}
              title={item.label}
            >
              <span
                className={cn(
                  "flex size-9 items-center justify-center rounded-full transition-colors duration-150",
                  isActive
                    ? "bg-neutral-900 text-white shadow-xs"
                    : "bg-transparent text-on-surface group-hover:bg-surface-container",
                )}
              >
                <Icon className="size-4.5" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <span className={cn("max-w-16 text-center text-[10px] leading-tight", isActive ? "font-semibold text-on-surface" : "font-medium text-on-surface-variant")}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
