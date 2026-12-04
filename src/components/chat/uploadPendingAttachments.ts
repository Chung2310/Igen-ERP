import type { ChatAttachment } from "../../services/internalChatService";

// Cache completed uploads so retrying a batch only uploads the unfinished files.
export async function uploadPendingAttachments(
  attachments: ChatAttachment[],
  files: Map<string, File>,
  cache: Map<string, ChatAttachment>,
  upload: (file: File, signal: AbortSignal) => Promise<ChatAttachment>,
  signal: AbortSignal,
  onProgress: (attachment: ChatAttachment, index: number) => void,
) {
  const results: ChatAttachment[] = [];
  for (const [index, attachment] of attachments.entries()) {
    signal.throwIfAborted();
    onProgress(attachment, index);
    let result = cache.get(attachment.url);
    if (!result) {
      const file = files.get(attachment.url);
      result = file ? await upload(file, signal) : attachment;
      cache.set(attachment.url, result);
    }
    results.push(result);
  }
  signal.throwIfAborted();
  return results;
}
