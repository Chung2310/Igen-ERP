import { AssistantQuotationRevision } from "./AssistantQuotationRevision";
import { AssistantEstimatePreview } from "./AssistantEstimatePreview";
import { flushSync } from "react-dom";
import { choiceReplyIntent, confirmsPreview, productTemplateReply } from "./assistant-choice-reply";
import { assistantRegenerationIndex, assistantRegenerationTarget, replaceAssistantAnswer } from "../../shared/assistant-regeneration";
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { animate, useReducedMotion } from "motion/react";
import { Scale, Brain, ChartNoAxesCombined, ChevronRight, FileAudio, FileImage, FileText, History, Image, Maximize2, MessageSquare, MessageSquarePlus, Mic, MicOff, Minimize2, Network, NotebookPen, Paperclip, Plus, Presentation, RefreshCw, Search, SendHorizontal, Settings2, Square, SquarePen, Star, Trash2, UserRound, Video, Volume2, VolumeX, WandSparkles, X, type LucideIcon } from "lucide-react";
import { GlobalSidebarSearch } from "./GlobalSidebarSearch";
import { assistantService, AssistantServiceError, type AssistantConversationCursor, type AssistantConversationSummary, type AssistantTurnInput } from "../../services/assistantService";
import { pollAssistantTurnStatus, runAssistantTurnWithRecovery } from "../../shared/assistant-turn-recovery";
import { readAssistantConversationAttachment, storeAssistantConversationAttachments } from "../../services/assistantConversationAttachments";
import { playAssistantSpeech, unlockAssistantSpeechPlayback, type AssistantSpeechPlayback } from "../../shared/assistant-speech-playback";
import { isAssistantConversationImageName, maxAssistantConversationImageBatchBytes, maxAssistantConversationImageCount, maxAssistantConversationImageFileBytes } from "../../shared/assistant-conversation-upload";
import { defaultAssistantSettings, type AssistantSettings, type AssistantTableAttachment } from "../../shared/assistant-workflow";
import { AssistantSettingsEditor } from "./AssistantSettingsEditor";
import { AssistantFileTypeIcon } from "./AssistantFileTypeIcon";
import { AssistantConversationAttachmentPreviews } from "./AssistantConversationAttachmentPreviews";
import { isAssistantVisualTool } from "../../shared/assistant-visual-tools";
import { AssistantWorkflowEditor } from "./AssistantWorkflowEditor";
import { AssistantMemoryManager } from "./AssistantMemoryManager";
import "./ChatbotWidget.css";
import type { AssistantReply, AssistantValue } from "../../shared/assistant-workflow";
import { formatAssistantTemporalValue } from "../../shared/assistant-date";
import { AssistantMissingInfoForm, AssistantWorkflowSelectionForm } from "./AssistantMissingInfoForm";
import { useAuth } from "../../context/AuthContext";
import { useBranchOptional } from "../../context/BranchContext";
import { getPosTerminalId } from "../../modules/retail/posTerminal";
import { AssistantActionProductTable, AssistantMessageContent } from "./AssistantMessageContent";
import { formatActionPreviewValues, stripMarkdownForPreview } from "./assistant-message-format";
import { AssistantGeneratedFiles } from "./AssistantGeneratedFiles";
import type { AssistantChatAttachmentReference, AssistantChatMessage, AssistantIllustration, AssistantSource } from "../../shared/assistant-document";
import { assistantSourceKind, safeAssistantHttpUrl } from "./assistant-link-utils";
import { AssistantSidebarIcon, type AssistantSidebarIconName } from "./AssistantSidebarIcon";
import { HrFilledSidebarToggleIcon } from "./HrFilledSidebarIcon";
import { AssistantTools } from "./AssistantTools";
import { AssistantAgents } from "./AssistantAgents";
import { AssistantProjectWorkspace } from "./AssistantProjectWorkspace";
import { AssistantProjectIcon } from "./AssistantProjectIcon";
import { moveAssistantConversationToProject, readAssistantProjects, saveAssistantProjects, type AssistantProject, type AssistantProjectConversation } from "./assistant-project-data";
import { AssistantNotebook } from "./AssistantNotebook";
import { AssistantMeetingNotes } from "./AssistantMeetingNotes";
import { AssistantHistoryTabs } from "./AssistantHistoryTabs";
import { AssistantStudioHistory } from "./AssistantStudioHistory";
import { AssistantPromptLibrary, AssistantPromptLibraryAction } from "./AssistantPromptLibrary";
import { assistantHistoryCategories, filterAssistantHistory, type AssistantHistoryCategory } from "./assistant-history";
import { cn } from "../../modules/student-management/lib/utils";
import { readAssistantTableFile } from "./assistant-table-file";
import { AssistantTrainingContentForm } from "./AssistantTrainingContentForm";
import { AssistantQuotationAcceptanceForm } from "./AssistantQuotationAcceptanceForm";
import { ConfirmDialog } from "./ConfirmDialog";
import { StyledSelect } from "./StyledSelect";
import { AiAssistantIcon } from "./HeaderShortcutIcons";
import { messageDateLabel, messageLocalDateKey, messageTimeLabel } from "./chatMessageTime";
import { startTwoWayVoice, type SpeechRecognitionInstance, type SpeechRecognitionConstructor } from "./assistant-two-way-voice";
import { extractSquareBracketPlaceholders, hasSquareBracketPlaceholders, renderPromptWithPlaceholderHighlights } from "./assistantPromptPlaceholder";
import { AssistantQuickHistoryDropdown } from "./AssistantQuickHistoryDropdown";
import { AssistantConversationActionsMenu } from "./AssistantConversationActionsMenu";
import { AssistantChatHeaderActions } from "./AssistantChatHeaderActions";
import { AssistantMessageActions, AssistantUserMessageActions } from "./AssistantMessageActions";
import { AssistantAnswerFeedback } from "./AssistantAnswerFeedback";

type SpeechWindow = Window & { SpeechRecognition?: SpeechRecognitionConstructor; webkitSpeechRecognition?: SpeechRecognitionConstructor };
type VoiceStatus = "off" | "manual" | "auto" | "waiting" | "command";

type Message = AssistantChatMessage;
type AssistantMode = "work" | "qa";
type AssistantConversationPreference = { favorite?: boolean; title?: string };
type AssistantConversationPreferences = Record<string, AssistantConversationPreference>;

function isSpreadsheetFileName(fileName: string) {
  return /\.(?:csv|xlsx|xls)$/i.test(fileName);
}

function isQuotationRequestText(value: string) {
  const normalized = value.toLocaleLowerCase("vi").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d")
    .replace(/[^a-z0-9]+/g, " ").trim();
  return /\b(?:bao gia|du toan)\b/.test(normalized);
}

function readAssistantConversationPreferences(key: string): AssistantConversationPreferences {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).flatMap(([id, preference]) => {
      if (!preference || typeof preference !== "object" || Array.isArray(preference)) return [];
      const item = preference as AssistantConversationPreference;
      return [[id, { ...(typeof item.favorite === "boolean" ? { favorite: item.favorite } : {}), ...(typeof item.title === "string" && item.title.trim() ? { title: item.title } : {}) }]];
    }));
  } catch { return {}; }
}
const ASSISTANT_REQUEST_ID_CONFLICT = "Mã yêu cầu đã được dùng cho nội dung khác.";
const assistantHeaderOptions = [{ value: "qa", label: "Hỏi đáp" }, { value: "work", label: "Thao tác" }];
const quotationQuickPrompts = ["Tạo báo giá cho khách hàng", "Tra cứu báo giá hoặc dự toán", "Thêm sản phẩm vào bảng giá"];
const assistantQuickPrompts: Record<AssistantMode, readonly string[]> = {
  qa: ["Giải thích AI tạo sinh hoạt động thế nào", "Tóm tắt các ý chính của một văn bản", "Lên kế hoạch học một kỹ năng mới"],
  work: ["Thêm nhân sự mới", "Tạo khách hàng mới", "Tạo một công việc mới"],
};

export function AssistantQuickPromptSuggestions({ mode, disabled, onSelect, quotationOnly = false }: { mode: AssistantMode; disabled: boolean; onSelect: (prompt: string) => void; quotationOnly?: boolean }) {
  return <div role="group" aria-label={mode === "qa" ? "Gợi ý câu hỏi" : "Gợi ý yêu cầu"} className="flex w-full min-w-0 flex-wrap justify-start gap-2">
    {(quotationOnly ? quotationQuickPrompts : assistantQuickPrompts[mode]).map(prompt => <button key={prompt} type="button" onClick={() => onSelect(prompt)} disabled={disabled} className={cn("min-h-8 min-w-0 max-w-full whitespace-normal break-words rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-left text-xs text-on-surface hover:border-primary hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-50", focusClass)}>{prompt}</button>)}
  </div>;
}

const chatFeatureActions = [
  { label: "Tạo hình ảnh", Icon: Image, from: "#3865d8", middle: "#398ce9", to: "#735be8", studioToolId: "create-image" },
  { label: "Tạo video", Icon: Video, from: "#df6043", middle: "#f28b4c", to: "#e6a454", studioToolId: "create-video" },
  { label: "Tạo infographic", Icon: FileImage, from: "#3773d6", middle: "#5192eb", to: "#6862d9", studioToolId: "infographic" },
  { label: "Tạo slide", Icon: Presentation, from: "#d69b2f", middle: "#f0bd47", to: "#e48935", studioToolId: "slide" },
  { label: "Tạo audio", Icon: Volume2, from: "#4864d5", middle: "#499ce4", to: "#744ce1", studioToolId: "speak" },
  { label: "Tạo biểu đồ", Icon: ChartNoAxesCombined, from: "#6349cd", middle: "#8d5be6", to: "#ba6ce5", studioToolId: "chart" },
  { label: "Notebook", Icon: NotebookPen, from: "#398cd6", middle: "#5ba3e4", to: "#7757d8", view: "notebook", featured: true },
  { label: "Ghi chép cuộc họp", Icon: FileText, from: "#e26b47", middle: "#f18c52", to: "#e5a657", view: "meeting", featured: true },
  { label: "Tạo mindmap", Icon: WandSparkles, from: "#d4743c", middle: "#e79545", to: "#cb563e", studioToolId: "mindmap" },
] as const;

type ChatFeatureAction = (typeof chatFeatureActions)[number];

function AssistantNewChatIcon() {
  return <SquarePen className="size-[17px] shrink-0" strokeWidth={1.85} aria-hidden="true" focusable="false" />;
}

function AssistantGradientIcon({ Icon, from, middle, to, className = "size-5" }: { Icon: LucideIcon; from: string; middle: string; to: string; className?: string }) {
  const gradientId = useId().replace(/:/g, "");
  return <Icon className={cn(className, "shrink-0")} strokeWidth={2} stroke={`url(#${gradientId})`} aria-hidden="true">
    <defs><linearGradient id={gradientId} x1="0" y1="0" x2="24" y2="0" gradientUnits="userSpaceOnUse"><stop stopColor={from} /><stop offset="55%" stopColor={middle} /><stop offset="100%" stopColor={to} /></linearGradient></defs>
  </Icon>;
}

const welcomeMessage: Message = {
  role: "assistant",
  content: "Chào bạn! Mình là trợ lý AI của iGen ERP. Mình có thể trả lời câu hỏi thông thường và hỗ trợ tra cứu, tạo hoặc cập nhật dữ liệu. Với thao tác dữ liệu, mình sẽ hỏi thêm nếu thiếu thông tin và xin bạn xác nhận trước khi thay đổi.",
};
const qaWelcomeMessage: Message = {
  role: "assistant",
  content: "Chào bạn! Bạn có thể hỏi kiến thức, nhờ viết, tóm tắt, tạo file Excel, Word hoặc PDF và yêu cầu chỉnh sửa tiếp. Nội dung ở đây không truy cập hay thay đổi dữ liệu trong iGen ERP.",
};
const quotationWelcomeMessage: Message = {
  role: "assistant",
  content: "Chào bạn! Mình là trợ lý riêng của phân hệ Báo giá. Mình hỗ trợ báo giá khách hàng, dự toán, bảng giá, ngân sách, mẫu tài liệu, hợp đồng và nghiệm thu. Với thao tác thay đổi dữ liệu, mình sẽ hỏi thêm nếu thiếu thông tin và xin bạn xác nhận trước khi thực hiện.",
};
const focusClass = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

function AssistantResearchSources({ sources }: { sources?: AssistantSource[] }) {
  const seen = new Set<string>();
  const safeSources = (sources || []).slice(0, 16).flatMap(source => {
    const safeUrl = safeAssistantHttpUrl(source.url);
    if (!safeUrl || seen.has(safeUrl)) return [];
    seen.add(safeUrl);
    const url = new URL(safeUrl);
    return [{ title: source.title?.trim() || url.hostname, url: safeUrl, kind: assistantSourceKind(safeUrl) }];
  });
  if (!safeSources.length) return null;
  return <section aria-label="Nguồn tham khảo" className="mt-3 space-y-2 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-sm">
    <h3 className="text-balance font-semibold text-on-surface">Nguồn tham khảo</h3>
    <ol className="list-decimal space-y-1.5 pl-5 text-pretty text-on-surface-variant">
      {safeSources.map((source, index) => <li key={`${source.url}-${index}`} className="break-words">
        <a href={source.url} target="_blank" rel="noopener noreferrer" className={cn("text-primary underline underline-offset-2 hover:text-on-surface", focusClass)}>
          <span className="mr-1 font-medium text-on-surface-variant">{source.kind === "image" ? "Ảnh" : source.kind === "document" ? "Tài liệu" : "Trang web"}:</span>
          {source.title}
          <span className="sr-only"> (mở tab mới)</span>
        </a>
      </li>)}
    </ol>
  </section>;
}

function commandAfterWakeWord(text: string): string | null {
  const match = /\b(?:hey|hei)[,\s]+(?:i\s*gen|ai\s*gen)\b[,:.!?]?\s*/i.exec(text);
  return match ? text.slice(match.index + match[0].length).trim() : null;
}
function voiceContextError(): string {
  const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname);
  return window.isSecureContext === false && !loopback
    ? "Trình duyệt chỉ cho dùng micro trên HTTPS hoặc localhost. Hãy mở ứng dụng bằng địa chỉ HTTPS rồi thử lại."
    : "";
}
type LauncherPosition = { x: number; y: number };

function RevealingAssistantMessage({ content, allowedLinkUrls, illustrations, requestId, onComplete, onProgress }: { content: string; allowedLinkUrls?: readonly string[]; illustrations?: AssistantIllustration[]; requestId: string; onComplete: (requestId: string) => void; onProgress: () => void }) {
  const reduceMotion = useReducedMotion();
  const [visibleCharacters, setVisibleCharacters] = useState(0);

  useEffect(() => {
    const length = Array.from(content).length;
    if (length === 0) {
      onComplete(requestId);
      return;
    }
    // Keep the requested typing effect even when reduced motion is enabled;
    // use a shorter cadence in that mode while still revealing each character.
    const charactersPerSecond = reduceMotion ? 48 : 32;
    const playback = animate(0, length, {
      duration: Math.min(12, Math.max(0.4, length / charactersPerSecond)),
      ease: "linear",
      onUpdate: value => {
        const next = Math.min(length, Math.floor(value));
        setVisibleCharacters(previous => previous === next ? previous : next);
        onProgress();
      },
      onComplete: () => {
        setVisibleCharacters(length);
        onComplete(requestId);
      },
    });
    return () => playback.stop();
  }, [content, onComplete, onProgress, reduceMotion, requestId]);

  return <>
    <span className="sr-only">{content}</span>
    <div aria-hidden="true" className="assistant-message-reveal"><AssistantMessageContent content={content} visibleCharacters={visibleCharacters} allowedLinkUrls={allowedLinkUrls} illustrations={illustrations} /></div>
  </>;
}
function AssistantRailIcon({ name, active = false }: { name: AssistantSidebarIconName; active?: boolean }) {
  return <span className="assistant-side-icon" aria-hidden="true"><AssistantSidebarIcon name={name} active={active} /></span>;
}

function AssistantSidebarToggleIcon({ collapsed }: { collapsed: boolean }) {
  return <HrFilledSidebarToggleIcon collapsed={collapsed} />;
}

function AssistantHeaderAvatar() {
  return <img src="/assistant-igen-head.webp" alt="" aria-hidden="true" draggable={false} className="block size-8 shrink-0 object-contain" />;
}

function AssistantVerifiedBadge() {
  return <svg viewBox="0 0 20 20" className="size-4.5 shrink-0" aria-hidden="true" focusable="false">
    <path d="M10 1.1 12.1 2.3 14.5 2.1 15.8 4.2 18 5.4 17.8 7.8 19 10 17.8 12.2 18 14.6 15.8 15.8 14.5 17.9 12.1 17.7 10 18.9 7.9 17.7 5.5 17.9 4.2 15.8 2 14.6 2.2 12.2 1 10 2.2 7.8 2 5.4 4.2 4.2 5.5 2.1 7.9 2.3Z" fill="var(--color-primary)" />
    <path d="m6 10 2.6 2.6L14 7.3" fill="none" stroke="var(--color-on-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

function AssistantLiveVoiceIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-5" aria-hidden="true" focusable="false">
    <path d="M4 10v4M7.2 7.5v9M10.4 5v14M13.6 8v8M16.8 6.5v11M20 10v4" />
  </svg>;
}

type AssistantComposerPlaceholderIconName = "attachment" | "parallel-chat" | "deep-research";

function AssistantComposerPlaceholderIcon({ name }: { name: AssistantComposerPlaceholderIconName }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-5" aria-hidden="true" focusable="false">
    {name === "attachment" ? <path d="m8.1 12.4 5.8-5.8a3 3 0 0 1 4.2 4.2l-7.2 7.2a5 5 0 0 1-7.1-7.1l7.3-7.3a6.5 6.5 0 0 1 9.2 9.2l-6.3 6.3" /> : null}
    {name === "parallel-chat" ? <>
      <path d="M3.5 5.5A2 2 0 0 1 5.5 3.5h5A2 2 0 0 1 12.5 5.5v5a2 2 0 0 1-2 2H7l-3.5 2v-2.5a2 2 0 0 1 0-1.5Z" />
      <path d="M11.5 9.5h7a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-3.5l-3.5 2v-2.5a2 2 0 0 1 0-1.5Z" />
    </> : null}
    {name === "deep-research" ? <>
      <circle cx="10.25" cy="10.25" r="5.75" />
      <path d="m14.5 14.5 5.25 5.25M10.25 7.5v5.5m-2.75-2.75H13" />
      <path d="m18.5 2.75.7 2.05 2.05.7-2.05.7-.7 2.05-.7-2.05-2.05-.7 2.05-.7.7-2.05Z" />
    </> : null}
  </svg>;
}
function clampLauncherPosition(position: LauncherPosition, size = 56): LauncherPosition {
  const margin = 8;
  return {
    x: Math.max(margin, Math.min(position.x, window.innerWidth - size - margin)),
    y: Math.max(margin, Math.min(position.y, window.innerHeight - size - margin)),
  };
}

function readLauncherPosition(key: string): LauncherPosition | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) || "null");
    if (saved && typeof saved === "object" && "x" in saved && "y" in saved
      && typeof saved.x === "number" && typeof saved.y === "number"
      && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      return clampLauncherPosition({ x: saved.x, y: saved.y });
    }
  } catch { /* Keep the default corner when storage is unavailable. */ }
  return null;
}

function readHistory(key: string, welcome = welcomeMessage): Message[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) || "null");
    if (Array.isArray(saved) && saved.length && saved.every((message) =>
      message && ["user", "assistant"].includes(message.role) && typeof message.content === "string")) {
      return saved;
    }
  } catch { /* Storage may be unavailable; chat still works for this session. */ }
  return [welcome];
}

function editableAssistantMessageContent(content: string, references: AssistantChatAttachmentReference[] = []) {
  const lines = content.split("\n");
  let hadAttachmentLabel = false;
  while (lines.length && /^(?:📎 |Đã đính kèm )/u.test(lines[lines.length - 1].trim())) {
    lines.pop();
    hadAttachmentLabel = true;
  }
  const editableContent = lines.join("\n").trimEnd();
  const generatedAttachmentPrompt = references.some(reference => editableContent.trim() === `Đính kèm ${reference.fileName}`);
  return { content: generatedAttachmentPrompt ? "" : editableContent, hadAttachmentLabel };
}

function storedAssistantMode(scope: string): AssistantMode {
  try { return localStorage.getItem(`igen_erp_chatbot_mode:${scope}`) === "work" ? "work" : "qa"; }
  catch { return "qa"; }
}

function formatConversationTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(date);
}

export function ChatbotWidget({ storageScope, mode = "popup", headerPanel = false, openRequest = 0, quotationOnly = false }: { storageScope: string; mode?: "popup" | "standalone"; headerPanel?: boolean; openRequest?: number; quotationOnly?: boolean }) {
  const { userProfile } = useAuth();
  const branch = useBranchOptional();
  const scope = `${storageScope}:${branch?.activeBranchId || "company"}`;
  const branchId = branch?.activeBranchId || "";
  const deviceId = userProfile?.companyCode && branchId ? getPosTerminalId(userProfile.companyCode, branchId) : undefined;
  return <ChatbotModeShell key={`${scope}:${mode}`} storageScope={scope} launcherStorageScope={storageScope} branchId={branchId} deviceId={deviceId} creatorName={userProfile?.displayName} mode={mode} headerPanel={headerPanel} openRequest={openRequest}
    quotationOnly={quotationOnly} />;
}

function ChatbotModeShell({ storageScope, launcherStorageScope, branchId, deviceId, creatorName, mode, headerPanel, openRequest, quotationOnly }: { storageScope: string; launcherStorageScope: string; branchId: string; deviceId?: string; creatorName?: string; mode: "popup" | "standalone"; headerPanel: boolean; openRequest: number; quotationOnly: boolean }) {
  const [assistantMode, setAssistantMode] = useState<AssistantMode>(() => quotationOnly ? "work" : storedAssistantMode(storageScope));
  const [initialConversationId, setInitialConversationId] = useState<string | null>(null);
  const setAssistantModeAndConversation = (nextMode: AssistantMode, conversationId?: string) => {
    const scopedMode = quotationOnly ? "work" : nextMode;
    setAssistantMode(scopedMode);
    setInitialConversationId(conversationId || null);
    try { localStorage.setItem(`igen_erp_chatbot_mode:${storageScope}`, scopedMode); } catch { /* Keep this preference in memory. */ }
  };
  return <ChatbotSession
    key={`${storageScope}:${mode}`}
    storageScope={storageScope}
    launcherStorageScope={launcherStorageScope}
    branchId={branchId}
    deviceId={deviceId}
    creatorName={creatorName}
    mode={mode}
    headerPanel={headerPanel}
    openRequest={openRequest}
    quotationOnly={quotationOnly}
    assistantMode={assistantMode}
    initialConversationId={initialConversationId}
    onAssistantModeChange={setAssistantModeAndConversation}
  />;
}

function storedConversation(key: string): string {
  try { const saved = localStorage.getItem(key); if (saved && /^[a-f\d-]{36}$/i.test(saved)) return saved; } catch { /* Use this session. */ }
  const id = crypto.randomUUID();
  try { localStorage.setItem(key, id); } catch { /* Use this session. */ }
  return id;
}

