import { isAssistantVisualTool } from "../../shared/assistant-visual-tools";
import { lazy, Suspense, useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { ArrowUpRight, Film, LoaderCircle, Search, Star } from "lucide-react";
import { CampaignStudioTools, tools, type StudioCategory, type StudioTool } from "./CampaignStudioTools";
import { cn } from "../../modules/student-management/lib/utils";
import "./AssistantStudio.css";
import "./AssistantRainbowBorder.css";
import { AssistantStudioImage, allStyleSamples } from "./AssistantStudioImage";
import { AssistantStudioImageLibrary } from "./AssistantStudioImageLibrary";
import { useAssistantStudioStyleFavorites } from "./useAssistantStudioStyleFavorites";
import { AssistantStudioChart } from "./AssistantStudioChart";
import { AssistantStudioInfographic } from "./AssistantStudioInfographic";
import { AssistantStudioEdit } from "./AssistantStudioEdit";
import AssistantStudioAudio, { type AudioTool } from "./AssistantStudioAudio";
import { AssistantStudioBrandMark } from "./AssistantStudioBrandMark";
import { AssistantStudioBreadcrumb } from "./AssistantStudioBreadcrumb";
import { AssistantStudioMindmap } from "./AssistantStudioMindmap";
import { AssistantStudioSlideTool } from "./AssistantStudioSlideTool";
import { AssistantStudioVideo } from "./AssistantStudioVideo";
import { assistantStudioTitleAccentClass } from "./assistantStudioTitleStyles";
import type { AssistantStudioCreationRecord, AssistantStudioHistoryEntry } from "../../services/assistantStudioHistory";
import type { AssistantChartHistoryItem } from "../../shared/assistant-chart";
import type { AssistantSlideHistoryItem } from "../../shared/assistant-slide";

const StudioVideoEditor = lazy(() =>
  import("../../modules/marketing-suite/campaign/components/marketing/StudioVideoEditor").then(module => ({ default: module.StudioVideoEditor }))
);
const HeyGenWorkspace = lazy(() =>
  import("../../modules/marketing-suite/shared/components/content-studio/HeyGenWorkspace").then(module => ({ default: module.HeyGenWorkspace }))
);
const KlingMotionWorkspace = lazy(() =>
  import("../../modules/marketing-suite/shared/components/content-studio/KlingMotionWorkspace").then(module => ({ default: module.KlingMotionWorkspace }))
);
const LongToShortWorkspace = lazy(() =>
  import("../../modules/marketing-suite/shared/components/content-studio/LongToShortWorkspace")
);
const VoiceGenerationWorkspace = lazy(() =>
  import("../../modules/marketing-suite/shared/components/content-studio/VoiceGenerationWorkspace").then(module => ({ default: module.VoiceGenerationWorkspace }))
);

const categories = ["Tất cả", "Yêu thích", "Hình ảnh", "Video", "Âm thanh", "Nội dung"] as const;
const sectionOrder: StudioCategory[] = ["Hình ảnh", "Video", "Âm thanh", "Nội dung"];
const focusClass = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";
const igenCutShortcutTool: StudioTool = {
  id: "igencut",
  title: "Dựng video với iGenCut",
  description: "Chọn video, phong cách và thiết bị dựng iGenCut",
  category: "Video",
  icon: Film,
  artworkImage: "/ai-studio-igencut-v6.webp",
  promptLabel: "",
  promptPlaceholder: "",
};

export const assistantStudioFavoriteTools = tools.filter(tool => !tool.comingSoon).map(({ id, title, icon, requiresMarketingAccess }) => ({ id, title, icon, requiresMarketingAccess }));

function getStudioToolHistoryMarker(historyState: unknown) {
  if (!historyState || typeof historyState !== "object") return null;
  const toolId = (historyState as { assistantStudioToolId?: unknown }).assistantStudioToolId;
  return typeof toolId === "string" ? toolId : null;
}

function ComingSoonBadge() {
  return <span className="assistant-studio-coming-soon-badge inline-flex shrink-0 rounded-full px-2 py-1 text-xs font-semibold leading-none text-white">Sắp ra mắt</span>;
}

function MarketingAccessBadge() {
  return <span className="inline-flex shrink-0 rounded-full border border-outline-variant bg-surface-container-low px-2 py-1 text-xs font-medium leading-none text-on-surface-variant">Cần quyền Marketing</span>;
}

function ToolArtwork({ tool, className }: { tool: StudioTool; className?: string }) {
  return <span aria-hidden="true" className={cn("block min-w-0 overflow-hidden rounded-lg border border-outline-variant bg-surface-container-low", className)}>
    <img src={tool.artworkImage} alt="" width={960} height={384} loading="lazy" decoding="async" className="size-full object-contain" />
  </span>;
}

export function AssistantStudio({ canUseVisualTools = false, campaignMedia = false, campaignKind, onCampaignTool, historyItem, onHistoryItemBack, initialToolRequest, favoriteToolIds = [], onToggleToolFavorite = () => {}, canUseMarketingTools = false, hiddenToolIds = [] }: { canUseVisualTools?: boolean; campaignMedia?: boolean; campaignKind?: "image" | "video"; onCampaignTool?: (title: string) => void; historyItem?: AssistantStudioHistoryEntry | null; onHistoryItemBack?: () => void; initialToolRequest?: { toolId: string | null; requestId: number } | null; favoriteToolIds?: readonly string[]; onToggleToolFavorite?: (toolId: string) => void; canUseMarketingTools?: boolean; hiddenToolIds?: readonly string[] }) {
  const [category, setCategory] = useState<(typeof categories)[number]>("Tất cả");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [notice, setNotice] = useState("");
  const [selectedImageStyleId, setSelectedImageStyleId] = useState<string | null>(null);
  const { favoriteIds: favoriteImageStyleIds, toggleFavorite: toggleImageStyleFavorite } = useAssistantStudioStyleFavorites("create-image");
  const hiddenIds = useMemo(() => new Set(hiddenToolIds), [hiddenToolIds]);
  const availableTools = useMemo(() => {
    const visible = tools.filter(tool => !hiddenIds.has(tool.id) && (canUseVisualTools || !isAssistantVisualTool(tool.id)));
    return campaignMedia ? visible : [...visible, igenCutShortcutTool];
  }, [canUseVisualTools, campaignMedia, hiddenIds]);
  const selected = availableTools.find(tool => tool.id === selectedId);
  const creationHistoryItem = historyItem && (historyItem.kind === "create-image" || historyItem.kind === "create-video" || historyItem.kind === "infographic" || historyItem.kind === "edit-image" || historyItem.kind === "mindmap") ? historyItem.payload as AssistantStudioCreationRecord : null;
  const chartHistoryId = historyItem?.kind === "chart" ? (historyItem.payload as AssistantChartHistoryItem).id : null;
  const slideHistoryId = historyItem?.kind === "slide" ? (historyItem.payload as AssistantSlideHistoryItem).id : null;
  const audioHistoryItem = historyItem && (historyItem.kind === "speech" || historyItem.kind === "transcription") ? historyItem : null;

  useEffect(() => {
    if (!historyItem) return;
    const nextTool = historyItem.kind === "chart" ? "chart"
      : historyItem.kind === "create-image" ? "create-image"
        : historyItem.kind === "create-video" ? "create-video"
        : historyItem.kind === "infographic" ? "infographic"
          : historyItem.kind === "edit-image" ? "edit-image"
            : historyItem.kind === "mindmap" ? "mindmap"
            : historyItem.kind === "slide" ? "slide"
              : historyItem.kind === "transcription" ? "transcribe"
              : "speak";
    setSelectedId(availableTools.some(tool => tool.id === nextTool) ? nextTool : null);
  }, [historyItem?.id, availableTools]);
  useEffect(() => {
    if (!initialToolRequest) return;
    if (initialToolRequest.toolId === null) {
      setSelectedId(null);
      setDraft("");
      setFile(null);
      setNotice("");
      return;
    }
    const requestedTool = availableTools.find(tool => tool.id === initialToolRequest.toolId && !tool.comingSoon && (!tool.requiresMarketingAccess || canUseMarketingTools));
    if (!requestedTool) return;
    const currentUrl = new URL(window.location.href);
    if (!campaignMedia && currentUrl.searchParams.get("tool") === requestedTool.id && getStudioToolHistoryMarker(window.history.state) !== requestedTool.id) {
      const homeUrl = new URL(currentUrl);
      homeUrl.searchParams.set("sub", "ai-studio");
      homeUrl.searchParams.delete("tool");
      const existingState = window.history.state && typeof window.history.state === "object" ? { ...window.history.state } : {};
      window.history.pushState({ ...existingState, assistantStudioHome: true }, "", homeUrl.toString());
      window.history.pushState({ ...existingState, assistantStudioToolId: requestedTool.id }, "", currentUrl.toString());
    }
    setSelectedId(requestedTool.id);
    setDraft("");
    setFile(null);
    setNotice("");
  }, [availableTools, canUseMarketingTools, campaignMedia, initialToolRequest?.requestId]);
  useEffect(() => {
    if (campaignMedia) return;
    const syncSelectedToolFromHistory = () => {
      const toolId = new URLSearchParams(window.location.search).get("tool");
      const nextTool = availableTools.find(tool => tool.id === toolId && !tool.comingSoon && (!tool.requiresMarketingAccess || canUseMarketingTools));
      setSelectedId(nextTool?.id ?? null);
      setSelectedImageStyleId(null);
      setDraft("");
      setFile(null);
      setNotice("");
    };
    window.addEventListener("popstate", syncSelectedToolFromHistory);
    return () => window.removeEventListener("popstate", syncSelectedToolFromHistory);
  }, [availableTools, canUseMarketingTools, campaignMedia]);
  const favoriteIds = useMemo(() => new Set(favoriteToolIds), [favoriteToolIds]);
  const filtered = useMemo(() => availableTools.filter(tool =>
    (category === "Tất cả" || category === "Yêu thích" || tool.category === category)
    && (category !== "Yêu thích" || favoriteIds.has(tool.id))
    && `${tool.title} ${tool.description}`.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi")),
  ), [availableTools, category, favoriteIds, query]);
  const filteredFavorites = category === "Tất cả" ? filtered.filter(tool => favoriteIds.has(tool.id)) : [];

  const backToStudioHome = () => {
    if (campaignMedia) {
      onCampaignTool?.("");
      setSelectedId(null);
      setSelectedImageStyleId(null);
      return;
    }
    const toolId = getStudioToolHistoryMarker(window.history.state);
    if (toolId && toolId === selectedId) {
      window.history.back();
      setSelectedId(null);
    } else {
      const url = new URL(window.location.href);
      if (url.searchParams.has("tool")) {
        url.searchParams.delete("tool");
        window.history.replaceState(window.history.state, "", url.toString());
      }
      setSelectedId(null);
    }
    setSelectedImageStyleId(null);
    onHistoryItemBack?.();
  };
  const pushStudioToolEntry = (toolId: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set("sub", "ai-studio");
    url.searchParams.set("tool", toolId);
    const existingState = window.history.state && typeof window.history.state === "object" ? { ...window.history.state } : {};
    window.history.pushState({ ...existingState, assistantStudioToolId: toolId }, "", url.toString());
  };
  const openTool = (tool: StudioTool) => {
    if (tool.comingSoon || (tool.requiresMarketingAccess && !canUseMarketingTools)) return;
    if (!campaignMedia) pushStudioToolEntry(tool.id);
    else onCampaignTool?.(tool.title);
    setSelectedImageStyleId(null);
    setSelectedId(tool.id);
    setDraft("");
    setFile(null);
    setNotice("");
  };
  const prepareDraft = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("Nội dung đã sẵn sàng trên màn hình. Tính năng xử lý sẽ hoạt động khi dịch vụ AI được kết nối.");
  };

  if (campaignMedia && !selected) {
    return <CampaignStudioTools campaignKind={campaignKind} canUseMarketingTools={canUseMarketingTools}
      canUseVisualTools={canUseVisualTools} onSelect={openTool} />;
  }

  const isMarketingWorkspace = Boolean(selected?.requiresMarketingAccess);
  const isSplitTool = selected?.id === "igencut" || selected?.id === "create-image" || selected?.id === "create-video" || selected?.id === "edit-image" || selected?.id === "chart" || selected?.id === "infographic" || selected?.id === "slide" || selected?.id === "mindmap" || selected?.category === "Âm thanh" || isMarketingWorkspace;

  return <section aria-label="AI Studio" className={cn("min-h-0 flex-1 bg-surface-container-lowest text-on-surface", isSplitTool ? "p-0 h-full overflow-hidden flex flex-col" : "overflow-y-auto px-4 py-8 sm:px-8 lg:px-12")}>
    <div className={cn("w-full", isSplitTool ? "h-full min-h-0 flex-1 flex flex-col" : selected ? "mx-auto max-w-6xl" : "max-w-none")}>
      {selected?.id === "igencut" ? (
        <Suspense fallback={<p role="status" className="p-4 text-pretty text-sm">Đang mở trình dựng video…</p>}>
          <StudioVideoEditor onBack={backToStudioHome} />
        </Suspense>
      ) : isMarketingWorkspace && selected ? (
        selected.id === "long-to-short" && canUseMarketingTools ? (
          <Suspense fallback={<div className="flex min-h-48 items-center justify-center gap-2 text-sm text-on-surface-variant" role="status"><LoaderCircle className="size-4" aria-hidden="true" /><span>Đang mở công cụ…</span></div>}>
            <LongToShortWorkspace key={selected.id} onBack={backToStudioHome} />
          </Suspense>
        ) : selected.id === "ai-presenter" && canUseMarketingTools ? (
          <div className="flex h-full min-h-0 flex-col overflow-hidden">
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-2.5 sm:px-4">
              <Suspense fallback={<div className="flex min-h-48 items-center justify-center gap-2 text-sm text-on-surface-variant" role="status"><LoaderCircle className="size-4" aria-hidden="true" /><span>Đang mở công cụ…</span></div>}>
                <HeyGenWorkspace
                  key={selected.id}
                  headerLeading={<AssistantStudioBreadcrumb title={selected.title} onBack={backToStudioHome} />}
                />
              </Suspense>
            </div>
          </div>
        ) : <div className="flex h-full min-h-0 flex-col overflow-hidden">
          <div className="shrink-0 px-3 py-2.5 sm:px-4"><AssistantStudioBreadcrumb title={selected.title} onBack={backToStudioHome} /></div>
          {canUseMarketingTools ? <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-4">
            <Suspense fallback={<div className="flex min-h-48 items-center justify-center gap-2 text-sm text-on-surface-variant" role="status"><LoaderCircle className="size-4" aria-hidden="true" /><span>Đang mở công cụ…</span></div>}>
                {selected.id === "image-motion" ? <KlingMotionWorkspace key={selected.id} />
                  : selected.id === "voice-generation" ? <VoiceGenerationWorkspace key={selected.id} />
                    : null}
            </Suspense>
          </div> : <p className="m-4 rounded-lg border border-outline-variant bg-surface-container-low p-4 text-sm text-on-surface-variant" role="status">Bạn cần bật phân hệ Marketing và có quyền quản lý Marketing để dùng công cụ này.</p>}
        </div>
      ) : selected?.id === "create-image" ? <AssistantStudioImage key={historyItem?.id ?? selectedImageStyleId ?? selected.id} historyItem={creationHistoryItem?.kind === "create-image" ? creationHistoryItem : null} initialStyleId={selectedImageStyleId} onBack={backToStudioHome} /> : selected?.id === "create-video" ? <AssistantStudioVideo key={historyItem?.id ?? selected.id} historyItem={creationHistoryItem?.kind === "create-video" ? creationHistoryItem : null} onBack={backToStudioHome} /> : selected?.id === "edit-image" ? <AssistantStudioEdit key={historyItem?.id ?? selected.id} historyItem={creationHistoryItem?.kind === "edit-image" ? creationHistoryItem : null} onBack={backToStudioHome} /> : selected?.id === "chart" ? <AssistantStudioChart key={historyItem?.id ?? selected.id} historyId={chartHistoryId} onBack={backToStudioHome} /> : selected?.id === "infographic" ? <AssistantStudioInfographic key={historyItem?.id ?? selected.id} historyItem={creationHistoryItem?.kind === "infographic" ? creationHistoryItem : null} onBack={backToStudioHome} /> : selected?.id === "slide" ? <AssistantStudioSlideTool key={historyItem?.id ?? selected.id} initialDeckId={slideHistoryId} onBack={backToStudioHome} /> : selected?.id === "mindmap" ? <AssistantStudioMindmap key={historyItem?.id ?? selected.id} historyItem={creationHistoryItem?.kind === "mindmap" ? creationHistoryItem : null} onBack={backToStudioHome} /> : selected?.category === "Âm thanh" ? <AssistantStudioAudio key={historyItem?.id ?? selected.id} historyItem={audioHistoryItem} tool={selected.id as AudioTool} onBack={backToStudioHome} /> : selected ? <>
        <div className="mb-7"><AssistantStudioBreadcrumb title={selected.title} onBack={backToStudioHome} titleAsHeading={false} /></div>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(280px,380px)]">
          <section aria-labelledby="studio-tool-title">
            <div className="mb-6 flex items-center gap-4"><ToolArtwork tool={selected} className="w-28 aspect-[3/2] sm:w-40" /><div><p className="mb-1 text-xs font-medium text-primary">{selected.category}</p><div className="flex flex-wrap items-center gap-2"><h1 id="studio-tool-title" data-typography="page-title" className="text-balance text-lg font-semibold">{selected.title}</h1>{selected.comingSoon && <ComingSoonBadge />}</div><p className="mt-1 text-pretty text-sm text-on-surface-variant">{selected.description}</p></div></div>
            <form onSubmit={prepareDraft} className="space-y-5 rounded-xl border border-outline-variant bg-surface-container-lowest p-5 sm:p-6">
              <div><label htmlFor="studio-prompt" className="mb-2 block text-sm font-medium">{selected.promptLabel}</label><textarea id="studio-prompt" required rows={6} value={draft} onChange={event => { setDraft(event.target.value); setNotice(""); }} placeholder={selected.promptPlaceholder} className="w-full resize-y rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-3 text-sm text-on-surface placeholder:text-slate-400 dark:placeholder:text-on-surface-variant/55 focus:border-primary focus:outline-none" /></div>
              {selected.id === "edit-image" && <div><label htmlFor="studio-file" className="mb-2 block text-sm font-medium">Ảnh cần chỉnh sửa</label><input id="studio-file" type="file" accept="image/*" onChange={event => setFile(event.currentTarget.files?.[0] ?? null)} className="block w-full rounded-lg border border-outline-variant bg-surface-container-lowest p-3 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-surface-container-low file:px-3 file:py-2 file:text-on-surface focus:border-primary focus:outline-none" />{file && <p className="mt-2 text-xs text-on-surface-variant">Đã chọn: {file.name}</p>}</div>}
              <div className="flex flex-wrap items-center gap-3"><button type="submit" className={cn("inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary/90", focusClass)}>Chuẩn bị yêu cầu<ArrowUpRight className="size-4" aria-hidden="true" /></button><span className="text-xs text-on-surface-variant">Chưa kết nối dịch vụ AI</span></div>
              {notice && <p role="status" className="text-pretty rounded-lg border border-outline-variant bg-surface-container-low p-3 text-sm text-on-surface">{notice}</p>}
            </form>
          </section>
          <aside className="h-fit rounded-xl border border-outline-variant bg-surface-container-low p-5"><h2 className="text-balance text-sm font-semibold">Sẵn sàng kết nối AI</h2><p className="mt-2 text-pretty text-sm leading-6 text-on-surface-variant">Giao diện đã có chỗ nhập yêu cầu và chọn ảnh tham chiếu. Khi tích hợp dịch vụ, kết quả sẽ được hiển thị tại đây.</p><div className="mt-5 flex min-h-44 items-center justify-center rounded-lg border border-dashed border-outline bg-surface-container-lowest text-center text-sm text-on-surface-variant">Kết quả sẽ xuất hiện ở đây</div></aside>
        </div>
      </> : <>
        <header className="mb-9 text-left"><h1 aria-label="Chào mừng đến với iGen AI Studio" className="mx-0 flex max-w-full flex-wrap items-center gap-2 text-balance text-4xl! font-bold leading-tight! text-on-surface sm:text-5xl!"><span>Chào mừng đến với</span><span className={assistantStudioTitleAccentClass}>iGen AI Studio</span><AssistantStudioBrandMark className="size-8 shrink-0" /></h1></header>
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center"><label className="relative block min-w-0 sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" aria-hidden="true" /><span className="sr-only">Tìm công cụ AI Studio</span><input value={query} onChange={event => setQuery(event.target.value)} type="search" placeholder="Tìm kiếm công cụ" className="h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest pl-10 pr-3 text-sm text-on-surface placeholder:text-slate-400 dark:placeholder:text-on-surface-variant/55 focus:border-primary focus:outline-none" /></label><div role="group" aria-label="Lọc công cụ theo loại" className="flex flex-wrap gap-1">{categories.map(item => <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)} className={cn("min-h-9 rounded-lg px-3 text-sm text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface", category === item && "bg-primary/10 font-medium text-primary", focusClass)}>{item}</button>)}</div></div>
        {filtered.length === 0 ? <div className="rounded-xl border border-outline-variant bg-surface-container-low p-8 text-center"><p className="text-sm font-medium">{category === "Yêu thích" && !query.trim() ? "Chưa có công cụ yêu thích." : "Không tìm thấy công cụ phù hợp."}</p>{category !== "Tất cả" && <button type="button" onClick={() => { setQuery(""); setCategory("Tất cả"); }} className={cn("mt-3 rounded-lg px-3 py-2 text-sm font-medium text-primary hover:bg-primary/10", focusClass)}>Xem tất cả công cụ</button>}</div> : <>
        {category === "Yêu thích" && <section aria-labelledby="studio-favorites-heading" className="mb-10">
          <h2 id="studio-favorites-heading" className="mb-4 text-balance text-lg font-semibold">Yêu thích</h2>
          <div className="grid gap-3 xl:grid-cols-2">
            {filtered.map(tool => <StudioToolCard key={tool.id} tool={tool} isFavorite={favoriteIds.has(tool.id)} canUseMarketingTools={canUseMarketingTools} onOpen={openTool} onToggleFavorite={onToggleToolFavorite} />)}
          </div>
        </section>}
        {category === "Tất cả" && filteredFavorites.length > 0 && <section aria-labelledby="studio-favorites-heading" className="mb-10">
          <h2 id="studio-favorites-heading" className="mb-4 text-balance text-lg font-semibold">Yêu thích</h2>
          <div className="grid gap-3 xl:grid-cols-2">
            {filteredFavorites.map(tool => <StudioToolCard key={tool.id} tool={tool} isFavorite canUseMarketingTools={canUseMarketingTools} onOpen={openTool} onToggleFavorite={onToggleToolFavorite} />)}
          </div>
        </section>}
        {category !== "Yêu thích" && sectionOrder.map(section => {
          const sectionTools = filtered.filter(tool => tool.category === section);
          if (!sectionTools.length) return null;
          const sectionId = `studio-section-${sectionOrder.indexOf(section)}`;
          return <section key={section} aria-labelledby={sectionId} className="mb-10">
            <h2 id={sectionId} className="mb-4 text-balance text-lg font-semibold">{section}</h2>
            <div className="grid gap-3 xl:grid-cols-2">
              {sectionTools.map(tool => <StudioToolCard key={tool.id} tool={tool} isFavorite={favoriteIds.has(tool.id)} canUseMarketingTools={canUseMarketingTools} onOpen={openTool} onToggleFavorite={onToggleToolFavorite} />)}

            </div>
          </section>;
        })}
        {!query.trim() && (category === "Tất cả" || category === "Nội dung") && <AssistantStudioImageLibrary
          samples={allStyleSamples}
          favoriteIds={favoriteImageStyleIds}
          onToggleFavorite={toggleImageStyleFavorite}
          onSelect={sample => { pushStudioToolEntry("create-image"); setSelectedImageStyleId(sample.id); setSelectedId("create-image"); }}
          fullWidth
        />}
        </>}
      </>}
    </div>
  </section>;
}

