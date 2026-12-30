import { useEffect, useState, type ReactNode, type Ref } from "react";
import { HrEmptyIllustration } from "../hr/HrEmptyIllustration";
import { formatAssistantTemporalValue } from "../../shared/assistant-date";

export type RecentActivity = { id: string; title: string; date: string; open: () => Promise<void> | void };
export type RecentSource = () => Promise<RecentActivity[]>;
export type RecentRef = Ref<RecentSource>;
export type HistoryPanel = { target: HTMLElement; open: () => void };

export function HistoryEmpty({ message = "Chưa có lịch sử", compact = false }: { message?: string; compact?: boolean }) {
  return <div role="status" className={compact ? "flex flex-col items-center gap-1 py-3 text-center" : "flex min-h-56 flex-1 flex-col items-center justify-center gap-3 px-4 py-8 text-center"}>
    <HrEmptyIllustration kind="search" className={compact ? "h-14 w-24" : "h-24 w-40"} />
    <p className="text-pretty text-sm text-on-surface-variant">{message}</p>
  </div>;
}

export function HistoryRow({ title, date, detail, disabled, expanded, onOpen, children }: {
  title: string; date: string; detail: string; disabled?: boolean; expanded?: boolean; onOpen: () => void; children?: ReactNode;
}) {
  return <li>
    <button type="button" disabled={disabled} aria-expanded={expanded} onClick={onOpen}
      className="block w-full min-w-0 px-1 py-4 text-left hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:cursor-default">
      <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 break-words text-sm font-semibold text-on-surface">{title}</span>
        <time className="text-xs tabular-nums text-on-surface-variant" dateTime={date}>{formatAssistantTemporalValue(date)}</time>
      </span>
      <span className="mt-1 line-clamp-2 break-words text-pretty text-sm text-on-surface-variant">{detail}</span>
    </button>
    {children}
  </li>;
}

// Keep notebook sources and tool results local to this tab and account.
export function useSessionHistory<T>(scope: string | undefined, category: string) {
  const key = scope && "igen:assistant-history:" + scope + ":" + category;
  const [records, setRecords] = useState<T[]>(() => {
    try {
      const items = key && JSON.parse(sessionStorage.getItem(key) || "[]");
      return Array.isArray(items) ? items : [];
    } catch { return []; }
  });
  useEffect(() => {
    if (!key) return;
    try { sessionStorage.setItem(key, JSON.stringify(records)); }
    catch { /* Large records remain available while this workspace is mounted. */ }
  }, [key, records]);
  return [records, setRecords] as const;
}
