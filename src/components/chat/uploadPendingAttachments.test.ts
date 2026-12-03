import { expect, it, vi } from "vitest";
import { uploadPendingAttachments } from "./uploadPendingAttachments";
import type { ChatAttachment } from "../../services/internalChatService";

it("keeps local previews and retries only unfinished uploads in selection order", async () => {
  const previews = ["first", "second"].map(name => ({ name, url: `blob:${name}`, type: "image/png" }));
  const files = new Map(previews.map(item => [item.url, { name: item.name } as File]));
  const cache = new Map<string, ChatAttachment>();
  const upload = vi.fn()
    .mockResolvedValueOnce({ ...previews[0], url: "https://media/first" })
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ ...previews[1], url: "https://media/second" });
  const signal = new AbortController().signal;
  await expect(uploadPendingAttachments(previews, files, cache, upload, signal, vi.fn())).rejects.toThrow("offline");
  expect(previews.map(item => item.url)).toEqual(["blob:first", "blob:second"]);
  const result = await uploadPendingAttachments(previews, files, cache, upload, signal, vi.fn());
  expect(upload.mock.calls.map(([file]) => file.name)).toEqual(["first", "second", "second"]);
  expect(result.map(item => item.url)).toEqual(["https://media/first", "https://media/second"]);
});

it("does not return a sendable batch after cancellation during upload", async () => {
  const controller = new AbortController();
  const preview = { name: "large.mp4", url: "blob:video", type: "video/mp4" };
  const upload = vi.fn(async () => {
    controller.abort();
    return { ...preview, url: "https://media/video" };
  });
  await expect(uploadPendingAttachments([preview], new Map([[preview.url, {} as File]]), new Map(), upload, controller.signal, vi.fn())).rejects.toMatchObject({ name: "AbortError" });
});
