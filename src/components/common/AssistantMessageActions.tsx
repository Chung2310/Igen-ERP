import { useEffect, useRef, useState } from "react";
import { Check, Copy, Pencil, Share2 } from "lucide-react";
import { cn } from "../../modules/student-management/lib/utils";

const focusClass = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container-lowest";

function useCopyConfirmation() {
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
  }, []);

  function reset() {
    if (resetTimer.current !== null) window.clearTimeout(resetTimer.current);
    resetTimer.current = null;
    setCopied(false);
  }

  function confirm() {
    reset();
    setCopied(true);
    resetTimer.current = window.setTimeout(() => {
      setCopied(false);
      resetTimer.current = null;
    }, 2000);
  }

  return { copied, confirm, reset };
}

export function AssistantMessageActions({ content }: { content: string }) {
  const [feedback, setFeedback] = useState("");
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const copyConfirmation = useCopyConfirmation();

  async function copyReplyToClipboard() {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard API không khả dụng.");
    await navigator.clipboard.writeText(content);
  }

  async function copyReply() {
    setFeedback("");
    copyConfirmation.reset();
    try {
      await copyReplyToClipboard();
      setFeedbackIsError(false);
      copyConfirmation.confirm();
    } catch {
      setFeedbackIsError(true);
      setFeedback("Không thể sao chép câu trả lời. Vui lòng thử lại.");
    }
  }

  async function shareReply() {
    setFeedback("");
    copyConfirmation.reset();
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ text: content });
        setFeedbackIsError(false);
        setFeedback("Đã chia sẻ câu trả lời.");
        return;
      }
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
    }

    try {
      await copyReplyToClipboard();
      setFeedbackIsError(false);
      copyConfirmation.confirm();
      setFeedback("Đã sao chép câu trả lời để bạn dán chia sẻ.");
    } catch {
      setFeedbackIsError(true);
      setFeedback("Không thể chia sẻ hoặc sao chép câu trả lời. Vui lòng thử lại.");
    }
  }

  return <div className="assistant-ai-message-actions mt-1 flex w-full items-center justify-start gap-1 transition-opacity motion-reduce:transition-none">
    <button type="button" aria-label={copyConfirmation.copied ? "Đã sao chép câu trả lời" : "Sao chép câu trả lời"} title={copyConfirmation.copied ? undefined : "Sao chép"} onClick={() => void copyReply()}
      className={cn("grid size-8 place-items-center rounded-md bg-transparent text-on-surface-variant/70 hover:bg-surface-container-low hover:text-on-surface", focusClass)}>
      {copyConfirmation.copied ? <Check className="size-4 text-primary" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
    </button>
    <button type="button" aria-label="Chia sẻ câu trả lời" title="Chia sẻ" onClick={() => void shareReply()}
      className={cn("grid size-8 place-items-center rounded-md bg-transparent text-on-surface-variant/70 hover:bg-surface-container-low hover:text-on-surface", focusClass)}>
      <Share2 className="size-4" aria-hidden="true" />
    </button>
    {copyConfirmation.copied && !feedback && <span role="status" className="sr-only">Đã sao chép câu trả lời.</span>}
    {feedback && <span role={feedbackIsError ? "alert" : "status"} className="max-w-48 text-pretty text-xs text-on-surface-variant">{feedback}</span>}
  </div>;
}

