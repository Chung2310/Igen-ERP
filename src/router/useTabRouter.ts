import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { pathToTab, tabToPath } from "../seo/seo-config";
import type { TabType } from "../types";
import { DEFAULT_APP_TAB } from "./route-config";
import { isTabHidden } from "../config/modules";

function redirectLegacyNotifications() {
  const url = new URL(window.location.href);
  if (url.searchParams.get("sub") !== "thong-bao") return;
  const source = url.pathname.replace(/\/$/, "") === "/quan-ly-lao-dong" ? "worker"
    : url.pathname.replace(/\/$/, "") === "/quan-ly-hoc-vien" ? "student" : undefined;
  if (!source) return;
  url.pathname = "/chien-dich-noi-dung";
  url.search = new URLSearchParams({ sub: "thong-bao", source }).toString();
  window.history.replaceState(null, "", url.toString());
}

/** Tab bị ẩn (kể cả khi gõ URL trực tiếp) → đưa về tab mặc định */
function resolveTabFromPath(pathname: string): TabType {
  const tab = pathToTab(pathname) || DEFAULT_APP_TAB;
  return isTabHidden(tab) ? DEFAULT_APP_TAB : tab;
}

function resolveInitialTab() {
  redirectLegacyNotifications();
  const tab = resolveTabFromPath(window.location.pathname);
  console.log(`[useTabRouter] resolveInitialTab: pathname="${window.location.pathname}", resolvedTab="${tab}"`);
  return tab;
}

export function useTabRouter(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  const [activeTab, setActiveTab] = useState<TabType>(resolveInitialTab);

  console.log(`[useTabRouter] Render: activeTab="${activeTab}", enabled=${enabled}, pathname="${window.location.pathname}"`);

  // Sync tab state when router becomes enabled (e.g. after auth loading finishes)
  useEffect(() => {
    if (enabled) {
      redirectLegacyNotifications();
      const currentTab = resolveTabFromPath(window.location.pathname);
      if (activeTab !== currentTab) {
        console.log(`[useTabRouter] Syncing activeTab from path: pathname="${window.location.pathname}", tab="${currentTab}"`);
        setActiveTab(currentTab);
      }
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;

    const handlePopState = () => {
      redirectLegacyNotifications();
      const tab = resolveTabFromPath(window.location.pathname);
      console.log(`[useTabRouter] handlePopState: pathname="${window.location.pathname}", resolvedTab="${tab}"`);
      setActiveTab(tab);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [enabled]);

  const navigateToTab: Dispatch<SetStateAction<TabType>> = useCallback((next) => {
    const tab = typeof next === "function" ? next(activeTab) : next;
    setActiveTab(tab);
    if (enabled) {
      const nextPath = tabToPath(tab);
      if (window.location.pathname !== nextPath) {
        window.history.pushState(null, "", nextPath);
      }
    }
  }, [activeTab, enabled]);

  return {
    activeTab,
    setActiveTab: navigateToTab,
  };
}
