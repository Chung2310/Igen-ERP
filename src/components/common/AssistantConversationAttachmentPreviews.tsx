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

export function AssistantConversationAttachmentPreviews({ references }: { references: AssistantChatAttachmentReference[] }) {
  const [previews, setPreviews] = useState<Record<string, AttachmentPreviewState>>({});

  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];
    setPreviews({});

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

  return <ul aria-label="Tệp đính kèm trong tin nhắn" className={cn("mt-2 grid gap-2", references.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
    {references.map(reference => {
      const preview = previews[reference.id];
      const isImage = isAssistantConversationImageName(reference.fileName);
      return <li key={reference.id} className="min-w-0 overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest">
        {isImage && preview?.url && <div className="flex max-h-56 items-center justify-center bg-surface-container-low p-1">
          <img src={preview.url} alt={`Ảnh đính kèm: ${reference.fileName}`} loading="lazy" decoding="async" className="max-h-56 max-w-full rounded-md object-contain" />
        </div>}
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
  </ul>;
}