function ChatbotSession({ storageScope, launcherStorageScope, branchId, deviceId, creatorName, mode, headerPanel, openRequest, quotationOnly, assistantMode, initialConversationId, onAssistantModeChange }: { storageScope: string; launcherStorageScope: string; branchId: string; deviceId?: string; creatorName?: string; mode: "popup" | "standalone"; headerPanel: boolean; openRequest: number; quotationOnly: boolean; assistantMode: AssistantMode; initialConversationId: string | null; onAssistantModeChange: (mode: AssistantMode, conversationId?: string) => void }) {
  const { userProfile, isModuleEnabled, hasPermission } = useAuth();
  const canUseVisualTools = userProfile?.canUseAssistantVisualTools === true;
  const canPersonalize = userProfile?.canPersonalizeAssistant === true;
  const greetingName = userProfile?.displayName || "bạn";
  const isStandaloneChatHome = mode === "standalone" && assistantMode === "qa";
  const chatGreeting = `Chào ${greetingName}, tôi có thể giúp gì cho bạn?`;
  const workGreeting = `Xin chào ${greetingName}, ${quotationOnly ? "mình có thể hỗ trợ gì về Báo giá?" : "iGen AI có thể giúp gì cho bạn?"}`;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const launcherStorageKey = `igen_erp_chatbot_launcher_position:${launcherStorageScope}`;
  const launcherRef = useRef<HTMLButtonElement>(null);
  const [launcherPosition, setLauncherPosition] = useState<LauncherPosition | null>(() => mode === "popup" ? readLauncherPosition(launcherStorageKey) : null);
  const launcherPositionRef = useRef(launcherPosition);
  const launcherDragRef = useRef<{ pointerId: number; startX: number; startY: number; left: number; top: number; moved: boolean } | null>(null);
  const suppressLauncherClickRef = useRef(false);
  useEffect(() => {
    if (mode !== "popup") return;
    const keepLauncherInViewport = () => {
      if (!launcherPositionRef.current) return;
      const position = clampLauncherPosition(launcherPositionRef.current, launcherRef.current?.offsetWidth || 56);
      launcherPositionRef.current = position;
      setLauncherPosition(position);
    };
    window.addEventListener("resize", keepLauncherInViewport);
    return () => window.removeEventListener("resize", keepLauncherInViewport);
  }, [mode]);
  const moveLauncher = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = launcherDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    event.preventDefault();
    const position = clampLauncherPosition({ x: drag.left + dx, y: drag.top + dy }, event.currentTarget.offsetWidth);
    launcherPositionRef.current = position;
    setLauncherPosition(position);
  };
  const finishLauncherDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = launcherDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    launcherDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!drag.moved) return;
    suppressLauncherClickRef.current = true;
    window.setTimeout(() => { suppressLauncherClickRef.current = false; }, 0);
    try { localStorage.setItem(launcherStorageKey, JSON.stringify(launcherPositionRef.current)); } catch { /* Dragging still works for this session. */ }
  };
  const storageBaseKey = `igen_erp_chatbot_history:${storageScope}`;
  const conversationPreferencesKey = `${storageBaseKey}:conversation-preferences`;
  const [conversationPreferences, setConversationPreferences] = useState<AssistantConversationPreferences>(() => readAssistantConversationPreferences(conversationPreferencesKey));
  const conversationPreferencesRef = useRef(conversationPreferences);
  const projectsKey = `igen_ai_assistant_projects:${storageScope}`;
  const [storedProjects, setProjectsState] = useState<AssistantProject[]>(() => readAssistantProjects(projectsKey));
  const projects = canPersonalize ? storedProjects : [];
  const projectsRef = useRef(storedProjects);
  const projectSaveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const projectSaveFailedRef = useRef(false);
  const [projectsReady, setProjectsReady] = useState(false);
  const [projectsError, setProjectsError] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [projectCreateRequest, setProjectCreateRequest] = useState(0);
  const setProjects = (next: AssistantProject[] | ((current: AssistantProject[]) => AssistantProject[])) => {
    if (!canPersonalize) return;
    const updated = typeof next === "function" ? next(projectsRef.current) : next;
    projectsRef.current = updated;
    setProjectsState(updated);
    saveAssistantProjects(projectsKey, updated);
    try { localStorage.setItem(`${projectsKey}:pendingSync`, "1"); } catch { /* The current session remains usable. */ }
    setProjectsError("");
    projectSaveFailedRef.current = false;
    projectSaveQueueRef.current = projectSaveQueueRef.current.catch(() => undefined).then(async () => {
      await assistantService.saveProjects(updated, branchId);
      if (projectsRef.current === updated) {
        projectSaveFailedRef.current = false;
        setProjectsError("");
        try { localStorage.removeItem(`${projectsKey}:pendingSync`); } catch { /* Keep the current session usable. */ }
      }
    }).catch(() => {
      projectSaveFailedRef.current = true;
      setProjectsError("Chưa đồng bộ được dự án. Hãy kiểm tra kết nối và thử lại.");
    });
  };
  const updateConversationPreference = (conversationId: string, change: AssistantConversationPreference | null) => {
    const current = conversationPreferencesRef.current;
    const next = { ...current };
    if (change) next[conversationId] = { ...current[conversationId], ...change };
    else delete next[conversationId];
    conversationPreferencesRef.current = next;
    setConversationPreferences(next);
    try { localStorage.setItem(conversationPreferencesKey, JSON.stringify(next)); } catch { /* Preferences stay available in memory. */ }
  };
  useEffect(() => {
    if (!canPersonalize || mode !== "standalone") return;
    let cancelled = false;
    void assistantService.projects(branchId).then(async remote => {
      if (cancelled) return;
      const pendingSync = (() => { try { return localStorage.getItem(`${projectsKey}:pendingSync`) === "1"; } catch { return false; } })();
      const initial = pendingSync || !remote.length ? projectsRef.current : remote;
      projectsRef.current = initial;
      setProjectsState(initial);
      saveAssistantProjects(projectsKey, initial);
      if (pendingSync || (!remote.length && initial.length)) {
        await assistantService.saveProjects(initial, branchId);
        try { localStorage.removeItem(`${projectsKey}:pendingSync`); } catch { /* Keep the current session usable. */ }
      }
      if (!cancelled) { setProjectsError(""); setProjectsReady(true); }
    }).catch(() => { if (!cancelled) { setProjectsError("Không tải được dự án từ máy chủ. Các thay đổi mới chỉ được lưu trên thiết bị này."); setProjectsReady(true); } });
    return () => { cancelled = true; };
  }, [projectsKey, branchId, mode, canPersonalize]);
  const [pendingProjectOpen, setPendingProjectOpen] = useState<{ conversationId: string; mode: AssistantMode } | null>(null);
  const [pendingProjectPrompt, setPendingProjectPrompt] = useState<{ conversationId: string; text: string } | null>(null);
  const storageKey = assistantMode === "work" ? storageBaseKey : `${storageBaseKey}:qa`;
  const conversationKey = `${storageKey}:conversation`;
  const requestKey = `${storageKey}:request`;
  const draftKey = `${storageKey}:draft`;
  const activeWelcomeMessage = quotationOnly ? quotationWelcomeMessage : assistantMode === "qa" ? qaWelcomeMessage : welcomeMessage;
  const promptPlaceholder = quotationOnly ? "Bạn muốn tra cứu hoặc thao tác gì trong Báo giá?" : assistantMode === "work" ? "Bạn muốn thực hiện việc gì?" : "Hãy hỏi tôi điều gì đó?";
  const [conversationId, setConversationId] = useState(() => initialConversationId || storedConversation(conversationKey));
  const [settings, setSettings] = useState<AssistantSettings>(defaultAssistantSettings);
  const [settingsReady, setSettingsReady] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [settingsRetry, setSettingsRetry] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [configView, setConfigView] = useState<"settings" | "memory" | "workflow">("settings");
  const [isSettingsDialogOpen, setIsSettingsDialogOpen] = useState(false);
  const settingsDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    setSettingsError("");
    setSettingsReady(false);
    void assistantService.settings(controller.signal).then(value => {
      if (!controller.signal.aborted) { setSettings(value); setFullscreen(value.windowMode === "fullscreen"); setSettingsReady(true); }
    }).catch(cause => { if (!controller.signal.aborted) setSettingsError((cause as Error).message); });
    return () => controller.abort();
  }, [settingsRetry, canPersonalize]);
  const [password, setPassword] = useState("");
  const [view, setView] = useState<"chat" | "history" | "notebook" | "meeting" | "projects" | "tools" | "agents">("chat");
  const [mountedViews, setMountedViews] = useState({ notebook: false, meeting: false, projects: false, tools: false, agents: false });
  const [promptLibraryOpen, setPromptLibraryOpen] = useState(false);
  useEffect(() => {
    if (!canPersonalize) {
      setConfigView("settings");
      setPromptLibraryOpen(false);
    }
  }, [canPersonalize]);
  const [deepResearchEnabled, setDeepResearchEnabled] = useState(false);
  const [legalConversation, setLegalConversation] = useState<string | null>(null);
  const canAskLegal = assistantMode === "qa" && !quotationOnly && Boolean(isModuleEnabled?.("legal-reference") && hasPermission?.("legal-reference:read"));
  const legalMode = canAskLegal && legalConversation === conversationId;
  const [isViewingHistory, setIsViewingHistory] = useState(Boolean(initialConversationId));
  const [conversations, setConversations] = useState<AssistantConversationSummary[]>([]);
  const [historyCursor, setHistoryCursor] = useState<AssistantConversationCursor | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyReload, setHistoryReload] = useState(0);
  const [historySearchQuery, setHistorySearchQuery] = useState("");
  const historyScopeRef = useRef({ branchId, query: "" });
  const [historyCategory, setHistoryCategory] = useState<AssistantHistoryCategory>(assistantMode);
  const [pendingConversationDelete, setPendingConversationDelete] = useState<AssistantConversationSummary | null>(null);
  const [deletingConversationId, setDeletingConversationId] = useState<string | null>(null);
  const [lastReply, setLastReply] = useState<AssistantReply | null>(null);
  const [selectedReferences, setSelectedReferences] = useState<Record<string, string[]>>({});
  const [referenceSearches, setReferenceSearches] = useState<Record<string, string>>({});
  const [referenceSelectionError, setReferenceSelectionError] = useState("");
  const [synced, setSynced] = useState(false);
  const retryRef = useRef<AssistantTurnInput | null>(null);
  const [turnStatusPending, setTurnStatusPending] = useState<"processing" | "unknown" | null>(null);
  const [isOpen, setIsOpen] = useState(mode === "standalone");
  useEffect(() => {
    if (!headerPanel || mode !== "popup" || openRequest < 1) return;
    const panel = document.getElementById("erp-chatbot-panel");
    if (panel && !panel.matches(":popover-open")) panel.showPopover();
  }, [headerPanel, mode, openRequest]);
  const [input, setInputState] = useState(() => {
    try { return localStorage.getItem(draftKey) || ""; } catch { return ""; }
  });
  const setInput: React.Dispatch<React.SetStateAction<string>> = nextValue => setInputState(current => {
    const next = typeof nextValue === "function" ? nextValue(current) : nextValue;
    try { if (next) localStorage.setItem(draftKey, next); else localStorage.removeItem(draftKey); } catch { /* Keep the draft in memory. */ }
    return next;
  });
  const [templateFields, setTemplateFields] = useState<string[]>([]);
  useEffect(() => {
    if (!input || !canPersonalize) setTemplateFields(current => current.length ? [] : current);
  }, [input, canPersonalize]);
  const usePromptTemplate = (prompt: string) => {
    if (!canPersonalize) return;
    setTemplateFields(extractSquareBracketPlaceholders(prompt));
    setInput(prompt);
    setPromptLibraryOpen(false);
  };
  const [attachment, setAttachment] = useState<AssistantTableAttachment | null>(null);
  const [tableOriginalFile, setTableOriginalFile] = useState<File | null>(null);
  const [attachmentSubmitted, setAttachmentSubmitted] = useState(false);
  const [fileAttachment, setFileAttachment] = useState<File | null>(null);
  const [imageAttachments, setImageAttachments] = useState<File[]>([]);
  const attachmentFilesRef = useRef(new Map<string, File>());
  const attachmentPreparationRef = useRef(false);
  const [imageAttachmentPreviews, setImageAttachmentPreviews] = useState<Array<{ file: File; url: string }>>([]);
  const [attachmentPreview, setAttachmentPreview] = useState<{ file: File; url: string } | null>(null);
  const [attachmentError, setAttachmentError] = useState("");
  const [recoverableAttachmentError, setRecoverableAttachmentError] = useState(false);
  const [isReadingAttachment, setIsReadingAttachment] = useState(false);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const attachmentButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const createObjectUrl = URL.createObjectURL;
    const revokeObjectUrl = URL.revokeObjectURL;
    if (typeof createObjectUrl !== "function" || typeof revokeObjectUrl !== "function") return;
    const previews = imageAttachments.map(file => ({ file, url: createObjectUrl.call(URL, file) }));
    setImageAttachmentPreviews(previews);
    return () => previews.forEach(preview => revokeObjectUrl.call(URL, preview.url));
  }, [imageAttachments]);
  useEffect(() => {
    if (!fileAttachment || !/\.(?:png|jpe?g|webp|mp4|mov|webm|m4v)$/i.test(fileAttachment.name)) {
      setAttachmentPreview(null);
      return;
    }
    const createObjectUrl = URL.createObjectURL;
    const revokeObjectUrl = URL.revokeObjectURL;
    if (typeof createObjectUrl !== "function" || typeof revokeObjectUrl !== "function") return;
    const previewUrl = createObjectUrl.call(URL, fileAttachment);
    setAttachmentPreview({ file: fileAttachment, url: previewUrl });
    return () => revokeObjectUrl.call(URL, previewUrl);
  }, [fileAttachment]);
  const [isListening, setIsListening] = useState(false);
  const [twoWayVoiceEnabled, setTwoWayVoiceEnabled] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [spokenReplyText, setSpokenReplyText] = useState("");
  const [spokenWordCount, setSpokenWordCount] = useState(0);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceInputFocused, setVoiceInputFocused] = useState(false);
  const voiceExitButtonRef = useRef<HTMLButtonElement>(null);
  const restoreVoiceFocusRef = useRef(false);
  const [twoWayRestartVersion, setTwoWayRestartVersion] = useState(0);
  const twoWayVoiceRef = useRef(false);
  const voiceBlockedRef = useRef(false);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>("off");
  const [voiceError, setVoiceError] = useState("");
  const [pendingVoiceCommand, setPendingVoiceCommand] = useState("");
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const speechBaseRef = useRef("");
  const voiceStatusRef = useRef<VoiceStatus>("off");
  const commandTextRef = useRef("");
  const commandResultIndexRef = useRef<number | null>(null);
  const voiceSilenceTimerRef = useRef<number | null>(null);
  const recognizedVoiceHandlerRef = useRef<(text: string) => void>(() => undefined);
  const [wakeRestartVersion, setWakeRestartVersion] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const speechAudioRef = useRef<AssistantSpeechPlayback | null>(null);
  const speechRequestRef = useRef<AbortController | null>(null);
  const speechRunIdRef = useRef(0);
  const speechFinishedAtRef = useRef(0);
  useEffect(() => {
    const dialog = settingsDialogRef.current;
    if (!dialog) return;
    if (isSettingsDialogOpen && !dialog.open) dialog.showModal();
    else if (!isSettingsDialogOpen && dialog.open) dialog.close();
  }, [isSettingsDialogOpen]);
  const closeSpeech = useCallback(() => {
    twoWayVoiceRef.current = false;
    setTwoWayVoiceEnabled(false);
    if (voiceSilenceTimerRef.current !== null) window.clearTimeout(voiceSilenceTimerRef.current);
    voiceSilenceTimerRef.current = null;
    voiceStatusRef.current = "off";
    commandTextRef.current = "";
    commandResultIndexRef.current = null;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) recognition.abort();
    setIsListening(false);
    setVoiceStatus("off");
    setPendingVoiceCommand("");
    setWakeRestartVersion(value => value + 1);
  }, []);
  const stopReplySpeech = useCallback(() => {
    if (speechAudioRef.current || speechRequestRef.current) speechFinishedAtRef.current = Date.now();
    speechRunIdRef.current += 1;
    speechRequestRef.current?.abort();
    speechRequestRef.current = null;
    speechAudioRef.current?.stop();
    speechAudioRef.current = null;
    setIsSpeaking(false);
  }, []);
  const speakReply = useCallback(async (text: string) => {
    if (!settings.speakReplies && !twoWayVoiceRef.current) return;
    stopReplySpeech();
    if (twoWayVoiceRef.current) { setSpokenReplyText(text); setSpokenWordCount(0); }
    const runId = speechRunIdRef.current;
    const controller = new AbortController();
    speechRequestRef.current = controller;
    setSpeechError("");
    setIsSpeaking(true);
    const finish = () => {
      if (runId !== speechRunIdRef.current) return;
      speechRequestRef.current = null;
      speechAudioRef.current = null;
      speechFinishedAtRef.current = Date.now();
      setIsSpeaking(false);
      if (twoWayVoiceRef.current) setTwoWayRestartVersion(value => value + 1);
    };
    try {
      const audioBlob = await assistantService.speech(text, controller.signal, settings.speechVoice);
      if (controller.signal.aborted || runId !== speechRunIdRef.current) return;
      const words = text.trim().split(/\s+/);
      let finished = false;
      const playback = await playAssistantSpeech(audioBlob, {
        signal: controller.signal,
        onTimeUpdate: (currentTime, duration) => {
          if (!twoWayVoiceRef.current || !Number.isFinite(duration) || duration <= 0) return;
          setSpokenWordCount(Math.min(words.length, Math.floor((currentTime / duration) * words.length)));
        },
        onEnded: () => {
          if (twoWayVoiceRef.current) setSpokenWordCount(words.length);
          finished = true;
          finish();
        },
      });
      if (controller.signal.aborted || runId !== speechRunIdRef.current || finished) playback.stop();
      else speechAudioRef.current = playback;
    } catch (cause) {
      if (!controller.signal.aborted && runId === speechRunIdRef.current) {
        finish();
        const error = cause as Error;
        setSpeechError(error.name === "NotAllowedError"
          ? "Trình duyệt đang chặn phát âm thanh tự động. Hãy cho phép trang này phát âm thanh rồi thử lại."
          : error.name === "NotSupportedError"
            ? "Thiết bị này không hỗ trợ phát tệp âm thanh MP3."
            : error.message || "Không thể đọc câu trả lời thành tiếng.");
      }
    }
  }, [settings.speakReplies, settings.speechVoice, stopReplySpeech]);
  const applySettings = (value: AssistantSettings) => {
    if (value.wakeWordEnabled !== settings.wakeWordEnabled) voiceBlockedRef.current = false;
    setSettings(value);
    setFullscreen(value.windowMode === "fullscreen");
    if (!value.speakReplies) { stopReplySpeech(); setSpeechError(""); }
  };
  const [messages, setMessages] = useState<Message[]>(() => readHistory(storageKey, activeWelcomeMessage));
  const [revealingReply, setRevealingReply] = useState<{ requestId: string; content: string } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const historyBannerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (twoWayVoiceEnabled) voiceExitButtonRef.current?.focus({ preventScroll: true });
    else if (restoreVoiceFocusRef.current) {
      restoreVoiceFocusRef.current = false;
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [twoWayVoiceEnabled]);
  const inputHighlightRef = useRef<HTMLDivElement>(null);
  const resumeFocusRef = useRef(false);
  const requestRef = useRef<AbortController | null>(null);
  const previousAssistantModeRef = useRef(assistantMode);
  const activeContextRef = useRef({ assistantMode, conversationId, view });
  const pendingTurnErrorsRef = useRef(new Map<string, string>());
  activeContextRef.current = { assistantMode, conversationId, view };
  const isWelcomeScreen = !isViewingHistory && messages.length === 1 && messages[0].role === "assistant" && messages[0].content === activeWelcomeMessage.content;

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const keepWelcomeComposerSize = isStandaloneChatHome && isWelcomeScreen;
    const compactComposer = (headerPanel && !fullscreen) || (mode === "standalone" && (!isWelcomeScreen || !isStandaloneChatHome));
    const maxHeight = keepWelcomeComposerSize ? 72 : compactComposer ? 40 : 120;
    const minHeight = keepWelcomeComposerSize ? 72 : headerPanel && !fullscreen ? 36 : compactComposer ? 40 : 38;
    const nextHeight = Math.max(minHeight, Math.min(el.scrollHeight, maxHeight));
    el.style.height = `${nextHeight}px`;
    if (inputHighlightRef.current) {
      inputHighlightRef.current.style.height = `${nextHeight}px`;
    }
  }, [input, isStandaloneChatHome, isWelcomeScreen, mode, headerPanel, fullscreen]);

  useEffect(() => () => {
    twoWayVoiceRef.current = false;
    requestRef.current?.abort();
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (voiceSilenceTimerRef.current !== null) window.clearTimeout(voiceSilenceTimerRef.current);
    voiceSilenceTimerRef.current = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    }
    speechRunIdRef.current += 1;
    speechRequestRef.current?.abort();
    speechRequestRef.current = null;
    speechAudioRef.current?.stop();
    speechAudioRef.current = null;
  }, []);
  useEffect(() => {
    const onlyWelcome = messages.length === 1 && messages[0].role === "assistant" && messages[0].content === activeWelcomeMessage.content;
    if (isOpen && !onlyWelcome && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages, isLoading, isOpen]);
  useEffect(() => {
    if (!twoWayVoiceEnabled || !logRef.current) return;
    const log = logRef.current;
    if (log.scrollHeight - log.scrollTop - log.clientHeight < 120) log.scrollTop = log.scrollHeight;
  }, [twoWayVoiceEnabled, voiceTranscript, spokenWordCount]);
  const followReplyReveal = useCallback(() => {
    requestAnimationFrame(() => {
      const log = logRef.current;
      if (log && log.scrollHeight - log.scrollTop - log.clientHeight < 120) log.scrollTop = log.scrollHeight;
    });
  }, []);
  const finishReplyReveal = useCallback((requestId: string) => {
    setRevealingReply(current => current?.requestId === requestId ? null : current);
  }, []);

  const stopGenerating = () => {
    if (requestRef.current) {
      requestRef.current.abort();
      requestRef.current = null;
    }
    retryRef.current = null;
    setTurnStatusPending(null);
    try { localStorage.removeItem(requestKey); } catch { /* Keep in memory. */ }
    setIsLoading(false);
    setRevealingReply(null);
    stopReplySpeech();
    setError("");
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const saveHistory = (next: Message[], persist = !isViewingHistory) => {
    setRevealingReply(null);
    setMessages(next);
    if (!persist) return;
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Keep in memory. */ }
  };

  useEffect(() => {
    if (previousAssistantModeRef.current === assistantMode) return;
    previousAssistantModeRef.current = assistantMode;
    setPromptLibraryOpen(false);
    closeSpeech();
    stopReplySpeech();
    const nextStorageKey = assistantMode === "work" ? storageBaseKey : `${storageBaseKey}:qa`;
    const nextConversationKey = `${nextStorageKey}:conversation`;
    const nextConversationId = storedConversation(nextConversationKey);
    setConversationId(nextConversationId);
    setMessages(readHistory(nextStorageKey, activeWelcomeMessage));
    try { setInput(localStorage.getItem(`${nextStorageKey}:draft`) || ""); } catch { setInput(""); }
    setIsViewingHistory(false);
    setSynced(false);
    setLastReply(null);
    setSelectedReferences({});
    setReferenceSearches({});
    setReferenceSelectionError("");
    setPassword("");
    setAttachment(null);
    setTableOriginalFile(null);
    setAttachmentSubmitted(false);
    setFileAttachment(null);
    setImageAttachments([]);
    setAttachmentError("");
    const pendingTurnErrorKey = `${assistantMode}:${nextConversationId}`;
    setError(pendingTurnErrorsRef.current.get(pendingTurnErrorKey) || "");
    pendingTurnErrorsRef.current.delete(pendingTurnErrorKey);
    setVoiceError("");
  }, [assistantMode]);

  useEffect(() => {
    if (!initialConversationId) return;
    setIsViewingHistory(true);
    setConversationId(initialConversationId);
    setSynced(false);
    setLastReply(null);
    setSelectedReferences({});
    setReferenceSearches({});
    setReferenceSelectionError("");
    setPassword("");
    setInput("");
    setAttachment(null);
    setTableOriginalFile(null);
    setAttachmentSubmitted(false);
    setFileAttachment(null);
    setImageAttachments([]);
    setAttachmentError("");
    setError("");
    setView("chat");
  }, [initialConversationId]);

  useEffect(() => {
    if (!pendingProjectOpen || assistantMode !== pendingProjectOpen.mode) return;
    setConversationId(pendingProjectOpen.conversationId);
    setIsViewingHistory(false);
    setSynced(false);
    setLastReply(null);
    setSelectedReferences({});
    setReferenceSearches({});
    setView("chat");
    setPendingProjectOpen(null);
  }, [pendingProjectOpen, assistantMode]);

  const submitTurn = async (request: AssistantTurnInput, checkStatusOnly = false) => {
    if (requestRef.current) return;
    if (settings.speakReplies || twoWayVoiceRef.current) unlockAssistantSpeechPlayback();
    const turnMode = request.mode ?? assistantMode;
    const owningProject = turnMode === "qa" ? projectsRef.current.find(project => project.conversations.some(item => item.sourceConversationId === request.conversationId)) : undefined;
    const turnStorageKey = turnMode === "work" ? storageBaseKey : `${storageBaseKey}:qa`;
    const turnRequestKey = `${turnStorageKey}:request`;
    const moduleContext = quotationOnly || window.location.pathname === "/bao-gia" ? "quotation" as const : request.moduleContext;
    let turnRequest: AssistantTurnInput = checkStatusOnly ? request : { ...request, ...(turnMode === "qa" ? { legalMode } : {}), ...(moduleContext ? { moduleContext } : {}), assistantScope: quotationOnly ? "quotation" : request.assistantScope, mode: quotationOnly ? "work" : turnMode, chatModel: settings.chatModel, ...(owningProject && !quotationOnly ? { projectId: owningProject.id } : {}) };
    const controller = new AbortController();
    requestRef.current = controller;
    retryRef.current = turnRequest;
    setTurnStatusPending(null);
    setRecoverableAttachmentError(false);
    if (!checkStatusOnly && !turnRequest.regenerate && (turnRequest.file || turnRequest.files?.length || (turnRequest.attachment && turnRequest.mode === "qa"))) {
      setAttachment(null);
      setTableOriginalFile(null);
      setAttachmentSubmitted(false);
      setFileAttachment(null);
      setImageAttachments([]);
      if (attachmentInputRef.current) attachmentInputRef.current.value = "";
    }
    if (!checkStatusOnly) {
      try {
        if (turnRequest.attachment || turnRequest.file || turnRequest.files?.length) localStorage.removeItem(turnRequestKey);
        else localStorage.setItem(turnRequestKey, JSON.stringify({ ...turnRequest, decision: turnRequest.decision ? { id: turnRequest.decision.id, confirmed: turnRequest.decision.confirmed } : undefined }));
      } catch { /* Keep in memory. */ }
    }
    setError(""); setIsLoading(true);
    try {
      if (owningProject) {
        await projectSaveQueueRef.current;
        if (projectSaveFailedRef.current) {
          await assistantService.saveProjects(projectsRef.current, branchId);
          projectSaveFailedRef.current = false;
          try { localStorage.removeItem(`${projectsKey}:pendingSync`); } catch { /* Keep the current session usable. */ }
          setProjectsError("");
        }
      }
      let result: AssistantReply;
      let needsStatusPoll = false;
      const readStatus = () => pollAssistantTurnStatus(
        () => assistantService.turnStatus(turnRequest.requestId, controller.signal, branchId),
        controller.signal,
      );
      if (checkStatusOnly) {
        const checked = await readStatus().catch(cause => controller.signal.aborted ? Promise.reject(cause) : undefined);
        if (checked === undefined) {
          setError(""); setTurnStatusPending("unknown");
          return;
        }
        if (checked) result = checked;
        else {
          // No job or turn exists. Reuse the same idempotency key if the original
          // request never reached persistence; the server still prevents duplicates.
          result = await runAssistantTurnWithRecovery(() => assistantService.turn(turnRequest, controller.signal, branchId, deviceId), controller.signal);
          needsStatusPoll = result.status === "processing";
        }
      } else {
        try {
          result = await runAssistantTurnWithRecovery(() => assistantService.turn(turnRequest, controller.signal, branchId, deviceId), controller.signal);
          needsStatusPoll = result.status === "processing";
        } catch (cause) {
          const status = cause instanceof Error ? (cause as Error & { status?: number }).status : undefined;
          if (status === 409 && cause instanceof Error && cause.message === ASSISTANT_REQUEST_ID_CONFLICT) {
            // The server rejected this turn before processing because its request ID
            // belongs to different content. A fresh ID is safe for this one retry.
            turnRequest = { ...turnRequest, requestId: crypto.randomUUID() };
            retryRef.current = turnRequest;
            try {
              if (!turnRequest.attachment && !turnRequest.file && !turnRequest.files?.length) localStorage.setItem(turnRequestKey, JSON.stringify({
                ...turnRequest,
                decision: turnRequest.decision ? { id: turnRequest.decision.id, confirmed: turnRequest.decision.confirmed } : undefined,
              }));
            } catch { /* Keep the current request usable in memory. */ }
            result = await runAssistantTurnWithRecovery(() => assistantService.turn(turnRequest, controller.signal, branchId, deviceId), controller.signal);
            needsStatusPoll = result.status === "processing";
          } else if (typeof status === "number" && status >= 400 && status < 500) throw cause;
          else {
            const checked = await readStatus().catch(statusError => controller.signal.aborted ? Promise.reject(statusError) : undefined);
            if (!checked || checked.status === "processing") {
              setError(""); setTurnStatusPending(checked ? "processing" : "unknown");
              return;
            }
            result = checked;
          }
        }
      }
      if (needsStatusPoll) {
        const checked = await readStatus().catch(cause => controller.signal.aborted ? Promise.reject(cause) : undefined);
        if (!checked || checked.status === "processing") {
          setError(""); setTurnStatusPending(checked ? "processing" : "unknown");
          return;
        }
        result = checked;
      }
      if (result.status === "processing") {
        setError(""); setTurnStatusPending("processing");
        return;
      }
      if (controller.signal.aborted) return;
      if (turnRequest.regenerate && result.status === "failed") throw new Error(result.reply);
      setTurnStatusPending(null);
      const turnIsActive = () => activeContextRef.current.assistantMode === turnMode && activeContextRef.current.conversationId === turnRequest.conversationId;
      const turnWelcomeMessage = turnMode === "qa" ? qaWelcomeMessage : welcomeMessage;
      if (turnIsActive()) {
        if (!turnRequest.regenerate || assistantRegenerationIndex(messages, turnRequest.regenerate) === messages.length - 1) setLastReply(result);
        if (!turnRequest.regenerate) { setSelectedReferences({}); setReferenceSearches({}); }
        setReferenceSelectionError("");
        if (activeContextRef.current.view === "chat") speakReply(result.reply);
        setPassword("");
      }
      if (!turnRequest.regenerate && turnMode === "work" && (result.status === "completed" || result.status === "cancelled") && turnIsActive()) {
        setAttachment(null);
        setTableOriginalFile(null);
        setAttachmentSubmitted(false);
        setFileAttachment(null);
        setImageAttachments([]);
        if (attachmentInputRef.current) attachmentInputRef.current.value = "";
      } else if (!turnRequest.regenerate && turnMode === "work" && turnRequest.attachment && result.status !== "unsupported" && result.status !== "failed" && turnIsActive()) {
        setAttachmentSubmitted(true);
      }
      if (turnMode === "work" && result.status === "completed" && turnRequest.decision?.confirmed && result.link === "/nhan-su") {
        window.dispatchEvent(new Event("user-mutation"));
      }
      if (turnIsActive()) setSynced(true);
      const appendReply = (current: Message[]): Message[] => {
        if (turnRequest.regenerate) return replaceAssistantAnswer(current, turnRequest.regenerate, {
          role: "assistant", content: result.reply,
          ...(result.filePending && { filePending: true }),
          ...(result.files?.length ? { files: result.files } : {}),
          ...(result.sources?.length ? { sources: result.sources } : {}),
          ...(result.illustrations?.length ? { illustrations: result.illustrations } : {}),
        });
        const last = current[current.length - 1];
        const sameSources = JSON.stringify(last?.sources || []) === JSON.stringify(result.sources || []);
        const sameIllustrations = JSON.stringify(last?.illustrations || []) === JSON.stringify(result.illustrations || []);
        return last?.role === "assistant" && last.content === result.reply && last.files?.[0]?.id === result.files?.[0]?.id && sameSources && sameIllustrations ? current : [...current, { role: "assistant", content: result.reply, createdAt: new Date().toISOString(), ...(result.filePending && { filePending: true }), ...(result.files?.length ? { files: result.files } : {}), ...(result.sources?.length ? { sources: result.sources } : {}), ...(result.illustrations?.length ? { illustrations: result.illustrations } : {}) }];
      };
      const storedMessages = appendReply(readHistory(turnStorageKey, turnWelcomeMessage));
      try { localStorage.setItem(turnStorageKey, JSON.stringify(storedMessages)); } catch { /* Keep the current session usable. */ }
      if (!turnRequest.regenerate && turnIsActive() && (messages[messages.length - 1]?.role !== "assistant" || messages[messages.length - 1]?.content !== result.reply)) {
        setRevealingReply({ requestId: turnRequest.requestId, content: result.reply });
      }
      if (turnIsActive()) setMessages(current => turnIsActive() ? appendReply(current) : current);
      retryRef.current = null;
      try { localStorage.removeItem(turnRequestKey); } catch { /* Keep in memory. */ }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setTurnStatusPending(null);
        const message = (cause as Error).message;
        const turnIsActive = activeContextRef.current.assistantMode === turnMode && activeContextRef.current.conversationId === turnRequest.conversationId;
        if (turnIsActive) setError(message);
        else pendingTurnErrorsRef.current.set(`${turnMode}:${turnRequest.conversationId}`, message);
        if (turnRequest.regenerate) {
          retryRef.current = null;
          try { localStorage.removeItem(turnRequestKey); } catch { /* Keep the old answer. */ }
        }
        if (turnIsActive && cause instanceof AssistantServiceError && cause.status >= 400 && cause.status < 500 && (turnRequest.file || turnRequest.files?.length || turnRequest.attachment)) {
          retryRef.current = null;
          setFileAttachment(turnRequest.file || null);
          setImageAttachments(turnRequest.files || []);
          setAttachment(turnRequest.attachment || null);
          setAttachmentSubmitted(false);
          setRecoverableAttachmentError(true);
        }
      }
    }
    finally {
      requestRef.current = null;
      if (!controller.signal.aborted) {
        setIsLoading(false);
        // Completion explicitly schedules the next voice turn, even when reply
        // playback finishes before React commits the loading/speaking states.
        if (twoWayVoiceRef.current) setTwoWayRestartVersion(value => value + 1);
      }
    }
  };

  useEffect(() => {
    if (!isOpen || synced) return;
    const controller = new AbortController();
    setIsLoading(true); setError("");
    void assistantService.state(conversationId, controller.signal, branchId).then(state => {
      if (controller.signal.aborted) return;
      const pendingTurnForState = (() => {
        try { return JSON.parse(localStorage.getItem(requestKey) || "null") as AssistantTurnInput | null; }
        catch { return null; }
      })();
      const hasLocalTurnInProgress = !isViewingHistory
        && readHistory(storageKey, activeWelcomeMessage).some(message => message.role === "user")
        && (state.busy || pendingTurnForState?.conversationId === conversationId);
      if (!hasLocalTurnInProgress) saveHistory(state.messages.length ? state.messages : [activeWelcomeMessage], !isViewingHistory);
      setLastReply(isViewingHistory ? null : state.lastReply);
      setSynced(!state.busy);
      if (!requestRef.current) setIsLoading(false);
      try {
        const pending = JSON.parse(localStorage.getItem(requestKey) || "null") as AssistantTurnInput | null;
        if (!isViewingHistory && pending?.conversationId === conversationId && pending.requestId) void submitTurn(pending);
        else if (state.busy && !isViewingHistory) setError("Một yêu cầu của cuộc trò chuyện đang xử lý. Hãy mở lại sau khi hoàn tất; không gửi lặp yêu cầu.");
      } catch { /* Ignore damaged saved requests. */ }
    }).catch(cause => { if (!controller.signal.aborted) { setError((cause as Error).message); if (!requestRef.current) setIsLoading(false); } });
    return () => controller.abort();
  }, [isOpen, synced, conversationId, isViewingHistory, branchId]);

  useEffect(() => {
    if (!isOpen || !synced || isLoading || !messages.some(message => message.filePending)) return;
    const controller = new AbortController();
    let timer: number;
    const poll = async () => {
      try {
        const state = await assistantService.state(conversationId, controller.signal, branchId);
        if (controller.signal.aborted || requestRef.current) return;
        if (!state.busy && state.messages.filter(message => message.filePending).length < messages.filter(message => message.filePending).length) {
          saveHistory(state.messages, !isViewingHistory);
          if (!isViewingHistory) setLastReply(state.lastReply);
          return;
        }
      } catch { /* A reconnect will resume the same file lookup. */ }
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 5000);
    };
    timer = window.setTimeout(poll, 3000);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [messages, isOpen, synced, isLoading, conversationId, branchId, isViewingHistory]);

  useEffect(() => {
    if (view !== "history") return;
    const controller = new AbortController();
    const search = historySearchQuery.trim();
    const scopeChanged = historyScopeRef.current.branchId !== branchId || historyScopeRef.current.query !== search;
    historyScopeRef.current = { branchId, query: search };
    setHistoryLoading(true);
    setHistoryError("");
    if (scopeChanged) {
      setConversations([]);
      setHistoryCursor(null);
    }
    if (search.length === 1) {
      setHistoryLoading(false);
      return () => controller.abort();
    }
    const load = () => {
      void assistantService.conversations(undefined, controller.signal, branchId, search).then(page => {
        if (controller.signal.aborted) return;
        setConversations(page.items);
        setHistoryCursor(page.nextCursor);
      }).catch(cause => {
        if (!controller.signal.aborted) setHistoryError((cause as Error).message);
      }).finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    };
    if (search) {
      const timeout = window.setTimeout(load, 250);
      return () => { window.clearTimeout(timeout); controller.abort(); };
    }
    load();
    return () => controller.abort();
  }, [view, historyReload, branchId, historySearchQuery]);

  useEffect(() => {
    if (view !== "chat") return;
    if (isViewingHistory) historyBannerRef.current?.focus({ preventScroll: true });
    else if (resumeFocusRef.current) { resumeFocusRef.current = false; inputRef.current?.focus({ preventScroll: true }); }
  }, [view, isViewingHistory, conversationId]);

  const loadOlderConversations = async () => {
    if (!historyCursor || historyLoadingMore) return;
    setHistoryLoadingMore(true);
    setHistoryError("");
    try {
      const page = await assistantService.conversations(historyCursor, undefined, branchId, historySearchQuery.trim());
      setConversations(current => [...current, ...page.items]);
      setHistoryCursor(page.nextCursor);
    } catch (cause) {
      setHistoryError((cause as Error).message);
    } finally {
      setHistoryLoadingMore(false);
    }
  };

  const deleteConversation = async () => {
    if (!pendingConversationDelete || deletingConversationId) return;
    const conversation = pendingConversationDelete;
    setDeletingConversationId(conversation.conversationId);
    setHistoryError("");
    try {
      await assistantService.deleteConversation(conversation.conversationId, branchId);
      setConversations(current => current.filter(item => item.conversationId !== conversation.conversationId));
      updateConversationPreference(conversation.conversationId, null);
      setHistoryReload(current => current + 1);
      if (projectsRef.current.some(project => project.conversations.some(item => item.sourceConversationId === conversation.conversationId))) {
        setProjects(current => current.map(project => ({ ...project, conversations: project.conversations.filter(item => item.sourceConversationId !== conversation.conversationId) })));
      }
      setPendingConversationDelete(null);
      if (conversation.conversationId === conversationId) {
        const nextId = crypto.randomUUID();
        try { localStorage.setItem(conversationKey, nextId); localStorage.removeItem(requestKey); } catch { /* Keep the next session in memory. */ }
        setConversationId(nextId);
        setIsViewingHistory(false);
        setSynced(false);
        setLastReply(null);
        setSelectedReferences({});
        setReferenceSearches({});
        saveHistory([activeWelcomeMessage], true);
      }
    } catch (cause) {
      const message = (cause as Error).message;
      setHistoryError(message);
      if (view === "projects") setProjectsError(message);
      else if (view !== "history") setError(message);
      setPendingConversationDelete(null);
    } finally {
      setDeletingConversationId(null);
    }
  };

  const requestProjectConversationDelete = (conversation: AssistantProjectConversation) => {
    if (!conversation.sourceConversationId) return;
    setHistoryError("");
    setProjectsError("");
    setPendingConversationDelete({
      conversationId: conversation.sourceConversationId,
      mode: conversation.sourceMode,
      title: conversation.title,
      preview: conversation.preview,
      messageCount: 0,
      updatedAt: conversation.updatedAt || conversation.createdAt,
    });
  };

  const openPreviousConversation = (conversation: AssistantConversationSummary) => {
    if (isLoading || retryRef.current) return;
    closeSpeech();
    stopReplySpeech();
    onAssistantModeChange(conversation.mode === "qa" ? "qa" : "work", conversation.conversationId);
  };

  const continuePreviousConversation = () => {
    if (isLoading || retryRef.current) return;
    try { localStorage.setItem(conversationKey, conversationId); } catch { /* Keep this session active in memory. */ }
    closeSpeech();
    stopReplySpeech();
    resumeFocusRef.current = true;
    setIsViewingHistory(false);
    setSynced(false);
    setLastReply(null);
    setSelectedReferences({});
    setReferenceSearches({});
    setReferenceSelectionError("");
    onAssistantModeChange(assistantMode);
  };

  const persistMessageAttachments = async (files: File[]): Promise<AssistantChatAttachmentReference[]> => {
    if (!files.length) return [];
    const references = files.map(file => ({ id: crypto.randomUUID(), fileName: file.name }));
    references.forEach((reference, index) => attachmentFilesRef.current.set(reference.id, files[index]));
    try { await storeAssistantConversationAttachments(references, files); } catch { /* The current session can still edit from its in-memory files. */ }
    return references;
  };

  const getMessageAttachmentFiles = async (references: AssistantChatAttachmentReference[] = []): Promise<File[]> => {
    const files = await Promise.all(references.map(async reference => {
      const inMemoryFile = attachmentFilesRef.current.get(reference.id);
      if (inMemoryFile) return inMemoryFile;
      try { return await readAssistantConversationAttachment(reference.id); } catch { return null; }
    }));
    if (files.some(file => !file)) throw new Error("Không tìm thấy tệp gốc trên thiết bị này. Hãy đính kèm lại tệp trước khi gửi.");
    return files as File[];
  };

  const restoreMessageAttachments = async (references: AssistantChatAttachmentReference[]) => {
    if (!references.length) return;
    setIsReadingAttachment(true);
    setAttachmentError("");
    setAttachment(null); setAttachmentSubmitted(false); setTableOriginalFile(null); setFileAttachment(null); setImageAttachments([]);
    if (attachmentInputRef.current) attachmentInputRef.current.value = "";
    try {
      const files = await getMessageAttachmentFiles(references);
      if (files.length > 1) {
        if (!files.every(file => isAssistantConversationImageName(file.name))) throw new Error("Chỉ có thể khôi phục cùng lúc nhiều ảnh đính kèm.");
        setImageAttachments(files);
      } else {
        const file = files[0];
        const extension = file.name.split(".").pop()?.toLocaleLowerCase("en-US") || "";
        if (["csv", "xlsx", "xls"].includes(extension)) {
          try {
            setAttachment(await readAssistantTableFile(file));
            setTableOriginalFile(file);
          } catch {
            setAttachment(null);
            setTableOriginalFile(null);
            setFileAttachment(file);
          }
        } else {
          setFileAttachment(file);
        }
      }
      setRecoverableAttachmentError(false);
      setError("");
    } catch (cause) {
      setAttachmentError((cause as Error).message || "Không thể khôi phục tệp đính kèm.");
    } finally {
      setIsReadingAttachment(false);
    }
  };

  const continueChoiceRef = useRef<HTMLButtonElement>(null);
  const handlePendingReply = (text: string) => {
    if (assistantMode === "work" && lastReply?.status === "confirmation" && lastReply.action && confirmsPreview(text, lastReply.action.title)) {
      if (lastReply.action.requiresPassword && password.length < 6) {
        setError("Bạn nhập mật khẩu khởi tạo tối thiểu 6 ký tự vào ô mật khẩu rồi xác nhận nhé.");
      } else {
        setInput("");
        decide(true, text);
      }
      return true;
    }
    const button = continueChoiceRef.current;
    if (!button || assistantMode !== "work" || lastReply?.status !== "collecting") return false;
    const groups = lastReply.referenceSelections ?? [];
    const products = groups.find(group => group.quotationProducts && group.key === "items");
    const template = groups.find(group => group.key === "templateId");
    const templateReply = products && productTemplateReply(text, template?.options ?? []);
    let selections = selectedReferences;
    if (templateReply && template) {
      if (!templateReply.value) {
        setReferenceSelectionError("Bạn chọn lại mẫu trong danh sách nhé. Các sản phẩm, số lượng và ghi chú vẫn được giữ.");
        return true;
      }
      selections = { ...selectedReferences, [template.key]: [templateReply.value] };
      // Submit through the updated form so its local quantities and notes are included.
      flushSync(() => {
        setSelectedReferences(selections);
        setReferenceSelectionError("");
      });
    }
    const intent = templateReply && (template || templateReply.delegated) ? "continue" : choiceReplyIntent(text);
    if (!intent) return false;
    if (intent === "pause") {
      setInput("");
      setError("");
      saveHistory([...messages, { role: "user", content: text }, { role: "assistant", content: "Bạn cứ chọn tiếp nhé. Mình vẫn giữ các mục bạn đã chọn." }]);
      return true;
    }
    if (button.disabled) {
      const missing = groups.find(group => group.required && !selections[group.key]?.length);
      if (missing) {
        setReferenceSelectionError(`Bạn chọn thêm ${missing.label} để tiếp tục nhé. Các mục đã chọn vẫn được giữ.`);
      } else if (!button.form?.querySelector('[aria-invalid="true"]')) {
        setError("Bạn kiểm tra các mục bắt buộc trong biểu mẫu rồi tiếp tục nhé.");
      }
      button.form?.querySelector<HTMLElement>('[aria-invalid="true"], :invalid')?.focus();
    } else if (button.form?.reportValidity()) {
      setInput("");
      button.form.requestSubmit(button);
    }
    return true;
  };
  const handleSend = async (textToSend = input) => {
    const rawText = textToSend.trim();
    const quoteWorkflowActive = lastReply?.acceptsQuotationProducts;
    const readSpreadsheetForQuotation = assistantMode === "work" && tableOriginalFile
      && isSpreadsheetFileName(tableOriginalFile.name) && (isQuotationRequestText(rawText) || quoteWorkflowActive);
    const pendingAttachment = !readSpreadsheetForQuotation && attachment && (assistantMode === "qa" || !attachmentSubmitted) ? attachment : undefined;
    const pendingFile = fileAttachment || (readSpreadsheetForQuotation ? tableOriginalFile : undefined);
    const pendingImages = assistantMode === "qa" && imageAttachments.length ? imageAttachments : undefined;
    const pendingFileName = pendingAttachment?.fileName || pendingFile?.name || (pendingImages ? `${pendingImages.length} ảnh` : "");
    const text = rawText || (pendingFileName ? `Đính kèm ${pendingFileName}` : "");
    if (isViewingHistory || !text || isLoading || !synced || isListening || isReadingAttachment || retryRef.current || attachmentPreparationRef.current) return;
    stopReplySpeech();
    if (legalMode && pendingFileName) { setAttachmentError("Gỡ tệp để hỏi về pháp luật."); return; }
    if (!pendingFileName && handlePendingReply(rawText)) return;
    if (assistantMode === "qa" && projectsRef.current.some(project => project.conversations.some(item => item.sourceConversationId === conversationId))) {
      const projectUpdatedAt = new Date().toISOString();
      setProjects(current => current.map(project => project.conversations.some(item => item.sourceConversationId === conversationId)
        ? { ...project, conversations: project.conversations.map(item => item.sourceConversationId === conversationId ? { ...item, title: item.title === "Cuộc trò chuyện mới" ? text.slice(0, 100) : item.title, preview: text.slice(0, 6000), updatedAt: projectUpdatedAt } : item) }
        : project));
    }
    const attachedFiles = [...(pendingImages || []), ...(pendingFile ? [pendingFile] : []), ...(pendingAttachment && tableOriginalFile ? [tableOriginalFile] : [])];
    attachmentPreparationRef.current = attachedFiles.length > 0;
    let attachmentRefs: AssistantChatAttachmentReference[] = [];
    try { attachmentRefs = await persistMessageAttachments(attachedFiles); }
    finally { attachmentPreparationRef.current = false; }
    const attachmentLabel = pendingImages
      ? `📎 ${pendingImages.length} ảnh: ${pendingImages.map(file => file.name).join(", ")}`
      : pendingFileName ? `📎 ${pendingFileName}${pendingAttachment ? ` · ${pendingAttachment.rows.length} dòng` : ""}` : "";
    saveHistory([...messages, { role: "user", content: rawText ? `${rawText}${attachmentLabel ? `\n${attachmentLabel}` : ""}` : attachmentLabel, createdAt: new Date().toISOString(), ...(attachmentRefs.length ? { attachmentRefs } : {}) }]);
    setInput(""); setLastReply(null); setRevealingReply(null); setSelectedReferences({}); setReferenceSearches({}); setReferenceSelectionError(""); setVoiceError("");
    await submitTurn({ conversationId, requestId: crypto.randomUUID(), mode: assistantMode, text, ...(!pendingFileName && assistantMode === "work" && lastReply?.status === "confirmation" && lastReply.action ? { previewId: lastReply.action.id } : {}), ...(assistantMode === "qa" ? { research: true, ...(deepResearchEnabled ? { deepResearch: true } : {}) } : {}), ...(pendingAttachment ? { attachment: pendingAttachment } : {}), ...(pendingFile ? { file: pendingFile } : {}), ...(pendingImages ? { files: pendingImages } : {}), ...(attachmentRefs.length ? { attachmentRefs } : {}) });
  };
  const handleRegenerate = async (userMessage: Message, answerMessage: Message) => {
    const editableMessage = editableAssistantMessageContent(userMessage.content, userMessage.attachmentRefs);
    const text = editableMessage.content.trim() || userMessage.content.trim();
    if (isViewingHistory || !text || isLoading || !synced || isListening || isReadingAttachment || retryRef.current || attachmentPreparationRef.current) return;
    stopReplySpeech();
    setRevealingReply(null); setReferenceSelectionError(""); setVoiceError("");
    attachmentPreparationRef.current = true;
    try {
      const files = assistantMode === "qa" ? await getMessageAttachmentFiles(userMessage.attachmentRefs) : [];
      await submitTurn({ conversationId, requestId: crypto.randomUUID(), mode: assistantMode, text,
        regenerate: assistantRegenerationTarget(messages, answerMessage),
        ...(assistantMode === "qa" ? { research: true, ...(deepResearchEnabled ? { deepResearch: true } : {}) } : {}),
        ...(files.length > 1 ? { files } : files.length === 1 ? { file: files[0] } : {}),
      });
    } catch (cause) { setError((cause as Error).message); }
    finally { attachmentPreparationRef.current = false; }
  };
  const submitRecognizedVoice = async (recognizedText: string) => {
    const text = recognizedText.trim();
    if (isViewingHistory || !text || isLoading || !synced || isReadingAttachment || retryRef.current || attachmentPreparationRef.current) return;
    stopReplySpeech();
    const quoteWorkflowActive = lastReply?.acceptsQuotationProducts;
    const readSpreadsheetForQuotation = assistantMode === "work" && tableOriginalFile
      && isSpreadsheetFileName(tableOriginalFile.name) && (isQuotationRequestText(text) || quoteWorkflowActive);
    const pendingAttachment = !readSpreadsheetForQuotation && attachment && (assistantMode === "qa" || !attachmentSubmitted) ? attachment : undefined;
    const pendingFile = fileAttachment || (readSpreadsheetForQuotation ? tableOriginalFile : undefined);
    const pendingImages = assistantMode === "qa" && imageAttachments.length ? imageAttachments : undefined;
    const pendingFileName = pendingAttachment?.fileName || pendingFile?.name || (pendingImages ? `${pendingImages.length} ảnh` : "");
    if (legalMode && pendingFileName) { setAttachmentError("Gỡ tệp để hỏi về pháp luật."); return; }
    if (!pendingFileName && handlePendingReply(text)) return;
    if (view === "projects" && selectedProjectId) {
      startProjectConversation(selectedProjectId, text);
      return;
    }
    const attachedFiles = [...(pendingImages || []), ...(pendingFile ? [pendingFile] : []), ...(pendingAttachment && tableOriginalFile ? [tableOriginalFile] : [])];
    attachmentPreparationRef.current = attachedFiles.length > 0;
    let attachmentRefs: AssistantChatAttachmentReference[] = [];
    try { attachmentRefs = await persistMessageAttachments(attachedFiles); }
    finally { attachmentPreparationRef.current = false; }
    const attachmentLabel = pendingImages ? `📎 ${pendingImages.length} ảnh: ${pendingImages.map(file => file.name).join(", ")}` : pendingFileName ? `📎 ${pendingFileName}${pendingAttachment ? ` · ${pendingAttachment.rows.length} dòng` : ""}` : "";
    saveHistory([...messages, { role: "user", content: `${text}${attachmentLabel ? `\n${attachmentLabel}` : ""}`, createdAt: new Date().toISOString(), ...(attachmentRefs.length ? { attachmentRefs } : {}) }]);
    setInput(""); setLastReply(null); setSelectedReferences({}); setReferenceSearches({}); setReferenceSelectionError(""); setVoiceError("");
    await submitTurn({ conversationId, requestId: crypto.randomUUID(), mode: assistantMode, text, ...(!pendingFileName && assistantMode === "work" && lastReply?.status === "confirmation" && lastReply.action ? { previewId: lastReply.action.id } : {}), ...(assistantMode === "qa" ? { research: true, ...(deepResearchEnabled ? { deepResearch: true } : {}) } : {}), ...(pendingAttachment ? { attachment: pendingAttachment } : {}), ...(pendingFile ? { file: pendingFile } : {}), ...(pendingImages ? { files: pendingImages } : {}), ...(attachmentRefs.length ? { attachmentRefs } : {}) });
  };
  recognizedVoiceHandlerRef.current = text => { void submitRecognizedVoice(text); };
  useEffect(() => {
    if (!pendingVoiceCommand || !isOpen || !synced || isLoading || isViewingHistory || isReadingAttachment || retryRef.current) return;
    setPendingVoiceCommand("");
    recognizedVoiceHandlerRef.current(pendingVoiceCommand);
  }, [pendingVoiceCommand, isOpen, synced, isLoading, isViewingHistory, isReadingAttachment]);
  const toggleReferenceSelection = (key: string, value: string, checked: boolean, multiple: boolean) => {
    setSelectedReferences(current => {
      const selected = current[key] || [];
      const next = multiple
        ? checked ? [...new Set([...selected, value])] : selected.filter(item => item !== value)
        : checked ? [value] : [];
      return { ...current, [key]: next };
    });
    setReferenceSelectionError("");
  };
  const updateReferenceSearch = (key: string, value: string) => {
    setReferenceSearches(current => ({ ...current, [key]: value }));
  };
  const submitReferenceSelections = async (values: Record<string, AssistantValue> = {}, quotationProducts?: AssistantTurnInput["quotationProducts"]) => {
    const groups = lastReply?.referenceSelections || [];
    const form = lastReply?.inputForm;
    if (isViewingHistory || (!groups.length && !form) || isLoading || !synced || retryRef.current) return;
    const missing = groups.find(group => group.required && !selectedReferences[group.key]?.length);
    if (missing) {
      setReferenceSelectionError(`Bạn chọn giúp mình ${missing.label} để tiếp tục.`);
      return;
    }
    stopReplySpeech();
    const referenceSelections = Object.fromEntries(groups.flatMap(group => {
      const values = selectedReferences[group.key] || [];
      return values.length ? [[group.key, values]] : [];
    }));
    const skipReferenceKeys = groups.filter(group => !group.required && !selectedReferences[group.key]?.length).map(group => group.key);
    const selectedSummary = groups.flatMap(group => {
      const values = selectedReferences[group.key] || [];
      return values.length ? [`${group.label}: ${values.map(value => group.options.find(option => option.value === value)?.label || value).join(", ")}`] : [];
    });
    const skippedLabels = groups.filter(group => skipReferenceKeys.includes(group.key)).map(group => group.label);
    const entered = Object.entries(values).flatMap(([key, value]) => {
      const field = form?.fields.find(field => field.key === key);
      if (!field) return [];
      const display = typeof value === "boolean" ? value ? "Có" : "Không" : ["date", "datetime"].includes(field.type) ? formatAssistantTemporalValue(String(value)) || String(value) : String(value);
      return [`${field.label}: ${display}`];
    });
    const userContent = [entered.length ? `Mình bổ sung ${entered.join("; ")}.` : "", selectedSummary.length ? `Mình chọn ${selectedSummary.join("; ")}.` : "", skippedLabels.length ? `Đã bỏ qua: ${skippedLabels.join(", ")}.` : ""].filter(Boolean).join("\n") || "Mình tiếp tục mà không chọn thêm mục nào.";
    saveHistory([...messages, { role: "user", content: userContent }]);
    setLastReply(null);
    setSelectedReferences({});
    setReferenceSearches({});
    setReferenceSelectionError("");
    await submitTurn({ conversationId, requestId: crypto.randomUUID(), mode: assistantMode, quotationProducts, ...(form ? { formValues: { id: form.id, values, referenceSelections, skipReferenceKeys } } : { referenceSelections, skipReferenceKeys }) });
  };
  const submitWorkflowSelection = async (value: string) => {
    const selection = lastReply?.workflowSelection;
    const option = selection?.options.find(option => option.value === value);
    if (!selection || !option || isViewingHistory || isLoading || !synced || retryRef.current) return;
    stopReplySpeech();
    saveHistory([...messages, { role: "user", content: `Mình chọn: ${option.label}.` }]);
    setLastReply(null);
    await submitTurn({ conversationId, requestId: crypto.randomUUID(), mode: assistantMode, workflowSelection: { id: selection.id, value } });
  };
  const submitTrainingContent = async (trainingContent: AssistantTurnInput["trainingContent"]) => {
    if (!trainingContent || !lastReply?.trainingContentForm || isViewingHistory || isLoading || !synced || retryRef.current) return;
    stopReplySpeech();
    const summary = `Đã nhập ${trainingContent.lessons.length} bài giảng và ${trainingContent.quizzes.length} câu hỏi trắc nghiệm.`;
    saveHistory([...messages, { role: "user", content: summary }]);
    setLastReply(null);
    await submitTurn({ conversationId, requestId: crypto.randomUUID(), mode: assistantMode, trainingContent });
  };
  const submitQuotationRevision = async (quotationRevision: NonNullable<AssistantTurnInput["quotationRevision"]>) => {
    if (lastReply?.action?.id !== quotationRevision.previewId || isViewingHistory || isLoading || !synced || retryRef.current) return;
    stopReplySpeech();
    saveHistory([...messages, { role: "user", content: quotationRevision.lines ? "Cập nhật khối lượng nghiệm thu." : "Cập nhật thông tin trong bản xem trước." }]);
    setLastReply(null);
    await submitTurn({ conversationId, requestId: crypto.randomUUID(), mode: assistantMode, quotationRevision });
  };
  const submitEstimateRevision = async (estimateRevision: NonNullable<AssistantTurnInput["estimateRevision"]>) => {
    if (lastReply?.action?.id !== estimateRevision.previewId || isViewingHistory || isLoading || !synced || retryRef.current) return;
    stopReplySpeech();
    saveHistory([...messages, { role: "user", content: "Cập nhật bản xem trước với " + estimateRevision.rows.length + " dòng sản phẩm." }]);
    setLastReply(null);
    await submitTurn({ conversationId, requestId: crypto.randomUUID(), mode: assistantMode, estimateRevision });
  };

  const submitAcceptanceLines = async (acceptanceLines: AssistantTurnInput["acceptanceLines"]) => {
    if (!acceptanceLines || !lastReply?.quotationAcceptanceForm || isViewingHistory || isLoading || !synced || retryRef.current) return;
    stopReplySpeech();
    const summary = `Đã nhập khối lượng nghiệm thu cho ${acceptanceLines.lines.length} dòng hợp đồng.`;
    saveHistory([...messages, { role: "user", content: summary }]);
    setLastReply(null);
    await submitTurn({ conversationId, requestId: crypto.randomUUID(), mode: assistantMode, acceptanceLines });
  };
  const selectAttachment = async (selection?: FileList | File[]) => {
    const files = selection ? Array.from(selection) : [];
    if (!files.length) return;
    setAttachmentError(""); setError(""); setIsReadingAttachment(true);
    setRecoverableAttachmentError(false);
    try {
      const allImages = files.every(file => isAssistantConversationImageName(file.name));
      if (assistantMode === "qa" && allImages) {
        const currentImages = [
          ...imageAttachments,
          ...(fileAttachment && isAssistantConversationImageName(fileAttachment.name) ? [fileAttachment] : []),
        ];
        const nextImages = Array.from(new Set([...currentImages, ...files]));
        if (nextImages.length > maxAssistantConversationImageCount) {
          throw new Error(`Bạn có thể gửi tối đa ${maxAssistantConversationImageCount} ảnh trong một tin nhắn.`);
        }
        if (nextImages.some(file => file.size > 20 * 1024 * 1024)) {
          throw new Error("Mỗi ảnh không được vượt quá 20 MB.");
        }
        if (nextImages.length > 1 && nextImages.some(file => file.size > maxAssistantConversationImageFileBytes)) {
          throw new Error("Khi gửi nhiều ảnh, mỗi ảnh không được vượt quá 10 MB.");
        }
        if (nextImages.reduce((total, file) => total + file.size, 0) > maxAssistantConversationImageBatchBytes) {
          throw new Error("Tổng dung lượng ảnh đính kèm không được vượt quá 50 MB.");
        }
        setImageAttachments(nextImages);
        setAttachment(null);
        setTableOriginalFile(null);
        setAttachmentSubmitted(false);
        setFileAttachment(null);
        return;
      }
      if (files.length > 1) {
        throw new Error("Trong Trò chuyện, bạn có thể chọn nhiều ảnh JPG, PNG hoặc WebP cùng lúc. Các loại tệp khác hãy gửi riêng.");
      }
      const file = files[0];
      const extension = file.name.split(".").pop()?.toLocaleLowerCase("en-US") || "";
      if (["csv", "xlsx", "xls"].includes(extension)) {
        if (file.size > 20 * 1024 * 1024) throw new Error("File Excel hoặc CSV không được vượt quá 20 MB.");
        setFileAttachment(null);
        setImageAttachments([]);
        setAttachmentSubmitted(false);
        try {
          setAttachment(await readAssistantTableFile(file));
          setTableOriginalFile(file);
        } catch {
          setAttachment(null);
          setTableOriginalFile(null);
          setFileAttachment(file);
        }
      } else {
        if (assistantMode !== "qa" && !["pdf", "docx", "txt", "png", "jpg", "jpeg", "webp"].includes(extension)) throw new Error("Thao tác hỗ trợ Excel, CSV, PDF, DOCX, TXT và ảnh JPG/PNG/WebP. Video dùng trong Trò chuyện.");
        if (!["pdf", "docx", "txt", "png", "jpg", "jpeg", "webp", "mp4", "mov", "webm", "m4v"].includes(extension)) throw new Error("Định dạng chưa hỗ trợ. Chọn PDF, DOCX, TXT, ảnh JPG/PNG/WebP hoặc video MP4/MOV/WebM.");
        const maxBytes = ["mp4", "mov", "webm", "m4v"].includes(extension) ? 50 * 1024 * 1024 : 20 * 1024 * 1024;
        if (file.size > maxBytes) throw new Error(`Tệp không được vượt quá ${maxBytes === 50 * 1024 * 1024 ? "50" : "20"} MB.`);
        setAttachment(null);
        setTableOriginalFile(null);
        setImageAttachments([]);
        setAttachmentSubmitted(false);
        setFileAttachment(file);
      }
    } catch (cause) {
      setAttachmentError((cause as Error).message || "Mình chưa đọc được tệp này.");
    } finally {
      setIsReadingAttachment(false);
      attachmentButtonRef.current?.focus({ preventScroll: true });
    }
  };
  const removeImageAttachment = (file: File) => {
    setImageAttachments(current => current.filter(item => item !== file));
    setAttachmentError(""); setRecoverableAttachmentError(false); setError("");
    attachmentButtonRef.current?.focus({ preventScroll: true });
  };
  const removeAttachment = () => {
    setAttachment(null); setTableOriginalFile(null); setAttachmentSubmitted(false); setFileAttachment(null); setImageAttachments([]); setAttachmentError(""); setRecoverableAttachmentError(false); setError("");
    if (attachmentInputRef.current) attachmentInputRef.current.value = "";
    attachmentButtonRef.current?.focus({ preventScroll: true });
  };
  const toggleTwoWayVoice = () => {
    if (twoWayVoiceRef.current) { restoreVoiceFocusRef.current = true; closeSpeech(); stopReplySpeech(); return; }
    const contextError = voiceContextError();
    if (contextError) { setVoiceError(contextError); return; }
    const Recognition = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition;
    if (!Recognition) { setVoiceError("Trình duyệt này chưa hỗ trợ nhận giọng nói. Bạn có thể nhập yêu cầu bằng bàn phím."); return; }
    unlockAssistantSpeechPlayback();
    closeSpeech(); stopReplySpeech();
    voiceBlockedRef.current = false;
    twoWayVoiceRef.current = true;
    setTwoWayVoiceEnabled(true);
    setVoiceMuted(false);
    setVoiceInputFocused(false);
    setVoiceTranscript("");
    setSpokenReplyText("");
    setSpokenWordCount(0);
    setVoiceError("");
    setSpeechError("");
  };
  const toggleVoiceInput = () => {
    const contextError = voiceContextError();
    if (contextError) { setVoiceError(contextError); return; }
    if (twoWayVoiceRef.current) { closeSpeech(); stopReplySpeech(); }
    voiceBlockedRef.current = false;
    if (recognitionRef.current && voiceStatusRef.current === "waiting") {
      const waitingRecognition = recognitionRef.current;
      recognitionRef.current = null;
      waitingRecognition.abort();
    }
    else if (recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    const SpeechRecognition = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceError("Trình duyệt này chưa hỗ trợ nhận giọng nói. Bạn vẫn có thể nhập yêu cầu bằng bàn phím.");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "vi-VN";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognitionRef.current = recognition;
    voiceStatusRef.current = "manual";
    setVoiceStatus("manual");
    speechBaseRef.current = input.trimEnd();
    setVoiceError("");
    setIsListening(true);
    recognition.onstart = () => setVoiceError("");
    recognition.onresult = event => {
      if (recognitionRef.current !== recognition) return;
      const finalParts: string[] = [];
      const interimParts: string[] = [];
      for (let index = 0; index < event.results.length; index++) {
        const transcript = event.results[index][0].transcript.trim();
        if (!transcript) continue;
        (event.results[index].isFinal ? finalParts : interimParts).push(transcript);
      }
      const transcript = [...finalParts, ...interimParts].join(" ");
      setInput([speechBaseRef.current, transcript].filter(Boolean).join(speechBaseRef.current ? " " : ""));
    };
    recognition.onerror = event => {
      if (recognitionRef.current !== recognition) return;
      if (event.error === "aborted") return;
      setIsListening(false);
      voiceStatusRef.current = "off";
      setVoiceStatus("off");
      recognitionRef.current = null;
      if (voiceSilenceTimerRef.current !== null) window.clearTimeout(voiceSilenceTimerRef.current);
      voiceSilenceTimerRef.current = null;
      setWakeRestartVersion(value => value + 1);
      const messages: Record<string, string> = {
        "not-allowed": "Micro chưa được cấp quyền. Hãy cho phép trình duyệt dùng micro rồi thử lại.",
        "service-not-allowed": "Dịch vụ nhận giọng nói của trình duyệt không được phép sử dụng.",
        "audio-capture": "Không tìm thấy micro. Hãy kết nối micro hoặc nhập yêu cầu bằng bàn phím.",
        "no-speech": "Chưa nghe rõ lời nói. Hãy thử lại hoặc nhập yêu cầu bằng bàn phím.",
        network: "Không kết nối được dịch vụ nhận giọng nói. Nội dung đã ghi nhận vẫn được giữ.",
      };
      setVoiceError(messages[event.error] || "Không nhận diện được giọng nói. Nội dung đã nhập vẫn được giữ.");
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      if (voiceSilenceTimerRef.current !== null) window.clearTimeout(voiceSilenceTimerRef.current);
      voiceSilenceTimerRef.current = null;
      setIsListening(false);
      voiceStatusRef.current = "off";
      setVoiceStatus("off");
      setInput(current => current.trim() ? current : speechBaseRef.current);
      setWakeRestartVersion(value => value + 1);
    };
    try { recognition.start(); }
    catch {
      recognitionRef.current = null;
      setIsListening(false);
      voiceStatusRef.current = "off";
      setVoiceStatus("off");
      setWakeRestartVersion(value => value + 1);
      setVoiceError("Không thể bắt đầu nhận giọng nói. Hãy thử lại hoặc nhập yêu cầu bằng bàn phím.");
    }
  };
  const voiceTurnBusy = isLoading && synced;
  useEffect(() => {
    if (!twoWayVoiceEnabled || voiceMuted || voiceInputFocused || !settingsReady || !isOpen || !synced || isLoading || pendingVoiceCommand || isSpeaking || isReadingAttachment || isViewingHistory || view !== "chat" || isSettingsDialogOpen || retryRef.current) return;
    const Recognition = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition;
    if (!Recognition) return;
    let stop: (() => void) | undefined;
    const begin = () => {
      if (!twoWayVoiceRef.current) return;
      stop = startTwoWayVoice({
        Recognition,
        onRecognitionChange: (next, previous) => {
          if (next) {
            recognitionRef.current = next;
            voiceStatusRef.current = "auto";
            setVoiceStatus("auto"); setIsListening(true);
          } else if (recognitionRef.current === previous) {
            recognitionRef.current = null;
            voiceStatusRef.current = "off";
            setVoiceStatus("off"); setIsListening(false);
          }
        },
        onTranscript: text => {
          if (!twoWayVoiceRef.current) return;
          setVoiceTranscript(text);
          setSpokenReplyText("");
          setSpokenWordCount(0);
        },
        onSubmit: text => { if (twoWayVoiceRef.current) { setVoiceTranscript(text); setPendingVoiceCommand(text); } },
        onError: code => {
          voiceBlockedRef.current = true;
          twoWayVoiceRef.current = false;
          setTwoWayVoiceEnabled(false);
          const messages: Record<string, string> = {
            "not-allowed": "Micro chưa được cấp quyền. Hãy cho phép dùng micro rồi bật lại chế độ 2 chiều.",
            "service-not-allowed": "Dịch vụ nhận giọng nói chưa được phép sử dụng.",
            "audio-capture": "Không tìm thấy micro. Hãy kết nối micro rồi thử lại.",
            network: "Không kết nối được dịch vụ nhận giọng nói. Hãy kiểm tra kết nối rồi thử lại.",
          };
          setVoiceError(messages[code] || "Không thể bật chế độ 2 chiều. Hãy thử lại.");
        },
      });
    };
    const cooldown = Math.max(0, 250 - (Date.now() - speechFinishedAtRef.current));
    const timer = cooldown ? window.setTimeout(begin, cooldown) : null;
    if (!cooldown) begin();
    return () => { if (timer !== null) window.clearTimeout(timer); stop?.(); };
  }, [twoWayVoiceEnabled, voiceMuted, voiceInputFocused, twoWayRestartVersion, settingsReady, isOpen, synced, isLoading, pendingVoiceCommand, isSpeaking, isReadingAttachment, isViewingHistory, view, isSettingsDialogOpen]);
  useEffect(() => {
    if (!settingsReady || !settings.wakeWordEnabled || twoWayVoiceEnabled || voiceBlockedRef.current || voiceTurnBusy || pendingVoiceCommand || isSpeaking || isViewingHistory || view !== "chat" || isSettingsDialogOpen) return;
    const contextError = voiceContextError();
    if (contextError) { setVoiceError(contextError); return; }
    const SpeechRecognition = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceError("Trình duyệt này chưa hỗ trợ nghe từ khóa “Hey Igen”. Bạn có thể dùng nút micro để đọc yêu cầu.");
      return;
    }
    let active = true;
    let paused = false;
    let ownedRecognition: SpeechRecognitionInstance | null = null;
    let restartTimer: number | null = null;
    let wakeText = "";
    let interimCommand = "";
    const spokenCommand = () => [commandTextRef.current, interimCommand].filter(Boolean).join(" ").trim();
    const cancelCommandTimer = () => {
      if (voiceSilenceTimerRef.current !== null) window.clearTimeout(voiceSilenceTimerRef.current);
      voiceSilenceTimerRef.current = null;
    };
    const submitCommand = () => {
      const text = spokenCommand();
      cancelCommandTimer();
      if (!text) return;
      const current = recognitionRef.current;
      recognitionRef.current = null;
      voiceStatusRef.current = "off";
      commandTextRef.current = "";
      interimCommand = "";
      commandResultIndexRef.current = null;
      setVoiceStatus("off");
      setIsListening(false);
      setInput(text);
      current?.stop();
      setPendingVoiceCommand(text);
    };
    const scheduleCommand = () => {
      cancelCommandTimer();
      if (!spokenCommand()) return;
      voiceSilenceTimerRef.current = window.setTimeout(submitCommand, 1400);
    };
    const openChat = () => {
      if (mode !== "popup") return;
      const panel = document.getElementById("erp-chatbot-panel") as (HTMLElement & { showPopover?: () => void }) | null;
      if (!panel) return;
      try { if (!panel.matches(":popover-open")) panel.showPopover?.(); } catch { /* The launcher remains available if popovers are unsupported. */ }
    };
    const begin = () => {
      if (!active || paused || recognitionRef.current) return;
      const awaitingCommand = voiceStatusRef.current === "command";
      const recognition = new SpeechRecognition();
      ownedRecognition = recognition;
      recognition.lang = "vi-VN";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognitionRef.current = recognition;
      voiceStatusRef.current = awaitingCommand ? "command" : "waiting";
      setVoiceStatus(awaitingCommand ? "command" : "waiting");
      setIsListening(awaitingCommand);
      recognition.onstart = () => setVoiceError("");
      recognition.onresult = event => {
        if (!active || recognitionRef.current !== recognition) return;
        let interim = "";
        for (let index = event.resultIndex; index < event.results.length; index++) {
          const result = event.results[index];
          const transcript = result[0].transcript.trim();
          if (!transcript) continue;
          if (voiceStatusRef.current === "waiting") {
            const heard = [wakeText, transcript].filter(Boolean).join(" ");
            if (result.isFinal) wakeText = heard.slice(-100);
            const remainder = commandAfterWakeWord(heard);
            if (remainder === null) continue;
            wakeText = "";
            voiceStatusRef.current = "command";
            commandTextRef.current = remainder;
            commandResultIndexRef.current = index;
            setVoiceStatus("command");
            setIsListening(true);
            setVoiceError("");
            openChat();
            setInput(remainder);
            if (result.isFinal) commandResultIndexRef.current = null;
            continue;
          }
          if (voiceStatusRef.current !== "command") continue;
          if (commandResultIndexRef.current === index) {
            const remainder = commandAfterWakeWord(transcript);
            if (remainder !== null) commandTextRef.current = remainder;
            if (result.isFinal) commandResultIndexRef.current = null;
          } else if (result.isFinal) {
            commandTextRef.current = [commandTextRef.current, transcript].filter(Boolean).join(" ");
          } else {
            interim = transcript;
          }
        }
        if (voiceStatusRef.current === "command") {
          interimCommand = interim;
          setInput(spokenCommand());
          scheduleCommand();
        }
      };
      recognition.onerror = event => {
        if (recognitionRef.current !== recognition || event.error === "aborted") return;
        const messages: Record<string, string> = {
          "not-allowed": "Micro chưa được cấp quyền. Hãy cho phép trình duyệt dùng micro rồi tắt, bật lại tùy chọn “Hey Igen”.",
          "service-not-allowed": "Dịch vụ nhận giọng nói của trình duyệt chưa được phép sử dụng.",
          "audio-capture": "Không tìm thấy micro. Hãy kết nối micro rồi bật lại tùy chọn “Hey Igen”.",
          "no-speech": "",
          network: "Không kết nối được dịch vụ nhận giọng nói. Hãy kiểm tra kết nối rồi bật lại tùy chọn “Hey Igen”.",
        };
        if (["not-allowed", "service-not-allowed", "audio-capture", "network"].includes(event.error)) {
          paused = true;
          recognitionRef.current = null;
          voiceStatusRef.current = "off";
          setVoiceStatus("off");
          setIsListening(false);
          setVoiceError(messages[event.error] || "Không nhận diện được giọng nói.");
        }
      };
      recognition.onend = () => {
        if (recognitionRef.current !== recognition) return;
        recognitionRef.current = null;
        if (!active || paused) return;
        if (voiceStatusRef.current === "command" && spokenCommand()) {
          submitCommand();
          return;
        }
        interimCommand = "";
        commandResultIndexRef.current = null;
        restartTimer = window.setTimeout(begin, 400);
      };
      try { recognition.start(); }
      catch {
        recognitionRef.current = null;
        voiceStatusRef.current = "off";
        setVoiceStatus("off");
        setVoiceError("Không thể bật micro tự động. Hãy kiểm tra quyền micro của trình duyệt rồi thử lại.");
      }
    };
    begin();
    return () => {
      active = false;
      if (restartTimer !== null) window.clearTimeout(restartTimer);
      cancelCommandTimer();
      const recognition = ownedRecognition;
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
        voiceStatusRef.current = "off";
        setVoiceStatus("off");
        setIsListening(false);
      }
      if (recognition) recognition.abort();
    };
  }, [settingsReady, settings.wakeWordEnabled, twoWayVoiceEnabled, voiceTurnBusy, pendingVoiceCommand, isSpeaking, isViewingHistory, view, isSettingsDialogOpen, mode, wakeRestartVersion]);
  const decide = (confirmed: boolean, message?: string) => {
    if (isViewingHistory || !lastReply?.action || isLoading || retryRef.current) return;
    stopReplySpeech();
    saveHistory([...messages, { role: "user", content: message ?? (confirmed ? "Xác nhận thực hiện." : "Hủy thao tác."), createdAt: new Date().toISOString() }]);
    void submitTurn({ conversationId, requestId: crypto.randomUUID(), mode: assistantMode, decision: { id: lastReply.action.id, confirmed, ...(confirmed && lastReply.action.requiresPassword ? { password } : {}) } });
  };
  const startNew = () => {
    const id = crypto.randomUUID();
    try { localStorage.setItem(conversationKey, id); localStorage.removeItem(requestKey); } catch { /* Keep in memory. */ }
    closeSpeech(); stopReplySpeech(); retryRef.current = null; setIsViewingHistory(false); setView("chat"); setConversationId(id); setSynced(false); setLastReply(null); setSelectedReferences({}); setReferenceSearches({}); saveHistory([activeWelcomeMessage], true); setError(""); setInput(""); setAttachment(null); setTableOriginalFile(null); setAttachmentSubmitted(false); setFileAttachment(null); setImageAttachments([]); setAttachmentError(""); setVoiceError("");
    onAssistantModeChange(assistantMode);
  };

  const displayMessages = messages.filter((message, index) => !(index === 0 && message.role === "assistant" && message.content === activeWelcomeMessage.content));
  const showReplyDetails = !revealingReply;
  const historyHasConversations = historyCategory === "qa" || historyCategory === "work";
  const currentConversationProject = projects.find(project => project.conversations.some(item => item.sourceConversationId === conversationId));
  const currentProjectConversation = currentConversationProject?.conversations.find(item => item.sourceConversationId === conversationId);
  const currentConversationSummary: AssistantConversationSummary = (() => {
    const existing = conversations.find(item => item.conversationId === conversationId);
    const firstUserMessage = displayMessages.find(item => item.role === "user")?.content?.trim() || "";
    const lastMessage = displayMessages[displayMessages.length - 1];
    const title =
      conversationPreferences[conversationId]?.title ||
      currentProjectConversation?.title ||
      existing?.title ||
      firstUserMessage.slice(0, 100) ||
      "Cuộc trò chuyện mới";
    return {
      conversationId,
      mode: existing?.mode ?? assistantMode,
      title,
      preview: existing?.preview || lastMessage?.content?.slice(0, 200) || firstUserMessage.slice(0, 200) || "",
      messageCount: existing?.messageCount ?? displayMessages.length,
      updatedAt: existing?.updatedAt || lastMessage?.createdAt || new Date().toISOString(),
    };
  })();
  const isCurrentConversationPinned = Boolean(conversationPreferences[conversationId]?.favorite);
  const historySearchTerm = historySearchQuery.trim();
  const visibleHistoryConversations = filterAssistantHistory(conversations, historyCategory);
  const historyCategoryLabel = assistantHistoryCategories.find(category => category.value === historyCategory)?.label ?? "Lịch sử";
  const changeView = (nextView: "chat" | "history" | "notebook" | "meeting" | "projects" | "tools" | "agents") => {
    if (nextView === "projects" && !canPersonalize) return;
    if (nextView === "projects") {
      setPendingProjectOpen(null);
      onAssistantModeChange("qa");
    }
    if (nextView !== "chat") { closeSpeech(); stopReplySpeech(); }
    if (nextView === "notebook" || nextView === "meeting" || nextView === "tools" || nextView === "projects" || nextView === "agents") {
      setMountedViews(current => current[nextView] ? current : { ...current, [nextView]: true });
    }
    setView(nextView);
  };
  const isProjectConversation = view === "chat" && Boolean(currentConversationProject);
  const isChatNavigationActive = view === "chat" && assistantMode === "qa" && !currentConversationProject;
  const isProjectsNavigationActive = view === "projects" || isProjectConversation;
  const openProjectsFromNavigation = () => {
    if (!canPersonalize) return;
    if (currentConversationProject) setSelectedProjectId(currentConversationProject.id);
    changeView("projects");
  };
  const openStudioTool = (toolId?: string) => {
    if (toolId && isAssistantVisualTool(toolId) && !canUseVisualTools) return;
    closeSpeech();
    stopReplySpeech();
    if (mode === "popup") setIsOpen(false);
    const params = new URLSearchParams({ sub: "ai-studio" });
    if (toolId) params.set("tool", toolId);
    const nextUrl = `/chien-dich-noi-dung?${params.toString()}`;
    window.history.pushState(null, "", nextUrl);
    window.dispatchEvent(new PopStateEvent("popstate"));
  };
  const openProjectCreate = () => {
    setSelectedProjectId(null);
    setProjectCreateRequest(request => request + 1);
    changeView("projects");
  };
  const uploadProjectFile = async (projectId: string, file: File) => {
    await projectSaveQueueRef.current;
    if (projectSaveFailedRef.current) {
      await assistantService.saveProjects(projectsRef.current, branchId);
      projectSaveFailedRef.current = false;
      try { localStorage.removeItem(`${projectsKey}:pendingSync`); } catch { /* Keep the current session usable. */ }
      setProjectsError("");
    }
    return assistantService.uploadProjectFile(projectId, file, branchId);
  };
  const moveConversationToProject = (conversation: AssistantConversationSummary, projectId: string) => {
    setProjects(moveAssistantConversationToProject(projects, conversation, projectId));
  };
  const toggleConversationFavorite = (conversation: AssistantConversationSummary, favorite: boolean) => {
    updateConversationPreference(conversation.conversationId, { favorite });
  };
  const renameAssistantConversation = (conversation: AssistantConversationSummary, title: string) => {
    updateConversationPreference(conversation.conversationId, { title });
    setConversations(current => current.map(item => item.conversationId === conversation.conversationId ? { ...item, title } : item));
    if (projectsRef.current.some(project => project.conversations.some(item => item.sourceConversationId === conversation.conversationId))) {
      setProjects(current => current.map(project => ({ ...project, conversations: project.conversations.map(item => item.sourceConversationId === conversation.conversationId ? { ...item, title } : item) })));
    }
  };
  const requestConversationDelete = (conversation: AssistantConversationSummary) => {
    setHistoryError("");
    setProjectsError("");
    setError("");
    setPendingConversationDelete({ ...conversation, title: conversationPreferencesRef.current[conversation.conversationId]?.title || conversation.title });
  };
  const openProjectConversation = (id: string) => {
    if (isLoading || retryRef.current) return;
    closeSpeech(); stopReplySpeech();
    setPendingProjectOpen({ conversationId: id, mode: "qa" });
    onAssistantModeChange("qa");
    setView("chat");
  };
  const startProjectConversation = (projectId: string, text: string) => {
    if (isLoading || retryRef.current) return;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const summary = text.trim() || (attachment ? `Tệp: ${attachment.fileName}` : fileAttachment ? `Tệp: ${fileAttachment.name}` : imageAttachments.length ? `${imageAttachments.length} ảnh đính kèm` : "Cuộc trò chuyện mới");
    setProjects(current => current.map(project => project.id === projectId ? {
      ...project,
      conversations: [{ id: crypto.randomUUID(), title: summary.slice(0, 100), preview: summary.slice(0, 6000), createdAt: now, updatedAt: now, sourceConversationId: id, sourceMode: "qa" }, ...project.conversations],
    } : project));
    setSelectedProjectId(projectId);
    setPendingProjectPrompt({ conversationId: id, text });
    onAssistantModeChange("qa");
    closeSpeech(); stopReplySpeech();
    setView("chat");
  };
  const sendProjectPrompt = (projectId: string) => {
    if (isViewingHistory || isLoading || !synced || isListening || isReadingAttachment || retryRef.current) return;
    if (!input.trim() && !attachment && !fileAttachment && !imageAttachments.length) return;
    if (settings.speakReplies) unlockAssistantSpeechPlayback();
    startProjectConversation(projectId, input.trim());
  };
  useEffect(() => {
    if (!pendingProjectPrompt || assistantMode !== "qa") return;
    if (conversationId !== pendingProjectPrompt.conversationId) {
      setConversationId(pendingProjectPrompt.conversationId);
      setSynced(false);
      setIsViewingHistory(false);
      setLastReply(null);
      setSelectedReferences({});
      setReferenceSearches({});
      return;
    }
    if (!synced || isLoading || isViewingHistory) return;
    setPendingProjectPrompt(null);
    void handleSend(pendingProjectPrompt.text);
  }, [pendingProjectPrompt, assistantMode, conversationId, synced, isLoading, isViewingHistory]);
  const openChatFeature = (action: ChatFeatureAction) => {
    if ("view" in action) {
      changeView(action.view);
      return;
    }
    if ("studioToolId" in action) {
      openStudioTool(action.studioToolId);
    }
  };
  const openMode = (nextMode: AssistantMode) => {
    changeView("chat");
    const scopedMode = quotationOnly ? "work" : nextMode;
    if (assistantMode !== scopedMode) onAssistantModeChange(scopedMode);
  };
  const openAssistantInput = () => {
    openMode("work");
    window.requestAnimationFrame(() => {
      logRef.current?.scrollTo({ top: 0 });
      inputRef.current?.focus({ preventScroll: true });
    });
  };
  const openSettings = () => {
    closeSpeech(); stopReplySpeech(); setConfigView("settings"); setIsSettingsDialogOpen(true);
  };
  const returnToPreviousPage = () => {
    closeSpeech(); stopReplySpeech();
    if (window.history.length > 1) window.history.back();
    else {
      window.history.replaceState(null, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  };
  const renderComposer = (placement: "landing" | "conversation", projectId?: string) => {
    const remainingFields = canPersonalize && assistantMode === "qa" ? templateFields.filter(field => input.includes(field)) : [];
    const hasPlaceholderHighlights = assistantMode === "qa" && hasSquareBracketPlaceholders(input);
    const showChatComposerActions = mode === "standalone" && assistantMode === "qa";
    const currentAttachmentName = attachment?.fileName || fileAttachment?.name || "";
    const isVideoAttachment = Boolean(fileAttachment && /\.(?:mp4|mov|webm|m4v)$/i.test(fileAttachment.name));
    const attachmentPreviewUrl = fileAttachment && attachmentPreview?.file === fileAttachment ? attachmentPreview.url : null;
    const attachmentAccept = ".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" + (assistantMode === "qa" ? ",.pdf,.docx,.txt,.png,.jpg,.jpeg,.webp,.mp4,.mov,.webm,.m4v,application/pdf,image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm" : ",.pdf,.docx,.txt,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp");
    const compactConversationComposer = placement === "conversation" && ((headerPanel && !fullscreen) || mode === "standalone");
    const compactPopupComposer = mode === "popup" && headerPanel && !fullscreen;
    const stackedLandingComposer = placement === "landing" && mode === "standalone" && !isStandaloneChatHome;
    const attachmentButton = <button ref={attachmentButtonRef} type="button" aria-label="Đính kèm tệp" aria-describedby={`erp-chatbot-file-help${attachmentError ? " erp-chatbot-file-error" : ""}`} disabled={legalMode || isLoading || !synced || isReadingAttachment || Boolean(retryRef.current)} onClick={() => attachmentInputRef.current?.click()} title="Tải tệp lên" className={cn("assistant-composer-tool flex size-9 shrink-0 items-center justify-center rounded-full border-0 bg-transparent hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-40", focusClass)}>
      <Plus className="size-5" aria-hidden="true" />
    </button>;
    const chatComposerActions = showChatComposerActions && <div role="group" aria-label="Công cụ trò chuyện" className="flex min-w-0 items-center gap-1">
      {attachmentButton}
      {canPersonalize && <AssistantPromptLibraryAction open={promptLibraryOpen} onClick={() => setPromptLibraryOpen(true)} />}
      <button
        type="button"
        disabled={isLoading || Boolean(retryRef.current)}
        aria-pressed={deepResearchEnabled}
        title={deepResearchEnabled ? "Nghiên cứu sâu: Đang bật" : "Nghiên cứu sâu"}
        aria-label={deepResearchEnabled ? "Tắt chế độ nghiên cứu sâu" : "Bật chế độ nghiên cứu sâu"}
        onClick={() => {
          setLegalConversation(null);
          setDeepResearchEnabled(current => !current);
          if (assistantMode !== "qa") onAssistantModeChange("qa");
        }}
        className={cn(
          "assistant-composer-tool flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 transition-colors disabled:cursor-not-allowed disabled:opacity-45",
          deepResearchEnabled
            ? "bg-primary/10 text-primary"
            : "bg-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-primary",
          focusClass,
        )}
      >
        <AssistantComposerPlaceholderIcon name="deep-research" />
      </button>
    </div>;
    const inputTypographyClass = placement === "landing" && isStandaloneChatHome ? "text-base leading-7 sm:text-lg" : "max-h-24 text-sm leading-6";
    return <div className={cn("space-y-2", placement === "landing" ? "w-full text-left assistant-landing-composer-wrap" : "mx-auto w-full max-w-4xl")}>
      {turnStatusPending && retryRef.current && <div className="space-y-1">
        <p role="status" aria-live="polite" className="text-pretty text-sm text-on-surface-variant">{turnStatusPending === "processing" ? "Yêu cầu vẫn đang được xử lý. Bạn chưa cần gửi lại." : "Chưa lấy được trạng thái yêu cầu. Mã yêu cầu cũ sẽ được giữ nguyên khi kiểm tra lại."}</p>
        <button type="button" onClick={() => { const pending = retryRef.current; if (pending) void submitTurn(pending, true); }} className={cn("rounded px-2 py-1 text-sm font-medium text-primary underline", focusClass)}>{turnStatusPending === "processing" ? "Kiểm tra trạng thái" : "Kiểm tra lại yêu cầu"}</button>
      </div>}
      {error && <div className="space-y-1">
        <p id="erp-chatbot-error" role="alert" className="text-pretty text-sm text-error">{error}</p>
        {!recoverableAttachmentError && <button type="button" onClick={() => { if (retryRef.current) void submitTurn(retryRef.current, true); else { setSynced(false); if (mode === "popup") { setIsOpen(false); document.getElementById("erp-chatbot-panel")?.hidePopover(); } } }} className={cn("rounded px-2 py-1 text-sm font-medium text-primary underline", focusClass)}>{retryRef.current ? "Kiểm tra lại yêu cầu" : mode === "popup" ? "Đóng và mở lại để tải" : "Thử tải lại"}</button>}
      </div>}
      <form data-has-attachment={Boolean(currentAttachmentName || imageAttachments.length || attachmentError || isReadingAttachment)} onSubmit={(event) => { event.preventDefault(); if (projectId) sendProjectPrompt(projectId); else void handleSend(); }} className={cn("border border-outline-variant bg-surface-container-lowest", placement === "landing" ? isStandaloneChatHome ? "assistant-landing-composer flex flex-col rounded-3xl p-3 shadow-sm sm:p-4" : stackedLandingComposer ? "assistant-landing-composer flex flex-col rounded-2xl px-3 py-2 shadow-sm" : "assistant-landing-composer flex flex-col rounded-3xl p-2.5 shadow-sm sm:p-3" : currentAttachmentName || imageAttachments.length || attachmentError || isReadingAttachment || compactConversationComposer || canAskLegal ? "assistant-conversation-composer flex flex-col items-stretch gap-1 rounded-2xl px-3 py-2 shadow-sm" : "assistant-conversation-composer flex items-center gap-1.5 rounded-full px-3 py-1.5 shadow-sm")}>
        {imageAttachments.length > 0 && <div className="mb-2 min-w-0">
          <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
            <p role="status" aria-live="polite" className="text-xs font-medium tabular-nums text-on-surface-variant">Ảnh đính kèm ({imageAttachments.length}/{maxAssistantConversationImageCount})</p>
            <p className="text-xs tabular-nums text-on-surface-variant">{(imageAttachments.reduce((total, file) => total + file.size, 0) / (1024 * 1024)).toFixed(1)} MB</p>
          </div>
          <ul aria-label="Ảnh đã chọn" className="flex max-h-44 flex-wrap gap-2 overflow-y-auto px-1">
            {imageAttachmentPreviews.map(({ file, url }, index) => <li key={`${file.name}-${file.lastModified}-${index}`} className="relative size-20 shrink-0 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low" title={file.name}>
              <img src={url} alt={`Xem trước ảnh ${file.name}`} className="size-full object-cover" />
              <button type="button" onClick={() => removeImageAttachment(file)} aria-label={`Xóa ảnh ${file.name}`} title={`Xóa ảnh ${file.name}`} className={cn("assistant-image-remove absolute right-1 top-1 flex size-6 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest/90 text-on-surface shadow-xs hover:bg-surface-container-high", focusClass)}>
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>)}
          </ul>
          {imageAttachments.length === 1 && <p className="mt-1.5 px-1 text-pretty text-xs text-on-surface-variant">Ảnh sẽ được gửi cùng tin nhắn, tối đa 20 MB.</p>}
        </div>}
        {attachmentPreviewUrl && fileAttachment && !isVideoAttachment && !attachment ? <div className="mb-2 flex items-center gap-2 px-1">
          <div className="relative size-20 shrink-0 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low" title={currentAttachmentName}>
            <img src={attachmentPreviewUrl} alt={`Xem trước ảnh ${currentAttachmentName}`} className="size-full object-cover" />
            <button type="button" onClick={removeAttachment} aria-label={`Xóa tệp ${currentAttachmentName}`} title="Xóa ảnh" className={cn("assistant-image-remove absolute right-1 top-1 flex size-6 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest/90 text-on-surface shadow-xs hover:bg-surface-container-high", focusClass)}>
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div> : currentAttachmentName && <div className="mb-2 min-w-0 max-w-full rounded-2xl border border-outline-variant bg-surface-container-low p-3 shadow-xs">
          {attachmentPreviewUrl && fileAttachment && <div className="mb-3 w-fit max-w-full overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
            <video src={attachmentPreviewUrl} controls playsInline preload="metadata" aria-label={`Xem trước video ${currentAttachmentName}`} className="max-h-32 w-56 max-w-full bg-surface-container-lowest object-contain">Trình duyệt không hỗ trợ xem video này.</video>
          </div>}
          <div className="flex min-w-0 items-start gap-2.5">
            <AssistantFileTypeIcon fileName={currentAttachmentName} className="mt-0.5 size-7 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="break-all text-sm font-medium text-on-surface">{currentAttachmentName}</p>
              <p className="text-pretty text-xs text-on-surface/70">{attachment ? `${attachment.rows.length} dòng · ${attachmentSubmitted ? "đã gửi cho trợ lý" : "sẵn sàng gửi"}` : "Tệp sẽ được đọc khi gửi"}</p>
            </div>
            <button type="button" onClick={removeAttachment} aria-label={`Xóa tệp ${currentAttachmentName}`} title="Xóa tệp" className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg hover:bg-surface-container-high", focusClass)}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          {attachment && <details className="mt-2 text-xs text-on-surface/80">
            <summary className={cn("w-fit cursor-pointer rounded-sm py-1 text-primary", focusClass)}>Xem toàn bộ bảng ({attachment.rows.length} dòng)</summary>
            <div className="mt-2 max-h-64 min-w-0 max-w-full overflow-auto rounded-lg border border-outline-variant bg-surface-container-lowest">
              <table className="min-w-full text-left text-xs">
                <caption className="sr-only">Bảng dữ liệu có {attachment.rows.length} dòng từ {attachment.fileName}</caption>
                <thead className="sticky top-0 bg-surface-container-low text-on-surface"><tr>{attachment.headers.map(header => <th key={header} scope="col" className="whitespace-nowrap px-2 py-1.5 font-medium">{header}</th>)}</tr></thead>
                <tbody>{attachment.rows.map((row, index) => <tr key={index} className="border-t border-outline-variant">{attachment.headers.map(header => <td key={header} className="max-w-64 whitespace-normal break-words px-2 py-1.5">{row[header]}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </details>}
        </div>}
        {canAskLegal && <div className="flex w-full flex-wrap items-center gap-2">
          <button type="button" aria-pressed={legalMode} disabled={isLoading || Boolean(retryRef.current) || Boolean(currentAttachmentName) || imageAttachments.length > 0 || isReadingAttachment}
            onClick={() => {
              setDeepResearchEnabled(false);
              setLegalConversation(legalMode ? null : conversationId);
              inputRef.current?.focus();
            }}
            className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50",
              legalMode ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface-variant hover:text-primary", focusClass)}>
            <Scale className="size-4" aria-hidden="true" />Hỏi về pháp luật
          </button>
          <span role="status" className="text-pretty text-xs text-on-surface-variant">
            {legalMode ? "Tra cứu kho chung và văn bản riêng của doanh nghiệp." : currentAttachmentName || imageAttachments.length ? "Gỡ tệp để bật tra cứu pháp luật." : ""}
          </span>
        </div>}
        {attachmentError && <p id="erp-chatbot-file-error" role="alert" className="text-pretty text-sm text-error">{attachmentError}</p>}
        {isReadingAttachment && <p role="status" className="text-sm text-on-surface/70">Đang đọc tệp…</p>}
        {showChatComposerActions && placement === "conversation" && !compactConversationComposer && chatComposerActions}
        {remainingFields.length > 0 && <div role="group" aria-label="Các vị trí cần điền" className="flex min-w-0 w-full gap-2 overflow-x-auto py-1">
          {remainingFields.map(field => <button key={field} type="button"
            className={cn("inline-flex min-h-9 shrink-0 items-center rounded-full border border-outline-variant bg-surface px-3 text-sm text-on-surface hover:bg-surface-container-high", focusClass)}
            onClick={() => {
              const start = input.indexOf(field);
              inputRef.current?.focus();
              inputRef.current?.setSelectionRange(start, start + field.length);
            }}>{field}</button>)}
        </div>}
        <label className="sr-only" htmlFor="erp-chatbot-input">Tin nhắn cho trợ lý ảo</label>
        <div className={cn("relative min-w-0 order-2", compactConversationComposer || stackedLandingComposer ? "w-full flex-none" : "flex-1")}>
          {hasPlaceholderHighlights && <div ref={inputHighlightRef} aria-hidden="true" className={cn("assistant-placeholder-highlight pointer-events-none absolute inset-0 select-none overflow-hidden whitespace-pre-wrap break-words px-2.5 py-1.5", inputTypographyClass)}>{renderPromptWithPlaceholderHighlights(input, { backgroundOnly: true })}</div>}
          <textarea ref={inputRef} id="erp-chatbot-input" rows={placement === "landing" ? isStandaloneChatHome ? 2 : 1 : 1} spellCheck={false} autoFocus={mode !== "standalone"} onKeyDown={event => { if ((Boolean(projectId) || placement === "conversation" || settings.enterToSend) && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} onScroll={event => { if (inputHighlightRef.current) inputHighlightRef.current.scrollTop = event.currentTarget.scrollTop; }} value={input} onChange={(event) => setInput(event.target.value)} placeholder={legalMode ? "Đặt câu hỏi về pháp luật…" : headerPanel && !fullscreen ? "" : placement === "landing" && isStandaloneChatHome ? "Hỏi tôi bất cứ điều gì" : promptPlaceholder} aria-describedby={["erp-chatbot-voice-help", (placement === "conversation" || Boolean(projectId)) && "erp-chatbot-keyboard-help", error && "erp-chatbot-error", voiceError && "erp-chatbot-voice-error"].filter(Boolean).join(" ")} className={cn("relative z-10 block w-full min-w-0 resize-none border-0 bg-transparent px-2.5 py-1.5 text-on-surface placeholder:text-on-surface/60 focus-visible:outline-none focus-visible:ring-0", hasPlaceholderHighlights && "assistant-placeholder-textarea", inputTypographyClass)} />
        </div>
        <input ref={attachmentInputRef} className="sr-only" type="file" accept={attachmentAccept} multiple={assistantMode === "qa"} aria-label={assistantMode === "qa" ? "Chọn tệp đính kèm, có thể chọn nhiều ảnh" : "Chọn tệp đính kèm"} aria-describedby={`erp-chatbot-file-help${attachmentError ? " erp-chatbot-file-error" : ""}`} aria-invalid={Boolean(attachmentError)} tabIndex={-1} onChange={event => { void selectAttachment(event.currentTarget.files || undefined); event.currentTarget.value = ""; }} />
        <div className={cn("assistant-composer-toolbar", placement === "landing" && (isStandaloneChatHome || mode === "popup" || stackedLandingComposer) ? cn("flex w-full items-center gap-1", isStandaloneChatHome ? "justify-between pt-2" : "justify-end pt-1") : compactConversationComposer ? "order-3 flex w-full items-center justify-between gap-1" : "order-3 flex items-center gap-1 shrink-0")}>
          {showChatComposerActions && (placement === "landing" || compactConversationComposer) && chatComposerActions}
          <div className={cn("flex shrink-0 items-center gap-1", compactPopupComposer && "w-full [&>button:nth-last-child(2)]:ml-auto")}>
            {!showChatComposerActions && attachmentButton}
            {canPersonalize && !headerPanel && !isStandaloneChatHome && assistantMode === "qa" && !showChatComposerActions && <AssistantPromptLibraryAction open={promptLibraryOpen} onClick={() => setPromptLibraryOpen(true)} />}
            <button type="button" onClick={toggleVoiceInput} aria-label={voiceStatus === "manual" ? "Dừng nhận giọng nói" : "Nhập yêu cầu bằng giọng nói"} aria-pressed={voiceStatus === "manual"} aria-describedby={voiceError ? "erp-chatbot-voice-error" : "erp-chatbot-voice-help"} disabled={isLoading || !synced || Boolean(retryRef.current)} title={voiceStatus === "manual" ? "Dừng và kiểm tra nội dung đã nhận" : "Nhập yêu cầu bằng giọng nói"} className={cn("assistant-composer-tool order-3 flex size-9 shrink-0 items-center justify-center rounded-full border-0 bg-transparent hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-40", focusClass)}>
              {voiceStatus === "manual" ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
            </button>
            {(isLoading || Boolean(revealingReply)) && !twoWayVoiceEnabled ? <button key="stop-generating" type="button" onClick={stopGenerating} aria-label="Ngừng tạo câu trả lời" title="Ngừng tạo câu trả lời" className={cn("order-4 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface-container-high text-on-surface transition-colors hover:bg-surface-container-highest", focusClass)}>
              <Square className="size-3.5 fill-current" aria-hidden="true" />
            </button> : (input.trim() || Boolean(attachment) || Boolean(fileAttachment) || imageAttachments.length > 0) && !twoWayVoiceEnabled ? <button key="send" type="submit" aria-label={isLoading ? "Đang chờ trợ lý trả lời" : "Gửi tin nhắn"} disabled={isLoading || !synced || isListening || isReadingAttachment || Boolean(retryRef.current)} className={cn("order-4 flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40", focusClass)}>
              <SendHorizontal className="size-4" aria-hidden="true" />
            </button> : <button key="two-way-voice" type="button" onClick={event => { event.preventDefault(); toggleTwoWayVoice(); }} aria-label={twoWayVoiceEnabled ? "Tắt chế độ 2 chiều" : "Bật chế độ 2 chiều"} aria-pressed={twoWayVoiceEnabled} aria-describedby={voiceError ? "erp-chatbot-voice-error" : "erp-chatbot-voice-help"} disabled={!twoWayVoiceEnabled && (isLoading || !synced || Boolean(retryRef.current))} title={twoWayVoiceEnabled ? "Tắt chế độ 2 chiều" : "Bật chế độ 2 chiều"} className={cn("assistant-composer-tool assistant-live-voice-button order-4 flex size-9 shrink-0 items-center justify-center rounded-full border-0 bg-primary text-on-primary hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40", focusClass)}>{twoWayVoiceEnabled ? <Square className="size-4" aria-hidden="true" /> : <AssistantLiveVoiceIcon />}</button>}
          </div>
        </div>
      </form>
      {(placement === "conversation" || projectId) && <p id="erp-chatbot-keyboard-help" className="sr-only">Nhấn Enter để gửi, Shift + Enter để xuống dòng.</p>}
      <p id="erp-chatbot-file-help" className="sr-only">Excel và CSV dùng cho nhập bảng, tối đa 100 dòng và 1 MB. Bạn có thể gửi PDF, DOCX, TXT hoặc ảnh kèm yêu cầu thao tác, tối đa 20 MB. Trong Trò chuyện, một ảnh tối đa 20 MB; nếu chọn nhiều ảnh, tối đa 10 ảnh, mỗi ảnh 10 MB và tổng dung lượng 50 MB. Video chỉ dùng trong Trò chuyện, tối đa 50 MB.</p>
      {voiceError && <p id="erp-chatbot-voice-error" role="alert" className="text-pretty text-sm text-error">{voiceError}</p>}
      {speechError && <p role="status" className="text-pretty text-sm text-error">{speechError}</p>}
      <p id="erp-chatbot-voice-help" role={voiceStatus !== "off" || twoWayVoiceEnabled ? "status" : undefined} className={cn("text-pretty text-xs text-on-surface-variant", voiceStatus === "off" && !twoWayVoiceEnabled && "sr-only")}>{twoWayVoiceEnabled ? isSpeaking ? "Đang đọc câu trả lời…" : isLoading || pendingVoiceCommand ? "Đang xử lý yêu cầu…" : retryRef.current ? "Đang chờ thử lại yêu cầu." : "Đang nghe. Dừng nói để gửi." : voiceStatus === "waiting" ? "Đang chờ “Hey Igen”. Hãy nói từ khóa rồi nêu yêu cầu." : voiceStatus === "command" ? "Đang nghe yêu cầu. Mình sẽ tự gửi khi bạn dừng nói." : voiceStatus === "manual" ? "Đang nghe tiếng Việt. Bấm micro để dừng và kiểm tra nội dung." : "Chế độ 2 chiều tự gửi khi bạn dừng nói và đọc câu trả lời có tính phí."}</p>
    </div>;
  };

  return <>
    {mode === "popup" && !headerPanel && <button
      ref={launcherRef}
      type="button"
      popoverTarget="erp-chatbot-panel"
      aria-label={isOpen ? "Thu gọn trợ lý ảo AI" : "Mở trợ lý ảo AI"}
      aria-description="Kéo thả để di chuyển, hoặc dùng phím mũi tên khi nút đang được chọn."
      aria-expanded={isOpen}
      aria-controls="erp-chatbot-panel"
      title="Trợ lý ảo AI"
      style={launcherPosition
        ? { left: launcherPosition.x, top: launcherPosition.y }
        : { bottom: "calc(1rem + env(safe-area-inset-bottom))", right: "calc(1rem + env(safe-area-inset-right))" }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const rect = event.currentTarget.getBoundingClientRect();
        launcherDragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, left: rect.left, top: rect.top, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={moveLauncher}
      onPointerUp={finishLauncherDrag}
      onPointerCancel={(event) => {
        finishLauncherDrag(event);
        suppressLauncherClickRef.current = false;
      }}
      onKeyDown={(event) => {
        const step = 16;
        const offsets: Record<string, LauncherPosition> = {
          ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 },
          ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step },
        };
        const offset = offsets[event.key];
        if (!offset) return;
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        const position = clampLauncherPosition({ x: rect.left + offset.x, y: rect.top + offset.y }, event.currentTarget.offsetWidth);
        launcherPositionRef.current = position;
        setLauncherPosition(position);
        try { localStorage.setItem(launcherStorageKey, JSON.stringify(position)); } catch { /* Movement still works for this session. */ }
      }}
      onClick={(event) => {
        if (suppressLauncherClickRef.current) {
          event.preventDefault();
          suppressLauncherClickRef.current = false;
        }
      }}
      className={cn("assistant-launcher-button fixed z-40 flex size-14 touch-none select-none items-center justify-center rounded-full border-2 border-primary bg-transparent text-on-surface shadow-[0_0_8px_1px_rgba(0,173,252,0.25)] cursor-grab active:cursor-grabbing", focusClass)}
    >
      {isOpen ? <X className="size-6" aria-hidden="true" /> : <AiAssistantIcon className="pointer-events-none size-10" />}
    </button>}
    <section
      id="erp-chatbot-panel"
      popover={mode === "popup" ? "manual" : undefined}
      role={mode === "popup" ? "dialog" : "region"}
      aria-labelledby="erp-chatbot-title"
      onToggle={mode === "popup" ? (event) => {
        const open = event.newState === "open";
        setIsOpen(open);
        if (open) event.currentTarget.querySelector<HTMLTextAreaElement | HTMLSelectElement>(view === "chat" ? "#erp-chatbot-input" : "select")?.focus({ preventScroll: true });
        if (!open) {
          closeSpeech(); stopReplySpeech();
          if (headerPanel) document.getElementById("header-assistant-trigger")?.focus({ preventScroll: true });
        }
      } : undefined}
      data-fullscreen={mode === "popup" && fullscreen}
      data-standalone={mode === "standalone"}
      data-chat-home={isStandaloneChatHome}
      data-header-panel={headerPanel}
      className="assistant-workspace m-0 overflow-hidden rounded-2xl border border-outline-variant bg-surface p-0 text-on-surface shadow-2xl"
    >
      <div className="flex h-full min-h-0 flex-col">
        {mode === "standalone" ? <h2 id="erp-chatbot-title" className="sr-only">{quotationOnly ? "Trợ lý Báo giá" : "Trợ lý ảo AI"}</h2> : <header className={cn("flex shrink-0 items-center justify-between border-b-2 py-2.5", headerPanel ? "assistant-popup-header gap-1 border-outline-variant px-3 text-on-surface" : "gap-2 border-outline-variant bg-surface-container-lowest px-4")}>
          <div className={cn("flex min-w-0 items-center", headerPanel ? "h-8 shrink-0 gap-2" : "gap-3")}>
            <AssistantHeaderAvatar />
            <div className={cn("flex min-w-0 items-center gap-1", headerPanel && "h-8")}>
              <h2 id="erp-chatbot-title" className={cn(headerPanel ? "shrink-0 whitespace-nowrap text-base font-semibold leading-5 text-on-surface" : "text-balance truncate text-lg font-bold text-on-surface")}>iGen AI</h2>
              <span role="img" aria-label="Trợ lý iGen đã xác minh" title="Trợ lý iGen đã xác minh" className="inline-flex size-5 shrink-0 items-center justify-center"><AssistantVerifiedBadge /></span>
            </div>
            {headerPanel && <StyledSelect value={assistantMode} options={assistantHeaderOptions} onChange={value => openMode(value as AssistantMode)} ariaLabel={`Chế độ iGen AI: ${assistantMode === "work" ? "Thao tác" : "Hỏi đáp"}`} menuLabel="Chọn chế độ" className="h-7 w-7 shrink-0 justify-center gap-0 rounded-md border-0 bg-transparent px-0 text-primary hover:bg-primary/10 [&>span]:sr-only" menuClassName="min-w-36 rounded-lg [&_[role=option]]:rounded-md" />}
          </div>
          <div className={cn("flex shrink-0 items-center text-primary", headerPanel ? "gap-0.5" : "gap-1")}>
            {headerPanel && <button type="button" aria-label="Lịch sử trò chuyện" title="Lịch sử trò chuyện" aria-pressed={view === "history"} onClick={() => changeView(view === "history" ? "chat" : "history")} className={cn("flex size-8 items-center justify-center rounded-lg hover:bg-primary/10", focusClass)}><History className="size-4" aria-hidden="true" /></button>}
            {isSpeaking && <><span role="status" className="sr-only">Đang tạo hoặc phát câu trả lời thành tiếng.</span><button type="button" aria-label="Dừng đọc câu trả lời" title="Dừng đọc câu trả lời" aria-pressed="true" onClick={stopReplySpeech} className={cn("flex items-center justify-center", headerPanel ? "size-8 rounded-lg hover:bg-primary/10" : "size-10 rounded-xl hover:bg-surface-container-high", focusClass)}><VolumeX className="size-4" aria-hidden="true" /></button></>}
            {mode === "popup" && <button type="button" aria-label={fullscreen ? "Thu về cửa sổ lớn" : "Mở toàn màn hình"} aria-pressed={fullscreen} onClick={() => setFullscreen(value => !value)} className={cn("hidden items-center justify-center sm:flex", headerPanel ? "size-8 rounded-lg hover:bg-primary/10" : "size-10 rounded-xl hover:bg-surface-container-high", focusClass)}>{fullscreen ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}</button>}
            <button type="button" aria-label="Bắt đầu cuộc trò chuyện mới" title="Bắt đầu cuộc trò chuyện mới" disabled={isLoading || Boolean(retryRef.current) || messages.length <= 1} onClick={startNew} className={cn("flex items-center justify-center disabled:cursor-not-allowed disabled:opacity-40", headerPanel ? "size-8 rounded-lg hover:bg-primary/10" : "size-10 rounded-xl hover:bg-surface-container-high", focusClass)}>
              <MessageSquarePlus className="size-4" aria-hidden="true" />
            </button>
            {mode === "popup" ? <button type="button" popoverTarget="erp-chatbot-panel" popoverTargetAction="hide" aria-label="Thu gọn cửa sổ trò chuyện" className={cn("flex items-center justify-center", headerPanel ? "size-8 rounded-lg hover:bg-primary/10" : "size-10 rounded-xl hover:bg-surface-container-high", focusClass)}>
              <X className="size-5" aria-hidden="true" />
            </button> : <button type="button" onClick={returnToPreviousPage} aria-label="Quay lại trang trước" title="Quay lại trang trước" className={cn("flex size-10 items-center justify-center rounded-xl hover:bg-surface-container-high", focusClass)}>
              <X className="size-5" aria-hidden="true" />
            </button>}
          </div>
        </header>}
        <div className="assistant-workspace-columns flex min-h-0 flex-1">
          {!quotationOnly && <aside aria-label="Điều hướng trợ lý" className={cn("assistant-sidebar assistant-reference-sidebar shrink-0 flex-col border-r border-surface-container-lowest bg-surface-container-lowest p-2", sidebarCollapsed && "is-collapsed")}>
            <div className="assistant-sidebar-header relative mb-1 flex h-11 items-center justify-between gap-1.5">
              <button type="button" aria-label={sidebarCollapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"} title={sidebarCollapsed ? undefined : "Thu gọn thanh bên"} data-sidebar-tooltip="Mở rộng thanh bên" aria-expanded={!sidebarCollapsed} aria-controls="assistant-sidebar-navigation" onClick={() => setSidebarCollapsed(value => !value)} className={cn("assistant-sidebar-tool assistant-sidebar-collapse flex items-center justify-center rounded-lg hover:bg-surface-container-low", focusClass)}><AssistantSidebarToggleIcon collapsed={sidebarCollapsed} /></button>
              {!sidebarCollapsed && <GlobalSidebarSearch
                items={[
                  { id: "assistant-chat", label: "Trò chuyện", keywords: "chat hoi dap qa", onSelect: () => openMode("qa") },
                  { id: "assistant-notebook", label: "Notebook", keywords: "so tay ghi chu tai lieu", onSelect: () => changeView("notebook") },
                  { id: "assistant-meeting", label: "Ghi chép cuộc họp", keywords: "meeting bien ban cuoc hop", onSelect: () => changeView("meeting") },
                  { id: "assistant-igenai", label: "Trợ lý iGenAI", keywords: "igen ai thao tac cong viec", onSelect: openAssistantInput },
                  ...(canPersonalize && mode === "standalone" ? [{ id: "assistant-projects", label: "Dự án", keywords: "project thu muc", onSelect: openProjectsFromNavigation }] : []),
                  { id: "assistant-tools", label: "Công cụ", keywords: "tools tien ich", onSelect: () => changeView("tools") },
                  ...(mode === "standalone" ? [{ id: "assistant-agents", label: "Trợ lý AI", keywords: "agent bot", onSelect: () => changeView("agents") }] : []),
                  { id: "assistant-history", label: "Lịch sử", keywords: "history cuoc tro chuyen", onSelect: () => { if (mode === "standalone" && view === "meeting") setHistoryCategory("meeting"); changeView("history"); } },
                ]}
              />}
            </div>
            <nav id="assistant-sidebar-navigation" className="assistant-sidebar-navigation flex flex-col gap-1 py-1" aria-label="Chế độ trợ lý">
              <button type="button" aria-label="Trò chuyện" data-sidebar-tooltip="Trò chuyện" aria-current={isChatNavigationActive ? "page" : undefined} onClick={() => openMode("qa")} className={cn("assistant-side-item", isChatNavigationActive && "is-active", focusClass)}><AssistantRailIcon name="chat" active={isChatNavigationActive} /><span className="assistant-side-label" aria-hidden={sidebarCollapsed}>Trò chuyện</span></button>
              <button type="button" aria-label="Notebook" data-sidebar-tooltip="Notebook" aria-current={view === "notebook" ? "page" : undefined} onClick={() => changeView("notebook")} className={cn("assistant-side-item", view === "notebook" && "is-active", focusClass)}><AssistantRailIcon name="notebook" active={view === "notebook"} /><span className="assistant-side-label" aria-hidden={sidebarCollapsed}>Notebook</span></button>
              <button type="button" aria-label="Ghi chép cuộc họp" data-sidebar-tooltip="Ghi chép cuộc họp" aria-current={view === "meeting" ? "page" : undefined} onClick={() => changeView("meeting")} className={cn("assistant-side-item", view === "meeting" && "is-active", focusClass)}><AssistantRailIcon name="meeting" active={view === "meeting"} /><span className="assistant-side-label" aria-hidden={sidebarCollapsed}>Ghi chép cuộc họp</span></button>
              <button type="button" aria-label="Trợ lý iGenAI" data-sidebar-tooltip="Trợ lý iGenAI" aria-current={view === "chat" && assistantMode === "work" ? "page" : undefined} onClick={openAssistantInput} className={cn("assistant-side-item", view === "chat" && assistantMode === "work" && "is-active", focusClass)}><AssistantRailIcon name="assistant" active={view === "chat" && assistantMode === "work"} /><span className="assistant-side-label" aria-hidden={sidebarCollapsed}>Trợ lý iGenAI</span></button>
              {canPersonalize && mode === "standalone" && <button type="button" aria-label="Dự án" data-sidebar-tooltip="Dự án" aria-current={isProjectsNavigationActive ? "page" : undefined} onClick={openProjectsFromNavigation} className={cn("assistant-side-item", isProjectsNavigationActive && "is-active", focusClass)}><AssistantRailIcon name="project" active={isProjectsNavigationActive} /><span className="assistant-side-label" aria-hidden={sidebarCollapsed}>Dự án</span></button>}
              <button type="button" aria-label="Công cụ trợ lý" data-sidebar-tooltip="Công cụ" aria-current={view === "tools" ? "page" : undefined} onClick={() => changeView("tools")} className={cn("assistant-side-item", view === "tools" && "is-active", focusClass)}><AssistantRailIcon name="tools" active={view === "tools"} /><span className="assistant-side-label" aria-hidden={sidebarCollapsed}>Công cụ</span></button>
              {mode === "standalone" && <button type="button" aria-label="Trợ lý AI" data-sidebar-tooltip="Trợ lý AI" aria-current={view === "agents" ? "page" : undefined} onClick={() => changeView("agents")} className={cn("assistant-side-item", view === "agents" && "is-active", focusClass)}><AssistantRailIcon name="agents" active={view === "agents"} /><span className="assistant-side-label" aria-hidden={sidebarCollapsed}>Trợ lý AI</span></button>}
              <button type="button" aria-label="Cài đặt trợ lý" data-sidebar-tooltip="Cài đặt" aria-haspopup="dialog"
                aria-expanded={isSettingsDialogOpen} aria-controls="assistant-settings-dialog" onClick={openSettings}
                className={cn("assistant-side-item", isSettingsDialogOpen && "is-active", focusClass)}>
                <Settings2 className="size-5 shrink-0" aria-hidden="true" />
                <span className="assistant-side-label" aria-hidden={sidebarCollapsed}>Cài đặt</span>
              </button>
              <div className="assistant-sidebar-history relative flex w-full items-center gap-0.5">
                <button type="button" aria-label="Lịch sử trò chuyện" data-sidebar-tooltip="Lịch sử" aria-current={view === "history" ? "page" : undefined} onClick={() => { if (mode === "standalone" && view === "meeting") setHistoryCategory("meeting"); changeView("history"); }} className={cn("assistant-side-item min-w-0 flex-1", view === "history" && "is-active", focusClass)}><AssistantRailIcon name="history" active={view === "history"} /><span className="assistant-side-label" aria-hidden={sidebarCollapsed}>Lịch sử</span></button>
                {!sidebarCollapsed && <AssistantQuickHistoryDropdown key={String(canUseVisualTools)} canUseVisualTools={canUseVisualTools} branchId={branchId} historyReload={historyReload} conversationPreferences={conversationPreferences} projects={projects} projectsLocked={!canPersonalize || mode !== "standalone"} onToggleFavorite={toggleConversationFavorite} onRenameConversation={renameAssistantConversation} onDeleteConversation={requestConversationDelete} onMoveConversation={moveConversationToProject} onOpenProjects={openProjectCreate} onOpenConversation={(conv) => { openPreviousConversation(conv); }} onOpenStudio={() => openStudioTool()} onOpenHistory={() => { setHistorySearchQuery(""); if (mode === "standalone" && view === "meeting") setHistoryCategory("meeting"); changeView("history"); }} />}
              </div>
            </nav>
          </aside>}
          <div className="assistant-content-panel relative flex min-h-0 min-w-0 flex-1 flex-col">
            {mode === "standalone" && (isSpeaking || view === "chat") && <div className="assistant-reference-top-actions flex items-center gap-1.5">
              {isSpeaking && <button type="button" aria-label="Dừng đọc câu trả lời" title="Dừng đọc câu trả lời" onClick={stopReplySpeech} className={cn("flex size-9 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:border-primary hover:text-primary", focusClass)}><VolumeX className="size-4" aria-hidden="true" /></button>}
              {view === "chat" && <>
                <AssistantChatHeaderActions
                  conversation={currentConversationSummary}
                  messages={displayMessages}
                  branchId={branchId}
                  projects={projects}
                  projectsLocked={!canPersonalize || mode !== "standalone"}
                  isPinned={isCurrentConversationPinned}
                  disabled={isLoading || Boolean(retryRef.current) || Boolean(deletingConversationId)}
                  onRename={renameAssistantConversation}
                  onTogglePin={toggleConversationFavorite}
                  onMoveToProject={moveConversationToProject}
                  onOpenProjects={openProjectCreate}
                  onDelete={requestConversationDelete}
                />
                <button type="button" aria-label="Bắt đầu cuộc trò chuyện mới" title="Trò chuyện mới" disabled={isLoading || Boolean(retryRef.current) || messages.length <= 1} onClick={startNew} className={cn("flex size-9 cursor-pointer items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors hover:border-primary hover:bg-surface-container-low hover:text-primary disabled:cursor-not-allowed disabled:opacity-45", focusClass)}><AssistantNewChatIcon /></button>
              </>}
            </div>}
            {!quotationOnly && <nav aria-label="Chế độ trợ lý" className="assistant-mobile-mode-nav flex shrink-0 gap-1 overflow-x-auto border-b border-outline-variant bg-surface-container-lowest p-2">
              <button type="button" aria-pressed={isChatNavigationActive} onClick={() => openMode("qa")} className={cn("min-w-0 flex-1 rounded-xl px-2 py-2 text-sm", isChatNavigationActive && "bg-surface-container-high font-semibold", focusClass)}><span className="inline-flex items-center justify-center gap-1.5"><MessageSquare className="size-4 shrink-0" aria-hidden="true" />Trò chuyện</span></button>
              <button type="button" aria-pressed={view === "notebook"} onClick={() => changeView("notebook")} className={cn("min-w-0 flex-1 rounded-xl px-2 py-2 text-sm", view === "notebook" && "bg-surface-container-high font-semibold", focusClass)}><span className="inline-flex items-center justify-center gap-1.5"><AssistantRailIcon name="notebook" active={view === "notebook"} />Notebook</span></button>
              <button type="button" aria-pressed={view === "meeting"} onClick={() => changeView("meeting")} className={cn("min-w-0 flex-1 rounded-xl px-2 py-2 text-sm", view === "meeting" && "bg-surface-container-high font-semibold", focusClass)}><span className="inline-flex items-center justify-center gap-1.5"><AssistantRailIcon name="meeting" active={view === "meeting"} />Ghi chép cuộc họp</span></button>
              <button type="button" aria-pressed={view === "chat" && assistantMode === "work"} onClick={openAssistantInput} className={cn("min-w-0 flex-1 rounded-xl px-2 py-2 text-sm", view === "chat" && assistantMode === "work" && "bg-surface-container-high font-semibold", focusClass)}><span className="inline-flex items-center justify-center gap-1.5"><AssistantRailIcon name="assistant" active={view === "chat" && assistantMode === "work"} />Trợ lý iGenAI</span></button>
              {canPersonalize && mode === "standalone" && <button type="button" aria-pressed={isProjectsNavigationActive} onClick={openProjectsFromNavigation} className={cn("min-w-0 flex-1 rounded-xl px-2 py-2 text-sm", isProjectsNavigationActive && "bg-surface-container-high font-semibold", focusClass)}><span className="inline-flex items-center justify-center gap-1.5"><AssistantRailIcon name="project" active={isProjectsNavigationActive} />Dự án</span></button>}
              <button type="button" aria-pressed={view === "tools"} onClick={() => changeView("tools")} className={cn("min-w-0 flex-1 rounded-xl px-2 py-2 text-sm", view === "tools" && "bg-surface-container-high font-semibold", focusClass)}><span className="inline-flex items-center justify-center gap-1.5"><AssistantRailIcon name="tools" active={view === "tools"} />Công cụ</span></button>
              {mode === "standalone" && <button type="button" aria-pressed={view === "agents"} onClick={() => changeView("agents")} className={cn("min-w-0 flex-1 rounded-xl px-2 py-2 text-sm", view === "agents" && "bg-surface-container-high font-semibold", focusClass)}><span className="inline-flex items-center justify-center gap-1.5"><AssistantRailIcon name="agents" active={view === "agents"} />Trợ lý AI</span></button>}
              <button type="button" aria-pressed={view === "history"} onClick={() => { if (mode === "standalone" && view === "meeting") setHistoryCategory("meeting"); changeView("history"); }} className={cn("min-w-0 flex-1 rounded-xl px-2 py-2 text-sm", view === "history" && "bg-surface-container-high font-semibold", focusClass)}><span className="inline-flex items-center justify-center gap-1.5"><History className="size-4 shrink-0" aria-hidden="true" />Lịch sử</span></button>
              <button type="button" aria-haspopup="dialog" aria-expanded={isSettingsDialogOpen} aria-controls="assistant-settings-dialog" onClick={openSettings} className={cn("min-w-0 flex-1 rounded-xl px-1 py-2 text-sm", isSettingsDialogOpen && "bg-surface-container-high font-semibold", focusClass)}><span className="inline-flex items-center justify-center gap-1.5"><Settings2 className="size-4 shrink-0" aria-hidden="true" />Cài đặt</span></button>
            </nav>}
            <div hidden={view !== "notebook"} className={cn("min-h-0 flex-1 flex-col", view === "notebook" && "flex")}>
              <AssistantNotebook canUseVisualTools={canUseVisualTools} active={view === "notebook"} greetingName={creatorName} />
            </div>
            <div hidden={view !== "meeting"} className={cn("min-h-0 flex-1 flex-col", view === "meeting" && "flex")}>
              <AssistantMeetingNotes standalone={mode === "standalone"} storageScope={storageScope} />
            </div>
            <div hidden={view !== "tools"} className={cn("min-h-0 flex-1 flex-col", view === "tools" && "flex")}>
              <AssistantTools branchId={branchId} />
            </div>
            {mode === "standalone" && <div hidden={view !== "agents"} className={cn("min-h-0 flex-1 flex-col", view === "agents" && "flex")}>
              <AssistantAgents storageScope={storageScope} creatorName={creatorName} />
            </div>}
            {canPersonalize && mode === "standalone" && view === "projects" && <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {projectsError && <p role="alert" className="mx-auto w-full max-w-5xl px-4 py-2 text-sm text-error">{projectsError}</p>}
              {projectsReady ? <AssistantProjectWorkspace projects={projects} onProjectsChange={setProjects} selectedId={selectedProjectId} onSelect={setSelectedProjectId} createRequest={projectCreateRequest} onCreateRequestHandled={() => setProjectCreateRequest(0)} onOpenConversation={openProjectConversation} onDeleteConversation={requestProjectConversationDelete} composer={selectedProjectId ? renderComposer("landing", selectedProjectId) : undefined} onUploadFile={uploadProjectFile} branchId={branchId} /> : <p role="status" className="p-6 text-sm text-on-surface-variant">Đang tải dự án…</p>}
            </div>}
            <div hidden={view !== "history"} className={cn("min-h-0 flex-1 flex-col bg-surface-container-lowest", view === "history" && "flex")}>
              <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-outline-variant bg-surface-container-lowest px-4 py-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-balance text-sm font-semibold">Lịch sử</h3>
                  <p className="text-pretty text-xs text-on-surface/70">Xem lại nội dung theo từng loại hoạt động.</p>
                </div>
                {historyHasConversations && <label className="relative min-w-0 flex-1 sm:max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" aria-hidden="true" />
                  <span className="sr-only">Tìm trong lịch sử trò chuyện</span>
                  <input
                    type="search"
                    value={historySearchQuery}
                    maxLength={120}
                    onChange={event => setHistorySearchQuery(event.currentTarget.value)}
                    placeholder="Tìm tiêu đề hoặc nội dung"
                    className={cn("min-h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest pl-9 pr-3 text-sm text-on-surface placeholder:text-on-surface-variant", focusClass)}
                  />
                </label>}
                {historyHasConversations && <button hidden type="button" aria-label={`Tải lại lịch sử ${historyCategoryLabel}`} title="Tải lại" onClick={() => setHistoryReload(value => value + 1)} disabled={historyLoading || historyLoadingMore} className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl hover:bg-surface-container-high disabled:opacity-40", focusClass)}>
                  <RefreshCw className="size-4" aria-hidden="true" />
                </button>}
              </header>
              <AssistantHistoryTabs value={historyCategory} onChange={setHistoryCategory} showMeeting={mode === "standalone"} />
              <div aria-busy={historyHasConversations && historyLoading} className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain bg-surface-container-lowest px-4", !historyHasConversations && "flex flex-col")}>
                {historyCategory === "studio" && <AssistantStudioHistory canUseVisualTools={canUseVisualTools} onOpen={() => openStudioTool()} onStart={() => openStudioTool()} />}
                {!historyHasConversations && historyCategory !== "studio" && <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-4 py-8 text-center"><p className="text-pretty text-sm text-on-surface-variant">Lịch sử {historyCategoryLabel} sẽ xuất hiện khi tính năng này được kết nối.</p><button type="button" onClick={() => changeView(historyCategory === "notebook" || historyCategory === "meeting" || historyCategory === "tools" ? historyCategory : "chat")} className={cn("min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary/90", focusClass)}>Mở {historyCategoryLabel}</button></div>}
                {historyHasConversations && historyLoading && <p role="status" className="p-3 text-sm text-on-surface/70">Đang tải lịch sử {historyCategoryLabel.toLowerCase()}…</p>}
                {historyHasConversations && historyError && <div className="space-y-2 p-3"><p role="alert" className="text-pretty text-sm text-error">{historyError}</p><button type="button" onClick={() => setHistoryReload(value => value + 1)} className={cn("rounded-xl border border-outline-variant px-3 py-2 text-sm", focusClass)}>Thử tải lại</button></div>}
                {historyHasConversations && !historyLoading && !historyError && visibleHistoryConversations.length === 0 && <div className="space-y-3 p-3">
                  <p role={historySearchTerm.length === 1 ? "status" : undefined} className="text-sm">{historySearchTerm.length === 1 ? "Nhập thêm ký tự để tìm trong lịch sử." : historySearchTerm ? "Không tìm thấy cuộc trò chuyện phù hợp." : `Chưa có phiên ${historyCategoryLabel.toLowerCase()} nào trong danh sách đã tải.`}</p>
                  {!historySearchTerm && <button type="button" onClick={() => openMode(historyCategory === "qa" ? "qa" : "work")} className={cn("rounded-xl bg-primary px-3 py-2 text-sm text-on-primary hover:bg-primary/90", focusClass)}>Bắt đầu {historyCategoryLabel.toLowerCase()}</button>}
                </div>}
                {historyHasConversations && (isLoading || retryRef.current) && <p role="status" className="p-3 text-pretty text-sm text-on-surface/70">Đợi yêu cầu hiện tại hoàn tất hoặc kiểm tra lại trước khi mở một phiên khác.</p>}
                {historyHasConversations && visibleHistoryConversations.length > 0 && <ul className="divide-y divide-outline-variant" aria-label={`Danh sách lịch sử ${historyCategoryLabel.toLowerCase()}`}>
              {visibleHistoryConversations.map(conversation => {
  const displayConversation = { ...conversation, title: conversationPreferences[conversation.conversationId]?.title || conversation.title };
  const isFavorite = Boolean(conversationPreferences[conversation.conversationId]?.favorite);
  return (
    <li key={conversation.conversationId} className="flex items-center gap-2">
      <button type="button" disabled={isLoading || Boolean(retryRef.current) || Boolean(deletingConversationId)} onClick={() => openPreviousConversation(displayConversation)} className={cn("min-w-0 flex-1 bg-transparent px-1 py-4 text-left hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-50", focusClass)}>
        <span className="flex items-start justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            <span className="line-clamp-2 min-w-0 text-sm font-semibold">{displayConversation.title}</span>
            {isFavorite && <Star className="size-3.5 shrink-0 fill-current text-favorite" aria-hidden="true" />}
          </span>
          <time className="shrink-0 text-xs tabular-nums text-on-surface/70" dateTime={conversation.updatedAt}>{formatConversationTime(conversation.updatedAt)}</time>
        </span>
        <span className="mt-1 block line-clamp-2 text-pretty text-sm text-on-surface/80">{stripMarkdownForPreview(conversation.preview) || "Chưa có nội dung tin nhắn."}</span>
        <span className="mt-2 block text-xs tabular-nums text-on-surface/70">{conversation.messageCount} tin nhắn · {conversation.mode === "qa" ? "Trò chuyện" : "Thao tác"}</span>
      </button>
      <AssistantConversationActionsMenu conversation={displayConversation} projects={projects} projectsLocked={!canPersonalize || mode !== "standalone"} isFavorite={isFavorite} onMove={moveConversationToProject} onOpenProjects={openProjectCreate} onToggleFavorite={toggleConversationFavorite} onRename={renameAssistantConversation} onDelete={requestConversationDelete} />
    </li>
  );
})}
                </ul>}
                {historyHasConversations && historyCursor && !historyLoading && <div className="flex justify-center p-3">
                  <button type="button" onClick={() => void loadOlderConversations()} disabled={historyLoadingMore} className={cn("rounded-xl border border-outline-variant px-4 py-2 text-sm hover:bg-surface-container-low disabled:opacity-50", focusClass)}>{historyLoadingMore ? "Đang tải…" : "Tải thêm phiên cũ"}</button>
                </div>}
              </div>
            </div>
            <ConfirmDialog isOpen={Boolean(pendingConversationDelete)} isSubmitting={Boolean(deletingConversationId)} title="Xóa phiên trò chuyện?" description={`Tin nhắn và ngữ cảnh riêng của phiên “${pendingConversationDelete?.title || "này"}” sẽ bị xóa vĩnh viễn.`} confirmLabel="Xóa phiên" onClose={() => setPendingConversationDelete(null)} onConfirm={deleteConversation} />
            <div hidden={view !== "chat"} className={cn("min-h-0 flex-1 flex-col", view === "chat" && "flex")}>
              {currentConversationProject && <nav aria-label="Đường dẫn cuộc trò chuyện trong dự án" className="flex min-w-0 shrink-0 items-center gap-2 overflow-hidden border-b border-outline-variant bg-surface-container-lowest px-4 py-2 text-sm">
                <button type="button" onClick={() => { setSelectedProjectId(null); changeView("projects"); }} className={cn("shrink-0 rounded-md font-medium text-on-surface-variant hover:text-primary", focusClass)}>Dự án</button>
                <ChevronRight className="size-3 shrink-0 text-on-surface-variant" aria-hidden="true" />
                <button type="button" onClick={() => { setSelectedProjectId(currentConversationProject.id); changeView("projects"); }} aria-label={`Mở dự án ${currentConversationProject.name}`} className={cn("inline-flex min-w-0 items-center gap-2 rounded-md font-medium text-on-surface-variant hover:text-primary", focusClass)}>
                  <AssistantProjectIcon icon={currentConversationProject.icon} tone={currentConversationProject.tone} />
                  <span className="truncate">{currentConversationProject.name}</span>
                </button>
                <ChevronRight className="size-3 shrink-0 text-on-surface-variant" aria-hidden="true" />
                <span aria-current="page" className="min-w-0 truncate font-medium text-on-surface">{currentProjectConversation?.title || "Cuộc trò chuyện"}</span>
              </nav>}
              {isViewingHistory && <div ref={historyBannerRef} tabIndex={-1} className={cn("shrink-0 border-b border-outline-variant bg-surface-container-low px-4 py-2 text-center", focusClass)}>
                <p className="text-pretty text-sm">Đang xem lại phiên cũ. Phiên này ở chế độ chỉ đọc.</p>
              </div>}
              {isWelcomeScreen && !twoWayVoiceEnabled ? headerPanel ? <div ref={logRef} className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-surface-container-lowest", fullscreen ? "justify-center px-4 py-8 sm:px-8" : "justify-end gap-4 p-4")}>
                <div className={cn("mx-auto flex w-full flex-col gap-4", fullscreen && "max-w-4xl")}>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2"><h3 className="text-balance text-lg font-semibold text-on-surface">iGen AI</h3><AssistantVerifiedBadge /></div>
                    <p className="text-pretty text-sm text-on-surface-variant">{assistantMode === "qa" ? "Mình có thể trả lời câu hỏi kiến thức, giải thích, viết, tóm tắt hoặc lên ý tưởng." : quotationOnly ? "Mình hỗ trợ tra cứu và thực hiện các nghiệp vụ trong phân hệ Báo giá. Mọi thay đổi đều cần bạn xác nhận." : "Mình có thể giúp bạn thực hiện công việc trong hệ thống. Mọi thay đổi đều cần bạn xác nhận."}</p>
                    {isLoading && <p role="status" className="text-sm text-on-surface-variant">Đang tải cuộc trò chuyện…</p>}
                  </div>
                  {settings.showSuggestions && synced && <AssistantQuickPromptSuggestions mode={assistantMode} quotationOnly={quotationOnly} onSelect={prompt => void handleSend(prompt)} disabled={isLoading || Boolean(retryRef.current)} />}
                  {view === "chat" && renderComposer("conversation")}
                </div>
              </div> : <div ref={logRef} className="assistant-welcome assistant-reference-welcome relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-8 sm:px-8">
                <section aria-labelledby="assistant-welcome-title" className={cn("assistant-reference-content mx-auto flex min-h-full w-full flex-col justify-center", mode === "standalone" && !isStandaloneChatHome ? "max-w-5xl gap-5" : "max-w-6xl gap-7 sm:gap-8")}>
                  <h1 id="assistant-welcome-title" aria-label={isStandaloneChatHome ? `${chatGreeting} 👋` : mode === "standalone" ? workGreeting : `Chào ${greetingName} 👋`} className={cn("text-balance text-center", mode === "standalone" && !isStandaloneChatHome ? "flex flex-wrap items-center justify-center gap-x-2 text-3xl font-normal sm:text-4xl" : "assistant-welcome-title")}>
                    {isStandaloneChatHome ? <>{chatGreeting} <span aria-hidden="true">👋</span></> : <>
                      <span aria-hidden="true" className={mode === "standalone" ? "min-w-0" : undefined}>{mode === "standalone" ? workGreeting : `Chào ${greetingName} 👋`}</span>
                    </>}
                  </h1>
                  {isLoading && <p role="status" className="text-center text-sm text-on-surface/70">Đang tải cuộc trò chuyện…</p>}
                  {view === "chat" && renderComposer("landing")}
                  {mode === "standalone" && !isStandaloneChatHome && (
                    <p className="flex items-center justify-center gap-1 text-xs font-normal text-on-surface-variant/60 -mt-3">
                      <span aria-hidden="true" className="text-sm">💡</span>
                      <span>{quotationOnly ? "Mình chỉ hỗ trợ các nghiệp vụ trong phân hệ Báo giá." : "Mẹo: Trợ lý iGenAI có thể thay bạn thao tác trực tiếp trên hệ thống"}</span>
                    </p>
                  )}
                  {isStandaloneChatHome && <nav aria-label="Lối tắt công cụ AI" className="assistant-quick-actions">
                    {chatFeatureActions.filter(action => canUseVisualTools || !("studioToolId" in action) || !isAssistantVisualTool(action.studioToolId)).map(action => {
                      const featured = "featured" in action && action.featured;
                      const accent = action.middle;
                      return <button key={action.label} type="button" title={`Mở ${action.label}`} onClick={() => openChatFeature(action)} data-feature={"view" in action ? action.view : undefined} className={cn("assistant-action-chip", featured && "is-featured", focusClass)} style={{ "--assistant-accent": accent } as React.CSSProperties}>
                        <AssistantGradientIcon Icon={action.Icon} from={action.from} middle={action.middle} to={action.to} className="size-4" />
                        <span>{action.label}</span>
                      </button>;
                    })}
                  </nav>}
                </section>
              </div> : <>
                <div ref={logRef} role="log" aria-label="Nội dung trò chuyện" aria-live="polite" className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain bg-surface-container-lowest", headerPanel && !fullscreen ? "px-3.5 py-4" : mode === "standalone" ? "px-4 pb-5 pt-16 sm:px-8 sm:pb-6 sm:pt-16" : "px-4 py-5 sm:px-8 sm:py-6")}>
                  <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
                    {displayMessages.map((message, index) => {
                      const dateKey = messageLocalDateKey(message.createdAt);
                      const previousDateKey = messageLocalDateKey(displayMessages[index - 1]?.createdAt);
                      const dateLabel = messageDateLabel(message.createdAt);
                      const time = messageTimeLabel(message.createdAt);
                      const userMessageContent = message.role === "user" && message.attachmentRefs?.length
                        ? editableAssistantMessageContent(message.content, message.attachmentRefs).content
                        : message.content;
                      return <React.Fragment key={index}>
                        {dateKey && dateKey !== previousDateKey && <div className="flex items-center gap-3 py-1"><span className="h-px min-w-0 flex-1 bg-outline-variant/60" aria-hidden="true" /><time dateTime={message.createdAt} className="inline-flex min-h-6 shrink-0 items-center whitespace-nowrap rounded-full bg-surface-container-low px-3 text-xs font-medium leading-5 text-on-surface-variant">{dateLabel}</time><span className="h-px min-w-0 flex-1 bg-outline-variant/60" aria-hidden="true" /></div>}
                        <div className={cn("flex w-full items-start gap-2.5", message.role === "user" ? "justify-end" : "justify-start")}>
                          {message.role === "user" ? <div className="assistant-user-message flex w-fit min-w-0 max-w-full flex-col items-end gap-1">
                            {time && <time dateTime={message.createdAt} className="text-xs tabular-nums text-on-surface-variant">{time}</time>}
                            <div className="min-w-0 max-w-full overflow-hidden rounded-2xl bg-primary/10 px-3.5 py-2.5 text-sm leading-relaxed text-on-surface sm:max-w-3xl">
                              <span className="sr-only">Bạn: </span>
                              {userMessageContent && <p className="whitespace-pre-wrap break-words text-pretty" style={{ overflowWrap: "anywhere" }}>
                                {userMessageContent.split(/(\*\*.*?\*\*)/g).map((part, i) => part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part)}
                              </p>}
                              {message.role === "user" && message.attachmentRefs?.length ? <AssistantConversationAttachmentPreviews references={message.attachmentRefs} /> : null}
                            </div>
                            <AssistantUserMessageActions
                              content={editableAssistantMessageContent(message.content, message.attachmentRefs).content}
                              getAttachments={message.attachmentRefs?.length ? () => getMessageAttachmentFiles(message.attachmentRefs) : undefined}
                              editDisabled={isLoading || isViewingHistory || Boolean(retryRef.current)}
                              onEdit={() => {
                                const editableMessage = editableAssistantMessageContent(message.content, message.attachmentRefs);
                                setInput(editableMessage.content);
                                setAttachmentError("");
                                if (message.attachmentRefs?.length) void restoreMessageAttachments(message.attachmentRefs);
                                else if (editableMessage.hadAttachmentLabel) setAttachmentError("Tệp gốc của tin nhắn cũ chưa được lưu. Hãy đính kèm lại tệp trước khi gửi.");
                                requestAnimationFrame(() => {
                                  inputRef.current?.focus();
                                  inputRef.current?.setSelectionRange(editableMessage.content.length, editableMessage.content.length);
                                });
                              }}
                            />
                          </div> : <div className="assistant-ai-message min-w-0 w-full max-w-4xl">
                            <div className="flex items-center gap-2">
                              <p aria-hidden="true" className="assistant-message-author text-xs font-normal">iGen AI</p>
                              {time && <time dateTime={message.createdAt} className="text-xs tabular-nums text-on-surface-variant">{time}</time>}
                            </div>
                            <div className="mt-1.5 min-w-0 text-sm leading-relaxed text-on-surface">
                              <span className="sr-only">iGen AI: </span>
                              {(() => {
                                const isRevealingMessage = Boolean(revealingReply && !isViewingHistory && message === messages[messages.length - 1] && message.content === revealingReply.content);
                                return <>
                                  {twoWayVoiceEnabled && isSpeaking && spokenReplyText && message === messages[messages.length - 1] && message.content === spokenReplyText
                                    ? <p className="whitespace-pre-wrap break-words text-pretty">{spokenReplyText.trim().split(/\s+/).slice(0, spokenWordCount).join(" ")}</p>
                                    : isRevealingMessage && revealingReply
                                    ? <RevealingAssistantMessage
                                      key={revealingReply.requestId}
                                      content={message.content}
                                      allowedLinkUrls={message.sources?.map(source => source.url) ?? []}
                                      illustrations={message.illustrations}
                                      requestId={revealingReply.requestId}
                                      onProgress={followReplyReveal}
                                      onComplete={finishReplyReveal}
                                    />
                                    : <div className="assistant-message-final"><AssistantMessageContent content={message.content} allowedLinkUrls={message.sources?.map(source => source.url) ?? []} illustrations={message.illustrations} /></div>}
                                  {!isRevealingMessage && <AssistantResearchSources sources={message.sources} />}
                                </>;
                              })()}
                            </div>

                            {message.files?.length ? <AssistantGeneratedFiles files={message.files} branchId={branchId} /> : null}
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              {(() => {
                                const precedingUserMessage = [...displayMessages.slice(0, index)].reverse().find(item => item.role === "user");
                                return <AssistantMessageActions
                                  content={message.content}
                                  currentUserId={userProfile?.uid}
                                  currentUserEmail={userProfile?.email}
                                  regenerateDisabled={legalMode || isLoading || !synced || isViewingHistory || Boolean(retryRef.current) || !precedingUserMessage}
                                  onRegenerate={precedingUserMessage ? () => void handleRegenerate(precedingUserMessage, message) : undefined}
                                />;
                              })()}
                              {assistantMode === "work" && message.createdAt && <AssistantAnswerFeedback
                                key={`${conversationId}:${message.createdAt}:${message.content}`}
                                conversationId={conversationId}
                                answerAt={message.createdAt}
                                branchId={branchId}
                                initialFeedback={message.feedback}
                              />}
                            </div>
                          </div>}
                        </div>
                      </React.Fragment>;
                    })}
                    {twoWayVoiceEnabled && (isListening || pendingVoiceCommand) && voiceTranscript && !displayMessages.some(message => message.role === "user" && message.content.trim() === voiceTranscript.trim()) && <div className="flex w-full justify-end">
                      <div className="assistant-user-message flex w-fit min-w-0 max-w-full flex-col items-end gap-1">
                        <div className="min-w-0 max-w-full overflow-hidden rounded-2xl bg-primary/10 px-3.5 py-2.5 text-sm leading-relaxed text-on-surface sm:max-w-3xl">
                          <span className="sr-only">Bạn: </span><p className="whitespace-pre-wrap break-words text-pretty" style={{ overflowWrap: "anywhere" }}>{voiceTranscript}</p>
                        </div>
                      </div>
                    </div>}
                    {showReplyDetails && lastReply?.workflowSelection && <AssistantWorkflowSelectionForm
                      key={`workflow:${lastReply.workflowSelection.id}`}
                      continueRef={continueChoiceRef} selection={lastReply.workflowSelection}
                      disabled={isLoading || !synced || isViewingHistory || Boolean(retryRef.current)}
                      onSubmit={value => void submitWorkflowSelection(value)}
                    />}
                    {showReplyDetails && (lastReply?.inputForm || lastReply?.referenceSelections?.length) ? <AssistantMissingInfoForm
                      key={`missing-info:${lastReply.inputForm?.id || lastReply.action?.id || ""}`}
                      continueRef={continueChoiceRef} form={lastReply.inputForm} groups={lastReply.referenceSelections || []}
                      selected={selectedReferences} searches={referenceSearches}
                      onSelect={toggleReferenceSelection} onSearch={updateReferenceSearch}
                      disabled={isLoading || !synced || isViewingHistory || Boolean(retryRef.current)}
                      submitting={isLoading} error={referenceSelectionError}
                      onSubmit={(values, products) => void submitReferenceSelections(values, products)}
                    /> : null}
                    {showReplyDetails && lastReply?.trainingContentForm && <AssistantTrainingContentForm
                      key={`training:${lastReply.action?.id || ""}`}
                      value={lastReply.trainingContentForm}
                      readOnly={isViewingHistory}
                      submitting={isLoading || Boolean(retryRef.current)}
                      canSubmit={synced && !isLoading && !retryRef.current}
                      onSubmit={trainingContent => void submitTrainingContent(trainingContent)}
                    />}
                    {showReplyDetails && lastReply?.quotationAcceptanceForm && <AssistantQuotationAcceptanceForm
                      key={`acceptance:${lastReply.action?.id || lastReply.quotationAcceptanceForm.contractNumber}`}
                      value={lastReply.quotationAcceptanceForm}
                      readOnly={isViewingHistory || lastReply.status !== "collecting"}
                      submitting={isLoading || Boolean(retryRef.current)}
                      canSubmit={synced && !isLoading && !retryRef.current}
                      onSubmit={acceptanceLines => void submitAcceptanceLines(acceptanceLines)}
                    />}
                    {showReplyDetails && lastReply?.action && <section aria-label="Bản xem trước thao tác" className="max-w-4xl overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest text-sm">
                      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-outline-variant bg-surface-container-lowest px-3 py-2 sm:px-4">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-primary">{lastReply.status === "confirmation" ? "XEM LẠI TRƯỚC KHI XÁC NHẬN" : "THÔNG TIN THAO TÁC"}</p>
                          <h3 className="mt-1 text-balance font-semibold">{lastReply.action.title}</h3>
                        </div>
                        {lastReply.status === "confirmation" && <span className="inline-flex shrink-0 items-center rounded-full border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-xs font-medium">Chờ xác nhận</span>}
                      </header>
                      {lastReply.action.values.some(item => !item.defaulted) && <dl className={cn("grid grid-cols-1 gap-2 p-3", (!headerPanel || fullscreen) && "sm:grid-cols-2")}>
                        {formatActionPreviewValues(lastReply.action.values).filter(item => !lastReply.action?.estimateLines?.length || !["Sản phẩm dự toán", "Sản phẩm khách hàng cần báo giá", "Sản phẩm AI gợi ý", "Chưa có trong bảng giá"].includes(item.label)).map(item => <div key={item.label} className={cn("min-w-0 rounded-lg border border-outline-variant bg-surface-container-lowest p-2.5", (!headerPanel || fullscreen) && item.fullWidth && "sm:col-span-2")}>
                          <dt className="text-xs text-on-surface/70">{item.label}</dt>
                          <dd className={cn("mt-1 break-words text-pretty", item.productTable || item.resultTable ? "font-normal" : "whitespace-pre-line font-medium tabular-nums")}>
                            {item.productTable
                              ? <AssistantActionProductTable label={item.label} table={item.productTable} />
                              : item.resultTable
                                ? <details className="min-w-0">
                                  <summary className={cn("w-fit cursor-pointer rounded-sm py-1 text-primary", focusClass)}>Xem {item.resultTable.rows.length} dòng chi tiết</summary>
                                  <div className="mt-2 max-h-72 overflow-y-auto rounded-lg">
                                    <AssistantMessageContent content={String(item.value)} />
                                  </div>
                                </details>
                              : String(item.value)}
                          </dd>
                        </div>)}
                      </dl>}
                      {!!lastReply.action.estimateLines?.length && <AssistantEstimatePreview
                        key={lastReply.action.id} previewId={lastReply.action.id} customerQuote={lastReply.action.customerQuote} lines={lastReply.action.estimateLines}
                        disabled={lastReply.status !== "confirmation" || isViewingHistory || isLoading || Boolean(retryRef.current) || !synced}
                        onSubmit={revision => void submitEstimateRevision(revision)} />}
                      {lastReply.status === "confirmation" && <div className="space-y-2 border-t border-outline-variant px-3 py-2 sm:px-4">
                        <p className="text-pretty text-xs text-on-surface/70">Thao tác chưa được thực hiện. Kiểm tra lại thông tin rồi xác nhận để tiếp tục.</p>
                        <AssistantQuotationRevision key={lastReply.action.id} action={lastReply.action} acceptance={lastReply.quotationAcceptanceForm}
                          disabled={isViewingHistory || isLoading || Boolean(retryRef.current) || !synced} onSubmit={revision => void submitQuotationRevision(revision)} />
                        {lastReply.action.requiresPassword && <div className="space-y-1.5 text-sm"><label htmlFor="assistant-account-password" className="font-medium">Mật khẩu khởi tạo</label><input id="assistant-account-password" type="password" autoComplete="new-password" minLength={6} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} aria-describedby="assistant-password-help" className={cn("min-h-10 w-full rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-sm text-on-surface sm:max-w-sm", focusClass)} /><span id="assistant-password-help" className="block text-xs text-on-surface/70">Tối thiểu 6 ký tự. Mật khẩu không lưu trong hội thoại và không gửi cho AI.</span></div>}
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button type="button" disabled={isLoading || Boolean(retryRef.current) || (lastReply.action.requiresPassword && password.length < 6)} onClick={() => decide(true)} className={cn("min-h-10 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40", focusClass)}>Xác nhận thực hiện</button>
                          <button type="button" disabled={isLoading || Boolean(retryRef.current)} onClick={() => decide(false)} className={cn("min-h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-sm font-medium hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-40", focusClass)}>Hủy thao tác</button>
                        </div>
                      </div>}
                    </section>}
                    {showReplyDetails && lastReply?.link && <a href={lastReply.link} className={cn("inline-block rounded px-2 py-1 text-sm text-primary underline", focusClass)}>{["failed", "unsupported", "uncertain"].includes(lastReply.status) ? "Mở phân hệ để kiểm tra" : "Xem kết quả"}</a>}
                    {isLoading && isOpen && <div role="status" aria-label={retryRef.current?.research ? "Đang nghiên cứu web nhiều nguồn" : retryRef.current ? "Đang soạn câu trả lời" : "Đang tải cuộc trò chuyện"} className="assistant-thinking-status flex items-center py-1 text-on-surface-variant">
                      <span className="assistant-thinking-dots" aria-hidden="true"><span /><span /><span /></span>
                    </div>}
                  </div>
                </div>
                <footer className={cn("relative shrink-0 bg-surface-container-lowest px-3 py-2", (!headerPanel || fullscreen) && "sm:px-6")}>
                  {twoWayVoiceEnabled && <div aria-hidden="true" data-phase={voiceMuted || voiceInputFocused ? "muted" : isSpeaking ? "speaking" : isLoading || pendingVoiceCommand ? "thinking" : "listening"} className="assistant-voice-orb absolute bottom-full left-1/2 mb-4 -translate-x-1/2 pointer-events-none"><span className="assistant-voice-orb-core" /></div>}
                  {twoWayVoiceEnabled && <p role="status" className="sr-only">{voiceMuted ? "Micro đã tắt." : isSpeaking ? "AI đang trả lời." : isLoading || pendingVoiceCommand ? "Đang xử lý yêu cầu." : "Đang nghe."}</p>}
                  {isViewingHistory ? <div className="space-y-2 text-center">
                    {error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
                    <p className="text-pretty text-xs text-on-surface/70">Bạn có thể xem lại nội dung trước, hoặc tiếp tục làm việc trong chính phiên này.</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button type="button" disabled={isLoading || Boolean(retryRef.current)} onClick={continuePreviousConversation} className={cn("min-h-9 rounded-lg bg-primary px-3 py-1.5 text-sm text-on-primary hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50", focusClass)}>Tiếp tục phiên này</button>
                      <button type="button" disabled={isLoading || Boolean(retryRef.current)} onClick={startNew} className={cn("min-h-9 rounded-lg border border-outline-variant px-3 py-1.5 text-sm hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-50", focusClass)}>Bắt đầu cuộc trò chuyện mới</button>
                    </div>
                  </div> : view === "chat" && twoWayVoiceEnabled ? <form onSubmit={event => { event.preventDefault(); const text = input.trim(); if (!text || isLoading) return; closeSpeech(); stopReplySpeech(); setVoiceInputFocused(false); void handleSend(text); }} className="mx-auto flex min-h-14 w-full max-w-4xl items-center gap-2 rounded-2xl border border-outline-variant bg-surface-container-lowest px-3 shadow-sm focus-within:border-primary">
                    <label htmlFor="assistant-voice-text-input" className="sr-only">Nhắn tin cho iGen AI</label>
                    <textarea ref={inputRef} id="assistant-voice-text-input" rows={1} value={input} onChange={event => setInput(event.target.value)} onFocus={() => setVoiceInputFocused(true)} onBlur={() => setVoiceInputFocused(false)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Nhắn tin…" className="min-h-10 min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2 text-sm text-on-surface outline-none placeholder:text-on-surface-variant" />
                    {input.trim() && <button type="submit" aria-label="Gửi tin nhắn" disabled={isLoading} className={cn("flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary disabled:opacity-50", focusClass)}><SendHorizontal className="size-4" aria-hidden="true" /></button>}
                    <button type="button" aria-label={voiceMuted ? "Bật micro" : "Tắt micro"} aria-pressed={voiceMuted} onClick={() => setVoiceMuted(value => !value)} className={cn("flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high", focusClass)}>{voiceMuted ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}</button>
                    <button ref={voiceExitButtonRef} type="button" aria-label="Kết thúc trò chuyện giọng nói" onClick={toggleTwoWayVoice} className={cn("flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary hover:bg-primary/90", focusClass)}><X className="size-4" aria-hidden="true" /></button>
                  </form> : view === "chat" ? renderComposer("conversation") : null}
                  {twoWayVoiceEnabled && <div className="mx-auto w-full max-w-4xl">{voiceError && <p role="alert" className="text-pretty text-sm text-error">{voiceError}</p>}{speechError && <p role="alert" className="text-pretty text-sm text-error">{speechError}</p>}{error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}</div>}
                </footer>
              </>}
            </div>
          </div>
        </div>
        <dialog
          ref={settingsDialogRef}
          id="assistant-settings-dialog"
          aria-labelledby="assistant-settings-title"
          onCancel={(event) => { event.preventDefault(); closeSpeech(); stopReplySpeech(); setIsSettingsDialogOpen(false); }}
          onClose={() => setIsSettingsDialogOpen(false)}
          onClick={(event) => { if (event.target === event.currentTarget) setIsSettingsDialogOpen(false); }}
          className="m-auto h-[calc(100dvh-2rem)] max-h-[52rem] w-[calc(100%-2rem)] max-w-4xl overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest p-0 text-on-surface shadow-2xl backdrop:bg-on-surface/50"
        >
          <div className="flex h-full min-h-0 flex-col">
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-outline-variant bg-surface-container-lowest px-4 py-3">
              <div className="min-w-0"><h2 id="assistant-settings-title" className="text-balance text-sm font-medium">Cài đặt trợ lý</h2></div>
              <button type="button" aria-label="Đóng cài đặt trợ lý" onClick={() => setIsSettingsDialogOpen(false)} className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl hover:bg-surface-container-high", focusClass)} data-erp-modal-close><X className="size-5" aria-hidden="true" /></button>
            </header>
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
              <nav aria-label="Cấu hình trợ lý" className="flex shrink-0 gap-2 border-b border-outline-variant bg-surface-container-lowest px-3 py-2 md:flex md:w-48 md:flex-col md:border-b-0 md:border-r md:py-4">
                {([
                  { id: "settings", label: "Cài đặt trợ lý", icon: Settings2 },
                  { id: "memory", label: "Ghi nhớ", icon: Brain },
                  { id: "workflow", label: "Quy trình", icon: Network },
                ] as const).map(({ id, label, icon: Icon }) => (id === "settings" || canPersonalize) && (
                  <button key={id} type="button" aria-pressed={configView === id} aria-controls={`assistant-${id}-panel`}
                    onClick={() => setConfigView(id)}
                    className={cn("flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border px-2 py-2 text-sm md:flex-none md:justify-start md:px-3",
                      configView === id ? "border-primary/20 bg-primary/10 font-medium text-on-surface" : "border-transparent text-on-surface hover:bg-surface-container-high", focusClass)}>
                    <Icon className="hidden size-4 shrink-0 md:block" aria-hidden="true" />{label}
                  </button>
                ))}
              </nav>
              <div className="min-h-0 min-w-0 flex-1 overflow-hidden bg-surface-container-lowest">
                <div id="assistant-settings-panel" hidden={configView !== "settings"} className={cn("min-h-0 h-full flex-col", configView === "settings" && "flex")}>
                  {settingsError ? <div className="space-y-2 p-4"><p role="alert" className="text-sm text-error">{settingsError}</p><button type="button" onClick={() => setSettingsRetry(value => value + 1)} className={cn("rounded-xl border border-outline-variant px-3 py-2 text-sm", focusClass)}>Thử tải cài đặt lại</button></div> : !settingsReady ? <p role="status" className="p-4 text-sm">Đang tải cài đặt…</p> : <AssistantSettingsEditor canPersonalize={canPersonalize} settings={settings} onSave={applySettings} />}
                </div>
                {canPersonalize && <div id="assistant-workflow-panel" hidden={configView !== "workflow"} className={cn("min-h-0 h-full flex-col", configView === "workflow" && "flex")}>
                  {configView === "workflow" && <AssistantWorkflowEditor />}
                </div>}
                {canPersonalize && <div id="assistant-memory-panel" hidden={configView !== "memory"} className={cn("min-h-0 h-full flex-col", configView === "memory" && "flex")}>
                  {settingsError ? <div className="space-y-2 p-4"><p role="alert" className="text-sm text-error">{settingsError}</p><button type="button" onClick={() => setSettingsRetry(value => value + 1)} className={cn("rounded-xl border border-outline-variant px-3 py-2 text-sm", focusClass)}>Thử tải cài đặt lại</button></div> : !settingsReady ? <p role="status" className="p-4 text-sm">Đang tải cài đặt…</p> : configView === "memory" && <AssistantMemoryManager enabled={settings.memoryEnabled} conversationId={conversationId} branchId={branchId} />}
                </div>}
              </div>
            </div>
          </div>
        </dialog>
      </div>
      {canPersonalize && assistantMode === "qa" && <AssistantPromptLibrary open={promptLibraryOpen} onClose={() => setPromptLibraryOpen(false)} onUsePrompt={usePromptTemplate} />}
    </section>
  </>;
}
