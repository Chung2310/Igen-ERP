import { HistoryEmpty, type RecentActivity, type RecentSource } from "./AssistantHistoryList";
import { isAssistantVisualTool } from "../../shared/assistant-visual-tools";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, LoaderCircle } from "lucide-react";
import { cn } from "../../modules/student-management/lib/utils";
import { assistantService, type AssistantConversationSummary } from "../../services/assistantService";
import {
  combineAssistantStudioHistory,
  listAssistantStudioCreationHistory,
  type AssistantStudioHistoryEntry,
} from "../../services/assistantStudioHistory";
import { getAssistantSpeechHistoryUserId, listAssistantSpeechHistory } from "../../services/assistantSpeechHistory";
import type { AssistantProject } from "./assistant-project-data";
import { AssistantConversationActionsMenu } from "./AssistantConversationActionsMenu";

const focusClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

const MAX_ITEMS = 30;

const activityLabels = { notebook: "Notebook", tools: "Công cụ", meeting: "Ghi chép" };
type ActivityKind = keyof typeof activityLabels;
type UnifiedItem =
  | { type: ActivityKind; data: RecentActivity; date: string }
  | { type: "conversation"; data: AssistantConversationSummary; date: string }
  | { type: "studio"; data: AssistantStudioHistoryEntry; date: string };

export interface AssistantQuickHistoryDropdownProps {
  sources: Record<ActivityKind, { current: RecentSource | null }>;
  onOpenActivity: (kind: ActivityKind) => void;
  canUseVisualTools?: boolean;
  branchId?: string;
  onOpenConversation: (conversation: AssistantConversationSummary) => void;
  onOpenStudio: (item: AssistantStudioHistoryEntry) => void;
  onOpenHistory: () => void;
  projects: AssistantProject[];
  projectsLocked?: boolean;
  historyReload?: number;
  conversationPreferences?: Readonly<Record<string, { favorite?: boolean; title?: string }>>;
  onMoveConversation: (conversation: AssistantConversationSummary, projectId: string) => void;
  onOpenProjects: () => void;
  onRenameConversation?: (conversation: AssistantConversationSummary, title: string) => void;
  onDeleteConversation?: (conversation: AssistantConversationSummary) => void;
}

