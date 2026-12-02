import { useEffect, useState } from "react";
import type { AssistantChatAttachmentReference } from "../../shared/assistant-document";
import { readAssistantConversationAttachment } from "../../services/assistantConversationAttachments";
import { isAssistantConversationImageName } from "../../shared/assistant-conversation-upload";
import { cn } from "../../modules/student-management/lib/utils";
import { AssistantFileTypeIcon } from "./AssistantFileTypeIcon";

interface AttachmentPreviewState {
  url?: string;
  size?: number;
  unavailable?: boolean;
}

function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

const MAX_COLLAPSED_IMAGES = 2;

export function AssistantConversationAttachmentPreviews({ references }: { references: AssistantChatAttachmentReference[] }) {
  const [previews, setPreviews] = useState<Record<string, AttachmentPreviewState>>({});
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];
    setPreviews({});
    setExpanded(false);

    void Promise.all(references.map(async reference => {
      try {
        const file = await readAssistantConversationAttachment(reference.id);
        if (!file) return [reference.id, { unavailable: true }] as const;
        const previewableImage = isAssistantConversationImageName(reference.fileName);
        let url: string | undefined;
        if (previewableImage) {
          try {
            url = URL.createObjectURL(file);
            objectUrls.push(url);
          } catch { /* Keep the file card visible if object URLs are unavailable. */ }
        }
        return [reference.id, { ...(url ? { url } : {}), size: file.size }] as const;
      } catch {
        return [reference.id, { unavailable: true }] as const;
      }
    })).then(entries => {
      if (cancelled) {
        objectUrls.forEach(url => URL.revokeObjectURL(url));
        return;
      }
      setPreviews(Object.fromEntries(entries));
    });

    return () => {
      cancelled = true;
      objectUrls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [references]);

  if (!references.length) return null;

  const totalImages = references.filter(reference => isAssistantConversationImageName(reference.fileName)).length;
  const canCollapseImages = totalImages > MAX_COLLAPSED_IMAGES;
  const hiddenImageCount = !expanded && canCollapseImages ? totalImages - MAX_COLLAPSED_IMAGES : 0;
  let seenImages = 0;
  const visibleReferences = hiddenImageCount > 0
    ? references.filter(reference => {
      if (!isAssistantConversationImageName(reference.fileName)) return true;
      seenImages += 1;
      return seenImages <= MAX_COLLAPSED_IMAGES;
    })
    : references;

  const lastVisibleImageId = hiddenImageCount > 0
    ? [...visibleReferences].reverse().find(reference => isAssistantConversationImageName(reference.fileName))?.id
    : undefined;

  return <div className="mt-2 space-y-1.5">
    <ul aria-label="Tệp đính kèm trong tin nhắn" className={cn("grid gap-2", visibleReferences.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
      {visibleReferences.map(reference => {
        const preview = previews[reference.id];
        const isImage = isAssistantConversationImageName(reference.fileName);
        if (isImage && preview?.url) {
          const showMoreOverlay = hiddenImageCount > 0 && reference.id === lastVisibleImageId;
          return <li key={reference.id} className="min-w-0 overflow-hidden rounded-xl">
            <div className={cn("relative w-full overflow-hidden rounded-xl", visibleReferences.length > 1 ? "aspect-[4/3]" : "max-h-64")}>
              <img src={preview.url} alt={`Ảnh đính kèm: ${reference.fileName}`} title={reference.fileName} loading="lazy" decoding="async" className={cn("w-full rounded-xl", visibleReferences.length > 1 ? "h-full object-cover" : "max-h-64 object-cover")} />
              {showMoreOverlay && (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setExpanded(true)}
                  onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setExpanded(true); } }}
                  className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/50 text-sm font-medium text-white transition-colors hover:bg-black/60"
                >
                  + {hiddenImageCount} ảnh khác
                </div>
              )}
            </div>
          </li>;
        }
        return <li key={reference.id} className="min-w-0 overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest">
          <div className="flex min-w-0 items-center gap-2 px-2.5 py-2">
            <AssistantFileTypeIcon fileName={reference.fileName} className="size-7 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block break-all text-xs font-medium leading-4 text-on-surface">{reference.fileName}</span>
              <span className="mt-0.5 block text-xs leading-4 text-on-surface-variant">
                {preview?.unavailable ? "Tệp gốc không có trên thiết bị này" : preview?.size !== undefined ? formatFileSize(preview.size) : "Tệp đính kèm"}
              </span>
            </span>
          </div>
        </li>;
      })}
    </ul>
    {expanded && canCollapseImages && (
      <p className="text-right">
        <span
          role="button"
          tabIndex={0}
          onClick={() => setExpanded(false)}
          onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setExpanded(false); } }}
          className="cursor-pointer text-xs font-medium text-primary hover:underline"
        >
          Thu gọn
        </span>
      </p>
    )}
  </div>;
}
