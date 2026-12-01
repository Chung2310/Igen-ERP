import { Languages, UserRound } from "lucide-react";
import { HEYGEN_THEME } from "./heygenTheme";

export type HeyGenTab = "avatar" | "captions";

interface HeyGenVerticalToolbarProps {
  activeTab: HeyGenTab;
  onChangeTab: (tab: HeyGenTab) => void;
}

const TABS = [
  { id: "avatar", label: "Avatar", icon: UserRound },
  { id: "captions", label: "Phụ đề", icon: Languages },
] as const;

export function HeyGenVerticalToolbar({ activeTab, onChangeTab }: HeyGenVerticalToolbarProps) {
  return (
    <nav
      aria-label="Thanh công cụ chỉnh sửa video"
      className={`flex w-full shrink-0 flex-row items-center justify-center gap-2 ${HEYGEN_THEME.card} px-2 py-2 lg:h-full lg:w-[72px] lg:flex-col lg:justify-start lg:px-1.5 lg:py-3`}
    >
      <div className="flex flex-row gap-2 lg:w-full lg:flex-col">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => onChangeTab(tab.id)}
              className={`group flex flex-col items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface lg:w-full lg:px-1 ${
                isActive
                  ? "text-on-surface"
                  : "text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
              }`}
              title={tab.label}
            >
              <span
                className={`flex size-9 items-center justify-center rounded-full transition-colors duration-150 ${
                  isActive
                    ? "bg-on-surface text-surface shadow-xs"
                    : "bg-transparent text-on-surface-variant group-hover:bg-surface-container"
                }`}
              >
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <span className={`text-[11px] leading-none ${isActive ? "font-semibold" : "font-medium"}`}>
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
