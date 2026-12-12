import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Loader2, Pencil, RotateCw, Search, Send, Share2, Users } from "lucide-react";
import { cn } from "../../modules/student-management/lib/utils";
import { internalChatService, type ChatRoom } from "../../services/internalChatService";
import { ErpModal } from "./ErpModal";

const focusClass = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container-lowest";

function resolveChatRoomTitle(room: ChatRoom, currentUserId?: string, currentUserEmail?: string): string {
  if (room.isGroup) return room.name?.trim() || "Nhóm trò chuyện";
  const other = room.members?.find((member) => {
    const u = member?.userId;
    if (!u) return false;
    if (currentUserId && (u._id === currentUserId || u.uid === currentUserId)) return false;
    if (currentUserEmail && u.email?.toLowerCase() === currentUserEmail.toLowerCase()) return false;
    return true;
  })?.userId;
  return other?.displayName?.trim() || other?.email?.trim() || room.name?.trim() || "Trò chuyện nội bộ";
}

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

export function AssistantMessageActions({
  content,
  onRegenerate,
  regenerateDisabled = false,
  currentUserId,
  currentUserEmail,
}: {
  content: string;
  onRegenerate?: () => void;
  regenerateDisabled?: boolean;
  currentUserId?: string;
  currentUserEmail?: string;
}) {
  const [feedback, setFeedback] = useState("");
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const copyConfirmation = useCopyConfirmation();

  const [forwardOpen, setForwardOpen] = useState(false);
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [roomsError, setRoomsError] = useState("");
  const [roomSearch, setRoomSearch] = useState("");
  const [sendingRoomId, setSendingRoomId] = useState<string | null>(null);
  const forwardTriggerRef = useRef<HTMLButtonElement>(null);

  const filteredRooms = useMemo(() => {
    const query = roomSearch.trim().toLowerCase();
    return rooms.filter((room) => {
      if (room.isChatbot) return false;
      if (!query) return true;
      const title = resolveChatRoomTitle(room, currentUserId, currentUserEmail).toLowerCase();
      return title.includes(query);
    });
  }, [rooms, roomSearch, currentUserId, currentUserEmail]);

  function closeForwardModal() {
    if (sendingRoomId) return;
    setForwardOpen(false);
    setRoomSearch("");
    setRoomsError("");
    requestAnimationFrame(() => forwardTriggerRef.current?.focus());
  }

  async function openForwardModal() {
    setFeedback("");
    copyConfirmation.reset();
    setForwardOpen(true);
    setRoomsError("");
    setRoomSearch("");
    setLoadingRooms(true);
    try {
      const list = await internalChatService.getRooms();
      setRooms(list.filter((room) => !room.isChatbot));
    } catch (cause) {
      setRoomsError(cause instanceof Error ? cause.message : "Không thể tải danh sách trò chuyện nội bộ.");
    } finally {
      setLoadingRooms(false);
    }
  }

  async function forwardToRoom(room: ChatRoom) {
    if (sendingRoomId) return;
    setSendingRoomId(room._id);
    setRoomsError("");
    const roomTitle = resolveChatRoomTitle(room, currentUserId, currentUserEmail);
    try {
      await internalChatService.sendMessage(room._id, content);
      setForwardOpen(false);
      setRoomSearch("");
      setFeedbackIsError(false);
      setFeedback(`Đã gửi sang ${roomTitle}.`);
      requestAnimationFrame(() => forwardTriggerRef.current?.focus());
    } catch (cause) {
      setRoomsError(cause instanceof Error ? cause.message : "Không thể gửi tin nhắn. Vui lòng thử lại.");
    } finally {
      setSendingRoomId(null);
    }
  }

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

  const isRegenerateDisabled = regenerateDisabled || !onRegenerate;

  return <div className="assistant-ai-message-actions flex items-center justify-start gap-1 transition-opacity motion-reduce:transition-none">
    <button
      ref={forwardTriggerRef}
      type="button"
      aria-label="Gửi sang trò chuyện nội bộ"
      title="Gửi sang trò chuyện nội bộ"
      onClick={() => void openForwardModal()}
      className={cn("grid size-8 cursor-pointer place-items-center rounded-md bg-transparent hover:bg-surface-container-low", focusClass)}
    >
      <span className="grid size-5 place-items-center rounded-md bg-primary text-on-primary shadow-2xs" aria-hidden="true">
        <svg viewBox="0 0 20 20" className="size-3.5" fill="none" aria-hidden="true">
          <path
            d="M10 3C5.86 3 2.5 5.91 2.5 9.5c0 1.84.88 3.5 2.3 4.68L4.1 17l3.15-1.26c.86.25 1.78.38 2.75.38 4.14 0 7.5-2.91 7.5-6.5S14.14 3 10 3Z"
            fill="currentColor"
          />
          <circle cx="7" cy="9.5" r="1.05" fill="var(--color-primary)" />
          <circle cx="10" cy="9.5" r="1.05" fill="var(--color-primary)" />
          <circle cx="13" cy="9.5" r="1.05" fill="var(--color-primary)" />
        </svg>
      </span>
    </button>
    <button type="button" aria-label={copyConfirmation.copied ? "Đã sao chép câu trả lời" : "Sao chép câu trả lời"} title={copyConfirmation.copied ? undefined : "Sao chép"} onClick={() => void copyReply()}
      className={cn("grid size-8 cursor-pointer place-items-center rounded-md bg-transparent text-on-surface-variant/70 hover:bg-surface-container-low hover:text-on-surface", focusClass)}>
      {copyConfirmation.copied ? <Check className="size-4 text-primary" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
    </button>
    <button
      type="button"
      aria-label="Tạo lại câu trả lời"
      title={isRegenerateDisabled ? "Không thể tạo lại khi đang xem phiên cũ hoặc trợ lý đang xử lý" : "Tạo lại câu trả lời"}
      disabled={isRegenerateDisabled}
      onClick={() => {
        setFeedback("");
        copyConfirmation.reset();
        onRegenerate?.();
      }}
      className={cn("grid size-8 cursor-pointer place-items-center rounded-md bg-transparent text-on-surface-variant/70 hover:bg-surface-container-low hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-40", focusClass)}
    >
      <RotateCw className="size-4" aria-hidden="true" />
    </button>
    <button type="button" aria-label="Chia sẻ câu trả lời" title="Chia sẻ" onClick={() => void shareReply()}
      className={cn("grid size-8 cursor-pointer place-items-center rounded-md bg-transparent text-on-surface-variant/70 hover:bg-surface-container-low hover:text-on-surface", focusClass)}>
      <Share2 className="size-4" aria-hidden="true" />
    </button>
    {copyConfirmation.copied && !feedback && <span role="status" className="sr-only">Đã sao chép câu trả lời.</span>}
    {feedback && <span role={feedbackIsError ? "alert" : "status"} className="max-w-56 text-pretty text-xs text-on-surface-variant">{feedback}</span>}

    <ErpModal
      native
      isOpen={forwardOpen}
      title="Gửi sang trò chuyện nội bộ"
      onClose={closeForwardModal}
      closeDisabled={Boolean(sendingRoomId)}
      maxWidth="max-w-md"
    >
      <div className="space-y-3">
        <div className="rounded-md border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface-variant">
          <p className="line-clamp-2 text-pretty">{content}</p>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" aria-hidden="true" />
          <input
            type="search"
            value={roomSearch}
            onChange={(event) => setRoomSearch(event.target.value)}
            aria-label="Tìm phòng trò chuyện"
            placeholder="Tìm đồng nghiệp hoặc nhóm..."
            className="h-9 w-full rounded-md border border-outline-variant bg-surface-container-lowest pl-9 pr-3 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
          />
        </div>

        {roomsError && (
          <p role="alert" className="rounded-md border border-error/30 bg-error-container/30 px-3 py-2 text-xs text-error">
            {roomsError}
          </p>
        )}

        <div className="max-h-64 overflow-y-auto" aria-busy={loadingRooms}>
          {loadingRooms ? (
            <div role="status" className="flex items-center justify-center gap-2 py-8 text-xs text-on-surface-variant">
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <span>Đang tải danh sách trò chuyện...</span>
            </div>
          ) : filteredRooms.length === 0 ? (
            <p className="py-8 text-center text-xs text-on-surface-variant">
              {roomSearch.trim() ? "Không tìm thấy cuộc trò chuyện phù hợp." : "Chưa có cuộc trò chuyện nội bộ nào."}
            </p>
          ) : (
            <ul className="space-y-1" aria-label="Danh sách trò chuyện nội bộ">
              {filteredRooms.map((room) => {
                const title = resolveChatRoomTitle(room, currentUserId, currentUserEmail);
                const isSending = sendingRoomId === room._id;
                return (
                  <li key={room._id}>
                    <button
                      type="button"
                      disabled={Boolean(sendingRoomId)}
                      onClick={() => void forwardToRoom(room)}
                      className={cn(
                        "flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-md border border-transparent px-2.5 py-2 text-left text-sm text-on-surface transition-colors hover:border-outline-variant hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60",
                        focusClass,
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary" aria-hidden="true">
                          {room.isGroup ? <Users className="size-4" /> : title.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-on-surface">{title}</span>
                          <span className="block text-xs text-on-surface-variant">
                            {room.isGroup ? `${room.members?.length || 0} thành viên` : "Trò chuyện 1-1"}
                          </span>
                        </span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary">
                        {isSending ? (
                          <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                        ) : (
                          <Send className="size-3.5" aria-hidden="true" />
                        )}
                        <span>{isSending ? "Đang gửi..." : "Gửi"}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </ErpModal>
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
