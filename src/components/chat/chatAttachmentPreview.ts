import type { ChatAttachment } from "../../services/internalChatService";
import type { ResourceItem } from "../../types";

/**
 * Chuyển tệp đính kèm trong tin nhắn trò chuyện sang định dạng `ResourceItem`
 * để dùng chung cửa sổ xem trước `FilePreviewModal` cho mọi loại tệp.
 */
export function toPreviewResourceItem(attachment: ChatAttachment | null): ResourceItem | null {
  if (!attachment || !attachment.url) return null;

  return {
    _id: attachment.uploadToken || attachment.url,
    companyCode: "",
    section: "local",
    type: "file",
    name: attachment.name || "Tệp đính kèm",
    parentId: null,
    fileUrl: attachment.url,
    mimeType: attachment.type || "",
    size: attachment.size,
    createdAt: "",
    updatedAt: "",
  };
}