export function AssistantQuickHistoryDropdown({
  sources, onOpenActivity,
  canUseVisualTools = false,
  branchId,
  onOpenConversation,
  onOpenStudio,
  onOpenHistory,
  projects,
  projectsLocked,
  historyReload = 0,
  conversationPreferences = {},
  onMoveConversation,
  onOpenProjects,
  onRenameConversation,
  onDeleteConversation,
}: AssistantQuickHistoryDropdownProps) {
  const [open, setOpen] = useState(false);
  const [activities, setActivities] = useState<UnifiedItem[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setActivitiesLoading(true);
    setError("");
    const loadActivities = async (type: ActivityKind): Promise<UnifiedItem[]> => {
      const entries = await sources[type].current?.() ?? [];
      return entries.map(data => ({ type, data, date: data.date }));
    };
    void Promise.all((Object.keys(activityLabels) as ActivityKind[]).map(loadActivities))
      .then(groups => { if (active) setActivities(groups.flat()); })
      .catch(() => { if (active) setError("Không tải được hoạt động gần đây."); })
      .finally(() => { if (active) setActivitiesLoading(false); });
    return () => { active = false; setActivities([]); };
  }, [open, sources]);
  const [items, setItems] = useState<UnifiedItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const loadedRef = useRef(false);
  const historyReloadRef = useRef(historyReload);

  const load = useCallback(async () => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    setLoading(true);
    setError("");
    try {
      const userId = getAssistantSpeechHistoryUserId();
      const [convPage, charts, slides, transcripts, creations, speech] = await Promise.allSettled([
        assistantService.conversations(undefined, undefined, branchId),
        canUseVisualTools ? assistantService.studioCharts() : Promise.resolve([]),
        canUseVisualTools ? assistantService.studioSlideDecks() : Promise.resolve([]),
        assistantService.studioTranscripts(),
        listAssistantStudioCreationHistory(userId),
        listAssistantSpeechHistory(userId),
      ]);

      const conversations: UnifiedItem[] =
        convPage.status === "fulfilled"
          ? convPage.value.items.map(c => ({ type: "conversation" as const, data: c, date: c.updatedAt }))
          : [];

      const studioItems: UnifiedItem[] = combineAssistantStudioHistory({
        charts: charts.status === "fulfilled" ? charts.value : [],
        slides: slides.status === "fulfilled" ? slides.value : [],
        transcripts: transcripts.status === "fulfilled" ? transcripts.value : [],
        creations: creations.status === "fulfilled" ? creations.value : [],
        speech: speech.status === "fulfilled" ? speech.value : [],
      }).filter(entry => canUseVisualTools || !isAssistantVisualTool(entry.kind)).map(s => ({ type: "studio" as const, data: s, date: s.createdAt }));

      const merged = [...conversations, ...studioItems]
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, MAX_ITEMS);

      setItems(merged);
    } catch {
      setError("Không tải được lịch sử.");
      loadedRef.current = false;
    } finally {
      setLoading(false);
    }
  }, [branchId, canUseVisualTools]);

  useEffect(() => {
    if (open) void load();
  }, [load, open]);

  useEffect(() => {
    if (historyReloadRef.current === historyReload) return;
    historyReloadRef.current = historyReload;
    loadedRef.current = false;
    if (open) void load();
  }, [historyReload, load, open]);

  function toggle() {
    setOpen(value => !value);
  }

  useEffect(() => {
    if (!open) return;
    function onOutside(e: MouseEvent) {
      const target = e.target as Node;
      const inDropdown = containerRef.current?.contains(target);
      const inTrigger = triggerRef.current?.contains(target);
      if (!inDropdown && !inTrigger && !(target instanceof Element && target.closest("[data-assistant-project-menu], [data-assistant-conversation-menu]"))) setOpen(false);
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { setOpen(false); triggerRef.current?.focus(); }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  async function handleSelect(item: UnifiedItem) {
    if (item.type !== "conversation" && item.type !== "studio") {
      try {
        await item.data.open();
        onOpenActivity(item.type);
        setOpen(false);
      } catch { setError("Không mở được hoạt động này. Vui lòng thử lại."); }
      return;
    }
    setOpen(false);
    if (item.type === "conversation") onOpenConversation({ ...item.data, title: conversationPreferences[item.data.conversationId]?.title || item.data.title });
    else onOpenStudio(item.data);
  }

  function getTitle(item: UnifiedItem): string {
    if (item.type === "conversation") return conversationPreferences[item.data.conversationId]?.title || item.data.title || "Chưa có tiêu đề";
    if (item.type === "studio") return item.data.title || item.data.label;
    return activityLabels[item.type] + " · " + item.data.title;
  }

  const visibleItems = [...items, ...activities]
    .filter(item => item.type !== "studio" || canUseVisualTools || !isAssistantVisualTool(item.data.kind))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_ITEMS);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Xem nhanh lịch sử"
        title="Xem nhanh lịch sử"
        aria-expanded={open}
          aria-controls={open ? "assistant-quick-history-list" : undefined}
        onClick={toggle}
        className={cn(
          "flex size-7 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface",
          focusClass
        )}
      >
        <ChevronDown
          className={cn("size-3.5 transition-transform duration-150", open && "rotate-180")}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          ref={containerRef}
          id="assistant-quick-history-list"
          role="region"
          aria-label="Lịch sử gần nhất"
          aria-busy={loading || activitiesLoading}
          className="absolute left-0 z-50 w-full overflow-hidden bg-surface-container-lowest py-1"
          style={{ top: "calc(100% + 6px)" }}
        >
          <div className="max-h-40 overflow-y-auto overscroll-contain">
            {(loading || activitiesLoading) && (
              <div className="flex items-center gap-2 px-3 py-2 text-xs text-on-surface-variant">
                <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Đang tải…
              </div>
            )}
            {error && !loading && (
              <p className="px-3 py-2 text-xs text-error">{error}</p>
            )}
            {!loading && !activitiesLoading && !error && visibleItems.length === 0 && (
              <HistoryEmpty compact />
            )}
            {!loading && visibleItems.length > 0 && (
              <ul className="divide-y divide-outline-variant">
                {visibleItems.map((item, index) => {
                  const key = item.type === "conversation" ? item.data.conversationId : item.data.id;
                  return (
                    <li key={`${item.type}-${key}-${index}`} className="flex items-center">
                      <button
                        type="button"
                        onClick={() => handleSelect(item)}
                        className={cn(
                          "min-w-0 flex-1 truncate px-3 py-1.5 text-left text-sm text-on-surface hover:bg-surface-container-low hover:text-primary",
                          focusClass
                        )}
                      >
                        {getTitle(item)}
                      </button>
                      {item.type === "conversation" && <AssistantConversationActionsMenu
                        conversation={{ ...item.data, title: conversationPreferences[item.data.conversationId]?.title || item.data.title }}
                        projects={projects}
                        projectsLocked={projectsLocked}
                        onMove={onMoveConversation}
                        onOpenProjects={() => { setOpen(false); onOpenProjects(); }}
                        onRename={onRenameConversation}
                        onDelete={onDeleteConversation}
                      />}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <button
            type="button"
            onClick={() => { setOpen(false); onOpenHistory(); }}
            className={cn("mt-1 w-full shrink-0 border-t border-outline-variant px-3 py-2 text-left text-xs font-medium text-primary hover:bg-surface-container-low", focusClass)}
          >
            Mở toàn bộ lịch sử
          </button>
        </div>
      )}
    </>
  );
}