export function AssistantUserMessageActions({ content, onEdit, getAttachments, editDisabled = false }: { content: string; onEdit: () => void; getAttachments?: () => Promise<File[]>; editDisabled?: boolean }) {
  const [feedback, setFeedback] = useState("");
  const copyConfirmation = useCopyConfirmation();

  async function copyRequestToClipboard(): Promise<boolean> {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard API không khả dụng.");
    let attachments: File[] = [];
    let attachmentLookupFailed = false;
    try { attachments = await getAttachments?.() || []; } catch { attachmentLookupFailed = true; }
    if (attachments.length === 1 && attachments[0].type && navigator.clipboard.write
      && typeof ClipboardItem !== "undefined" && typeof ClipboardItem.supports === "function" && ClipboardItem.supports(attachments[0].type)) {
      try {
        await navigator.clipboard.write([new ClipboardItem({
          "text/plain": new Blob([content], { type: "text/plain" }),
          [attachments[0].type]: attachments[0],
        })]);
        return true;
      } catch { /* Fall back to copying the text when binary clipboard access is denied. */ }
    }
    await navigator.clipboard.writeText(content);
    return attachments.length === 0 && !attachmentLookupFailed;
  }

  async function copyRequest() {
    setFeedback("");
    copyConfirmation.reset();
    try {
      const attachmentCopied = await copyRequestToClipboard();
      copyConfirmation.confirm();
      if (!attachmentCopied) setFeedback("Đã sao chép phần chữ. Trình duyệt chưa hỗ trợ chép kèm tệp; dùng nút Sửa yêu cầu để giữ tệp.");
    } catch {
      setFeedback("Không thể sao chép yêu cầu. Vui lòng thử lại.");
    }
  }

  async function shareRequest() {
    setFeedback("");
    copyConfirmation.reset();
    try {
      if (typeof navigator.share === "function") {
        let files: File[] = [];
        let attachmentLookupFailed = false;
        try { files = await getAttachments?.() || []; } catch { attachmentLookupFailed = true; }
        const canShareFiles = files.length > 0 && typeof navigator.canShare === "function" && navigator.canShare({ files });
        await navigator.share({ text: content, ...(canShareFiles ? { files } : {}) });
        setFeedback(attachmentLookupFailed
          ? "Đã chia sẻ phần chữ. Không tìm thấy tệp gốc trên thiết bị này."
          : files.length && !canShareFiles ? "Đã chia sẻ phần chữ. Thiết bị chưa hỗ trợ chia sẻ kèm tệp." : "Đã chia sẻ yêu cầu.");
        return;
      }
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
    }

    try {
      const attachmentCopied = await copyRequestToClipboard();
      copyConfirmation.confirm();
      if (!attachmentCopied) setFeedback("Đã sao chép phần chữ. Trình duyệt chưa hỗ trợ chép kèm tệp; dùng nút Sửa yêu cầu để giữ tệp.");
    } catch {
      setFeedback("Không mở được chia sẻ hoặc sao chép yêu cầu. Vui lòng thử lại.");
    }
  }

  return <div className="assistant-user-message-actions mt-1 flex w-full items-center justify-end gap-1 transition-opacity motion-reduce:transition-none">
    <button type="button" aria-label={copyConfirmation.copied ? "Đã sao chép yêu cầu" : "Sao chép yêu cầu"} title={copyConfirmation.copied ? undefined : "Sao chép"} onClick={() => void copyRequest()}
      className={cn("grid size-8 place-items-center rounded-md bg-transparent text-on-surface-variant/70 hover:bg-surface-container-low hover:text-on-surface", focusClass)}>
      {copyConfirmation.copied ? <Check className="size-4 text-primary" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
    </button>
    <button type="button" aria-label="Sửa yêu cầu" title={editDisabled ? "Không thể sửa yêu cầu khi đang xem phiên cũ hoặc trợ lý đang xử lý" : "Sửa yêu cầu"} disabled={editDisabled} onClick={() => { setFeedback(""); copyConfirmation.reset(); onEdit(); }}
      className={cn("grid size-8 place-items-center rounded-md bg-transparent text-on-surface-variant/70 hover:bg-surface-container-low hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-40", focusClass)}>
      <Pencil className="size-4" aria-hidden="true" />
    </button>
    <button type="button" aria-label="Chia sẻ yêu cầu" title="Chia sẻ" onClick={() => void shareRequest()}
      className={cn("grid size-8 place-items-center rounded-md bg-transparent text-on-surface-variant/70 hover:bg-surface-container-low hover:text-on-surface", focusClass)}>
      <Share2 className="size-4" aria-hidden="true" />
    </button>
    {copyConfirmation.copied && !feedback && <span role="status" className="sr-only">Đã sao chép yêu cầu.</span>}
    {feedback && <span role="status" className="max-w-40 text-right text-xs text-on-surface-variant">{feedback}</span>}
  </div>;
}
