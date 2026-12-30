import { LockKeyhole } from "lucide-react";
import { ModuleArtwork } from "../components/common/ModuleArtwork";
import { followMeetingLink, MeetingBar, navigateDuringMeeting, useMeetingResumeScope } from "../components/common/MeetingSession";
import { ModuleLauncherLogo } from "../components/common/ModuleLauncherLogo";
import { useAuth } from "../context/AuthContext";
import { tabToPath } from "../seo/seo-config";
import { subTabToSlug } from "../router/subTabRoutes";
import type { TabType } from "../types";
import Header from "./Header";
import { getAvailableMenuItems } from "./Sidebar";
import { getFeatureDisplayTitle } from "../config/featureDisplayTitle";
import "./ModuleLauncher.css";

const defaultLauncherTabs: TabType[] = ["TRÒ CHUYỆN", "TỔNG QUAN", "CÀI ĐẶT", "QUẢN LÝ TÀI NGUYÊN"];

export default function ModuleLauncher() {
  const meeting = useMeetingResumeScope();
  const { userProfile, hasPermission } = useAuth();
  const groupOrder = ["main", "operations", "marketing", "subscription", "tools", "system"];
  const items = getAvailableMenuItems(userProfile, hasPermission)
    .filter((item) => item.label !== "GÓI AI & LƯỢT SỬ DỤNG")
    .sort((first, second) => {
      const firstDefaultIndex = defaultLauncherTabs.indexOf(first.label);
      const secondDefaultIndex = defaultLauncherTabs.indexOf(second.label);
      if (firstDefaultIndex !== -1 || secondDefaultIndex !== -1) {
        if (firstDefaultIndex === -1) return 1;
        if (secondDefaultIndex === -1) return -1;
        return firstDefaultIndex - secondDefaultIndex;
      }
      return groupOrder.indexOf(first.group) - groupOrder.indexOf(second.group);
    });
  const defaultItems = items.filter((item) => defaultLauncherTabs.includes(item.label));
  const additionalItems = items.filter((item) => !defaultLauncherTabs.includes(item.label));
  const rowsBeforeDefaults = additionalItems.length > 6 ? Math.round(additionalItems.length / 12) : 0;
  const itemsBeforeDefaults = Math.min(rowsBeforeDefaults * 6, additionalItems.length);
  const arrangedItems = [
    ...additionalItems.slice(0, itemsBeforeDefaults),
    ...defaultItems,
    ...additionalItems.slice(itemsBeforeDefaults),
  ];
  const navigateFromHeader = (tab: TabType, subTab?: string) => {
    const destination = new URL(tabToPath(tab), window.location.origin);
    const slug = subTab ? subTabToSlug(tab, subTab) : "";
    if (slug) destination.searchParams.set("sub", slug);
    if (meeting) navigateDuringMeeting(destination.href);
    else window.location.assign(`${destination.pathname}${destination.search}`);
  };
  const renderItems = () => (
    <ul aria-label="Danh sách phân hệ" className="grid w-full grid-cols-2 justify-items-center gap-x-3 gap-y-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 lg:gap-x-4 lg:gap-y-3">
      {arrangedItems.map((item) => {
        const title = getFeatureDisplayTitle(item);
        const isDefault = defaultLauncherTabs.includes(item.label);
        return <li key={item.label} data-default={isDefault || undefined} className={`w-full ${isDefault ? "order-first lg:order-none" : ""}`}>
          {item.locked ? (
            <div className="flex min-h-24 flex-col items-center p-1 text-center">
              <span className="flex size-18 items-center justify-center p-2 grayscale"><ModuleArtwork module={item.label} className="size-full" /></span>
              <span className="mt-1 flex items-center justify-center gap-1 whitespace-nowrap text-sm font-medium leading-snug text-on-surface-variant" title={title}><span>{title}</span><span className="sr-only">, chưa được cấp quyền</span><LockKeyhole className="size-3 shrink-0" aria-hidden="true" /></span>
            </div>
          ) : (
            <a href={tabToPath(item.label)} onClick={meeting ? followMeetingLink : undefined} className="module-launcher-card flex min-h-24 flex-col items-center p-1 text-center focus-visible:rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <span className="module-launcher-icon-tile relative flex size-18 items-center justify-center">
                <ModuleArtwork module={item.label} className="size-full" />
              </span>
              <span className="mt-1 whitespace-nowrap text-sm font-semibold leading-snug text-on-surface" title={title}>{title}</span>
            </a>
          )}
        </li>;
      })}
    </ul>
  );

  return (
    <main className="module-launcher flex min-h-dvh flex-col text-on-background">
      <div className="shrink-0 border-b border-outline-variant">
        <div className="flex items-center justify-between gap-4 px-3 py-3 sm:px-6">
          <ModuleLauncherLogo />
          <Header variant="launcher" currentTab="TỔNG QUAN" onSearchSelect={navigateFromHeader} />
        </div>
      </div>

      <MeetingBar />
      <div className="mx-auto flex w-full max-w-7xl flex-1 items-center justify-center px-3 py-4 sm:px-6">
        <h1 className="sr-only">Chọn phân hệ</h1>
        <div className="w-full max-w-6xl">{renderItems()}</div>
      </div>
    </main>
  );
}
