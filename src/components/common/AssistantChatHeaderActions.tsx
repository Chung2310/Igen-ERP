import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileText,
  FolderPlus,
  Image as ImageIcon,
  Lock,
  MoreVertical,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  Printer,
  Share2,
  Trash2,
} from "lucide-react";
import { cn } from "../../modules/student-management/lib/utils";
import type { AssistantConversationSummary } from "../../services/assistantService";
import type { AssistantChatMessage, AssistantGeneratedFile, AssistantIllustration } from "../../shared/assistant-document";
import { AssistantGeneratedFiles } from "./AssistantGeneratedFiles";
import type { AssistantProject } from "./assistant-project-data";
import { AssistantProjectIcon } from "./AssistantProjectIcon";
import { safeAssistantHttpUrl, safeAssistantIllustrationUrl } from "./assistant-link-utils";

const focusClass =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container-lowest";

const iconButtonClass =
  "relative flex size-9 cursor-pointer items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors hover:border-primary hover:bg-surface-container-low hover:text-primary disabled:cursor-not-allowed disabled:opacity-45";

function MediaLibraryIcon() {
  return (
    <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="7" width="13" height="13" rx="2.5" />
      <path d="M8 7V5.5A2.5 2.5 0 0 1 10.5 3h8A2.5 2.5 0 0 1 21 5.5v8a2.5 2.5 0 0 1-2.5 2.5H16" />
      <polygon points="8.5 11.2 12.2 13.5 8.5 15.8 8.5 11.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

function buildTranscriptMarkdown(title: string, messages: AssistantChatMessage[]): string {
  const lines: string[] = [`# ${title || "Cuộc trò chuyện AI"}`, ""];
  for (const msg of messages) {
    const speaker = msg.role === "user" ? "Bạn" : "Trợ lý iGen AI";
    lines.push(`## ${speaker}`, "", msg.content.trim(), "");
  }
  return lines.join("\n").trim() + "\n";
}

function buildTranscriptPlainText(title: string, messages: AssistantChatMessage[]): string {
  const lines: string[] = [title || "Cuộc trò chuyện AI", "=".repeat(32), ""];
  for (const msg of messages) {
    const speaker = msg.role === "user" ? "Bạn" : "Trợ lý iGen AI";
    lines.push(`[${speaker}]`, msg.content.trim(), "");
  }
  return lines.join("\n").trim() + "\n";
}

function safeFileSlug(title: string): string {
  const base = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 48);
  return base || "cuoc-tro-chuyen-ai";
}

function triggerTextDownload(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface AssistantChatHeaderActionsProps {
  conversation: AssistantConversationSummary;
  messages: AssistantChatMessage[];
  branchId?: string;
  projects: AssistantProject[];
  projectsLocked?: boolean;
  isPinned: boolean;
  disabled?: boolean;
  onRename: (conversation: AssistantConversationSummary, title: string) => void;
  onTogglePin: (conversation: AssistantConversationSummary, pinned: boolean) => void;
  onMoveToProject: (conversation: AssistantConversationSummary, projectId: string) => void;
  onOpenProjects: () => void;
  onDelete: (conversation: AssistantConversationSummary) => void;
}

export function AssistantChatHeaderActions({
  conversation,
  messages,
  branchId,
  projects,
  projectsLocked = false,
  isPinned,
  disabled = false,
  onRename,
  onTogglePin,
  onMoveToProject,
  onOpenProjects,
  onDelete,
}: AssistantChatHeaderActionsProps) {
  const [openMenu, setOpenMenu] = useState<"media" | "share" | "more" | null>(null);
  const [copied, setCopied] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTitle, setRenameTitle] = useState(conversation.title);
  const [renameError, setRenameError] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const renameDialogRef = useRef<HTMLDialogElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const renameTitleId = useId();
  const renameInputId = useId();
  const renameErrorId = useId();
  const mediaPanelId = useId();
  const shareMenuId = useId();
  const moreMenuId = useId();

  const { files, illustrations, attachments } = useMemo(() => {
    const fileMap = new Map<string, AssistantGeneratedFile>();
    const imageMap = new Map<string, AssistantIllustration>();
    const attachmentMap = new Map<string, { id: string; fileName: string }>();

    for (const msg of messages) {
      for (const file of msg.files || []) {
        fileMap.set(file.id || `${file.documentId}:${file.version}`, file);
      }
      for (const illustration of msg.illustrations || []) {
        const safeUrl = safeAssistantIllustrationUrl(illustration.url);
        if (safeUrl && !imageMap.has(safeUrl)) {
          imageMap.set(safeUrl, { ...illustration, url: safeUrl });
        }
      }
      for (const ref of msg.attachmentRefs || []) {
        if (ref.id && !attachmentMap.has(ref.id)) {
          attachmentMap.set(ref.id, ref);
        }
      }
    }
    return {
      files: [...fileMap.values()],
      illustrations: [...imageMap.values()],
      attachments: [...attachmentMap.values()],
    };
  }, [messages]);

  const totalMediaCount = files.length + illustrations.length + attachments.length;
  const hasMessages = messages.length > 0;

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpenMenu(null);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    if (!renameOpen) return;
    const dialog = renameDialogRef.current;
    if (!dialog) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    renameInputRef.current?.focus();
    return () => {
      if (dialog.open && typeof dialog.close === "function") dialog.close();
    };
  }, [renameOpen]);

  async function handleCopyTranscript() {
    const markdown = buildTranscriptMarkdown(conversation.title, messages);
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback if clipboard API is unavailable
    }
    setOpenMenu(null);
  }

  function handleExportMarkdown() {
    triggerTextDownload(
      `${safeFileSlug(conversation.title)}.md`,
      buildTranscriptMarkdown(conversation.title, messages),
      "text/markdown;charset=utf-8",
    );
    setOpenMenu(null);
  }

  function handleExportText() {
    triggerTextDownload(
      `${safeFileSlug(conversation.title)}.txt`,
      buildTranscriptPlainText(conversation.title, messages),
      "text/plain;charset=utf-8",
    );
    setOpenMenu(null);
  }

  function handlePrint() {
    setOpenMenu(null);
    window.print();
  }

  function openRenameModal() {
    setRenameTitle(conversation.title);
    setRenameError("");
    setOpenMenu(null);
    setRenameOpen(true);
  }

  function closeRenameModal() {
    setRenameOpen(false);
    requestAnimationFrame(() => moreTriggerRef.current?.focus());
  }

  function submitRename(event: FormEvent) {
    event.preventDefault();
    const nextTitle = renameTitle.trim();
    if (!nextTitle) {
      setRenameError("Nhập tên cuộc trò chuyện.");
      return;
    }
    onRename(conversation, nextTitle);
    closeRenameModal();
  }

  return (
    <div ref={containerRef} className="relative flex items-center gap-1.5">
      {/* 1. Kho tệp & media trong cuộc trò chuyện */}
      <button
        type="button"
        aria-label="Tệp và media trong cuộc trò chuyện"
        title="Tệp & media trong cuộc trò chuyện"
        aria-haspopup="dialog"
        aria-expanded={openMenu === "media"}
        aria-controls={openMenu === "media" ? mediaPanelId : undefined}
        onClick={() => setOpenMenu(current => (current === "media" ? null : "media"))}
        className={cn(iconButtonClass, openMenu === "media" && "border-primary bg-primary/10 text-primary", focusClass)}
      >
        <MediaLibraryIcon />
        {totalMediaCount > 0 && (
          <span className="absolute -right-1 -top-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 tabular-nums text-on-primary">
            {totalMediaCount > 99 ? "99+" : totalMediaCount}
          </span>
        )}
      </button>

      {/* 2. Chia sẻ / Xuất cuộc trò chuyện */}
      <button
        type="button"
        aria-label="Chia sẻ hoặc xuất cuộc trò chuyện"
        title="Chia sẻ / Xuất cuộc trò chuyện"
        aria-haspopup="menu"
        aria-expanded={openMenu === "share"}
        aria-controls={openMenu === "share" ? shareMenuId : undefined}
        disabled={!hasMessages}
        onClick={() => setOpenMenu(current => (current === "share" ? null : "share"))}
        className={cn(
          "flex h-9 cursor-pointer items-center justify-center gap-1 rounded-full border border-outline-variant bg-surface-container-lowest px-2.5 text-on-surface-variant transition-colors hover:border-primary hover:bg-surface-container-low hover:text-primary disabled:cursor-not-allowed disabled:opacity-45",
          openMenu === "share" && "border-primary bg-primary/10 text-primary",
          focusClass,
        )}
      >
        {copied ? <Check className="size-4 text-primary" aria-hidden="true" /> : <Share2 className="size-4" aria-hidden="true" />}
        <ChevronDown className={cn("size-3.5 transition-transform", openMenu === "share" && "rotate-180")} aria-hidden="true" />
      </button>

      {/* 3. Menu 3 chấm dọc: Đổi tên, Ghim, Xóa, Thêm vào dự án */}
      <button
        ref={moreTriggerRef}
        type="button"
        aria-label="Tùy chọn cuộc trò chuyện"
        title="Tùy chọn cuộc trò chuyện"
        aria-haspopup="menu"
        aria-expanded={openMenu === "more"}
        aria-controls={openMenu === "more" ? moreMenuId : undefined}
        disabled={disabled || !hasMessages}
        onClick={() => setOpenMenu(current => (current === "more" ? null : "more"))}
        className={cn(iconButtonClass, openMenu === "more" && "border-primary bg-primary/10 text-primary", focusClass)}
      >
        <MoreVertical className="size-4" aria-hidden="true" />
      </button>

      {/* Panel 1: Kho tệp & media */}
      {openMenu === "media" && (
        <div
          id={mediaPanelId}
          role="dialog"
          aria-label="Tệp và media trong cuộc trò chuyện"
          className="absolute right-0 top-full z-50 mt-2 max-h-[70dvh] w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-on-surface shadow-lg"
        >
          <div className="mb-2.5 flex items-center justify-between border-b border-outline-variant pb-2">
            <h3 className="text-xs font-semibold text-on-surface">Tệp &amp; media hội thoại</h3>
            <span className="text-xs tabular-nums text-on-surface-variant">{totalMediaCount} mục</span>
          </div>

          {totalMediaCount === 0 ? (
            <p className="py-6 text-center text-xs text-on-surface-variant text-pretty">
              Chưa có tệp hoặc hình ảnh nào trong cuộc trò chuyện này.
            </p>
          ) : (
            <div className="space-y-3">
              {files.length > 0 && (
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-on-surface-variant">
                    <FileText className="size-3.5" aria-hidden="true" />
                    Tệp đã tạo ({files.length})
                  </p>
                  <AssistantGeneratedFiles files={files} branchId={branchId} />
                </div>
              )}

              {illustrations.length > 0 && (
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-on-surface-variant">
                    <ImageIcon className="size-3.5" aria-hidden="true" />
                    Hình ảnh ({illustrations.length})
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {illustrations.map((item, idx) => {
                      const linkHref = (item.sourceUrl && safeAssistantHttpUrl(item.sourceUrl)) || safeAssistantHttpUrl(item.url);
                      const caption = item.sourceTitle?.trim() || item.alt?.trim() || "Hình ảnh trong hội thoại";
                      const cardContent = (
                        <>
                          <img
                            src={item.url}
                            alt={caption}
                            referrerPolicy="no-referrer"
                            className="h-24 w-full object-cover"
                            loading="lazy"
                          />
                          <span className="block truncate px-2 py-1 text-[11px] text-on-surface-variant group-hover:text-primary">
                            {caption}
                          </span>
                        </>
                      );
                      return linkHref ? (
                        <a
                          key={`${item.url.slice(0, 64)}-${idx}`}
                          href={linkHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group overflow-hidden rounded-lg border border-outline-variant bg-surface"
                        >
                          {cardContent}
                        </a>
                      ) : (
                        <a
                          key={`${item.url.slice(0, 64)}-${idx}`}
                          href={item.url}
                          download={`hinh-anh-${idx + 1}.png`}
                          className="group overflow-hidden rounded-lg border border-outline-variant bg-surface"
                        >
                          {cardContent}
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}

              {attachments.length > 0 && (
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-on-surface-variant">
                    <Paperclip className="size-3.5" aria-hidden="true" />
                    Tệp đính kèm ({attachments.length})
                  </p>
                  <ul className="space-y-1">
                    {attachments.map(att => (
                      <li
                        key={att.id}
                        className="flex items-center gap-2 rounded-lg border border-outline-variant bg-surface px-2.5 py-1.5 text-xs text-on-surface"
                      >
                        <Paperclip className="size-3.5 shrink-0 text-on-surface-variant" aria-hidden="true" />
                        <span className="truncate">{att.fileName}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Panel 2: Chia sẻ / Xuất */}
      {openMenu === "share" && (
        <div
          id={shareMenuId}
          role="menu"
          aria-label="Chia sẻ hoặc xuất cuộc trò chuyện"
          className="absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-outline-variant bg-surface-container-lowest p-1 text-on-surface shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => void handleCopyTranscript()}
            className={cn("flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-surface-container-low", focusClass)}
          >
            <Copy className="size-4 shrink-0" aria-hidden="true" />
            Sao chép nội dung
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handleExportMarkdown}
            className={cn("flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-surface-container-low", focusClass)}
          >
            <Download className="size-4 shrink-0" aria-hidden="true" />
            Xuất Markdown (.md)
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handleExportText}
            className={cn("flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-surface-container-low", focusClass)}
          >
            <FileText className="size-4 shrink-0" aria-hidden="true" />
            Xuất văn bản (.txt)
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handlePrint}
            className={cn("flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-surface-container-low", focusClass)}
          >
            <Printer className="size-4 shrink-0" aria-hidden="true" />
            In / Lưu PDF
          </button>
        </div>
      )}

      {/* Panel 3: Đổi tên, Ghim, Thêm vào dự án, Xóa */}
      {openMenu === "more" && (
        <div
          id={moreMenuId}
          role="menu"
          aria-label="Tùy chọn cuộc trò chuyện"
          className="absolute right-0 top-full z-50 mt-2 max-h-80 w-56 overflow-y-auto rounded-xl border border-outline-variant bg-surface-container-lowest p-1 text-on-surface shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={openRenameModal}
            className={cn("flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-surface-container-low", focusClass)}
          >
            <Pencil className="size-4 shrink-0" aria-hidden="true" />
            Đổi tên
          </button>

          <button
            type="button"
            role="menuitem"
            aria-pressed={isPinned}
            onClick={() => {
              onTogglePin(conversation, !isPinned);
              setOpenMenu(null);
            }}
            className={cn("flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-surface-container-low", focusClass)}
          >
            <Pin className={cn("size-4 shrink-0", isPinned && "fill-primary text-primary")} aria-hidden="true" />
            {isPinned ? "Bỏ ghim" : "Ghim"}
          </button>

          <details className="group">
            <summary
              className={cn(
                "flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-lg px-2.5 text-sm hover:bg-surface-container-low [&::-webkit-details-marker]:hidden",
                focusClass,
              )}
            >
              <FolderPlus className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">Thêm vào dự án</span>
              <ChevronRight className="size-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
            </summary>
            <div className="ml-4 border-l border-outline-variant py-1 pl-1">
              <button
                type="button"
                disabled={projectsLocked}
                title={projectsLocked ? "Tab Dự án đang bị khóa" : undefined}
                onClick={() => {
                  setOpenMenu(null);
                  onOpenProjects();
                }}
                className={cn(
                  "flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-50",
                  focusClass,
                )}
              >
                <Plus className="size-4 shrink-0" aria-hidden="true" />
                Dự án mới
                {projectsLocked && <Lock className="ml-auto size-3.5" aria-hidden="true" />}
              </button>
              {projects.length === 0 ? (
                <p className="px-2 py-2 text-center text-xs text-on-surface-variant">Chưa có dự án nào</p>
              ) : (
                projects.map(project => (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => {
                      onMoveToProject(conversation, project.id);
                      setOpenMenu(null);
                    }}
                    className={cn(
                      "flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-surface-container-low",
                      focusClass,
                    )}
                  >
                    <AssistantProjectIcon icon={project.icon} tone={project.tone} />
                    <span className="truncate">{project.name}</span>
                  </button>
                ))
              )}
            </div>
          </details>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenMenu(null);
              onDelete(conversation);
            }}
            className={cn(
              "mt-1 flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg border-t border-outline-variant px-2.5 pt-1 text-left text-sm text-error hover:bg-error-container",
              focusClass,
            )}
          >
            <Trash2 className="size-4 shrink-0" aria-hidden="true" />
            Xóa
          </button>
        </div>
      )}

      {/* Dialog Đổi tên cuộc trò chuyện */}
      {renameOpen && (
        <dialog
          ref={renameDialogRef}
          aria-labelledby={renameTitleId}
          onCancel={event => {
            event.preventDefault();
            closeRenameModal();
          }}
          className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-outline-variant bg-surface-container-lowest p-0 text-on-surface shadow-xl backdrop:bg-on-surface/40"
        >
          <div className="border-b border-outline-variant px-5 py-4">
            <h2 id={renameTitleId} className="text-balance text-sm font-semibold">
              Đổi tên cuộc trò chuyện
            </h2>
          </div>
          <form onSubmit={submitRename} className="p-5">
            <label htmlFor={renameInputId} className="block text-sm font-medium">
              Tên cuộc trò chuyện
            </label>
            <input
              ref={renameInputRef}
              id={renameInputId}
              value={renameTitle}
              onChange={event => {
                setRenameTitle(event.target.value);
                setRenameError("");
              }}
              maxLength={100}
              autoComplete="off"
              aria-invalid={Boolean(renameError)}
              aria-describedby={renameError ? renameErrorId : undefined}
              className="mt-2 min-h-10 w-full rounded-lg border border-outline-variant px-3 text-sm focus:border-primary focus:outline-none"
            />
            {renameError && (
              <p id={renameErrorId} role="alert" className="mt-2 text-sm text-error">
                {renameError}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2 border-t border-outline-variant pt-4">
              <button
                type="button"
                onClick={closeRenameModal}
                className={cn("min-h-9 cursor-pointer rounded-lg border border-outline-variant px-4 text-sm", focusClass)}
              >
                Hủy
              </button>
              <button
                type="submit"
                className={cn("min-h-9 cursor-pointer rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary", focusClass)}
              >
                Lưu
              </button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