function StudioToolCard({ tool, isFavorite, canUseMarketingTools, onOpen, onToggleFavorite }: { tool: StudioTool; isFavorite: boolean; canUseMarketingTools: boolean; onOpen: (tool: StudioTool) => void; onToggleFavorite: (toolId: string) => void; favoriteable?: boolean }) {
  const titleId = useId();
  const requiresAccess = Boolean(tool.requiresMarketingAccess && !canUseMarketingTools);
  const unavailable = Boolean(tool.comingSoon || requiresAccess);
  return <article className={cn("assistant-studio-card group relative min-w-0 rounded-xl", unavailable && "is-disabled")}>
    <button
      type="button"
      disabled={unavailable}
      title={requiresAccess ? "Cần bật phân hệ Marketing và có quyền quản lý Marketing để sử dụng." : undefined}
      onClick={() => onOpen(tool)}
      className={cn("flex min-h-full w-full min-w-0 cursor-pointer flex-col items-stretch gap-3 rounded-xl p-2.5 pr-12 text-left sm:flex-row sm:items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-60")}
    >
      <ToolArtwork tool={tool} className="aspect-[5/2] w-full shrink-0 sm:w-60" />
      <span className="min-w-0 flex-1">
        <span id={titleId} className="assistant-studio-card-title flex flex-wrap items-center gap-2 text-sm font-semibold text-on-surface">
          <span>{tool.title}</span>{tool.comingSoon ? <ComingSoonBadge /> : requiresAccess ? <MarketingAccessBadge /> : null}
          {isFavorite && <Star className="size-4 fill-tertiary text-tertiary" aria-hidden="true" />}
        </span>
        <span className="mt-1 block text-pretty text-xs leading-5 text-on-surface-variant">{tool.description}</span>
        <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-on-surface-variant">
          {tool.comingSoon ? "Sắp ra mắt" : requiresAccess ? "Bật quyền để sử dụng" : <>Khám phá <ArrowUpRight className="size-3.5" aria-hidden="true" /></>}
        </span>
      </span>
    </button>
    {tool.id !== igenCutShortcutTool.id && !unavailable && <button
      type="button"
      aria-label={isFavorite ? "Bỏ yêu thích" : "Thêm vào yêu thích"}
      aria-describedby={titleId}
      aria-pressed={isFavorite}
      title={isFavorite ? "Bỏ yêu thích" : "Thêm vào yêu thích"}
      onClick={() => onToggleFavorite(tool.id)}
      className={cn("assistant-studio-card-favorite absolute right-2 top-2 z-10 flex size-9 cursor-pointer items-center justify-center rounded-lg text-on-surface-variant opacity-0 hover:bg-surface-container-high focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface", isFavorite && "is-favorite opacity-100 text-tertiary")}
    ><Star className={cn("size-4", isFavorite && "fill-tertiary")} aria-hidden="true" /></button>}
  </article>;
}
