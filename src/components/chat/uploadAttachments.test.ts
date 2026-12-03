import { expect, it, vi } from "vitest";
import { uploadAttachments } from "./uploadAttachments";

it("uploads all selected files in order and keeps successes around a failed upload", async () => {
  const files = ["first.pdf", "broken.pdf", "last.png"].map(name => ({ name }) as File);
  const upload = vi.fn(async (file: File) => {
    if (file.name === "broken.pdf") throw new Error("Mất kết nối");
    return file.name;
  });
  const attachments = ["existing.pdf"];
  const errors = await uploadAttachments(files, upload, value => attachments.push(value));
  expect(upload.mock.calls.map(([file]) => file.name)).toEqual(files.map(file => file.name));
  expect(attachments).toEqual(["existing.pdf", "first.pdf", "last.png"]);
  expect(errors).toEqual(["broken.pdf: Mất kết nối"]);
});

it("accepts a successful batch and an empty selection", async () => {
  const upload = vi.fn(async (file: File) => file.name);
  const onUploaded = vi.fn();
  expect(await uploadAttachments([{ name: "a" }, { name: "b" }] as File[], upload, onUploaded)).toEqual([]);
  expect(onUploaded).toHaveBeenCalledTimes(2);
  upload.mockClear();
  expect(await uploadAttachments([], upload, onUploaded)).toEqual([]);
  expect(upload).not.toHaveBeenCalled();
});

it("stops uploading immediately when aborted mid-batch and keeps earlier successes without error", async () => {
  const controller = new AbortController();
  const files = ["done.pdf", "large.mp4", "queued.png"].map(name => ({ name }) as File);
  const progressEvents: string[] = [];
  const uploaded: string[] = [];

  const upload = vi.fn(async (file: File, signal?: AbortSignal) => {
    if (file.name === "done.pdf") return file.name;
    return await new Promise<string>((_resolve, reject) => {
      const onAbort = () => {
        const err = new Error("Aborted");
        err.name = "AbortError";
        reject(err);
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      controller.abort();
    });
  });

  const errors = await uploadAttachments(
    files,
    upload,
    (value) => uploaded.push(value),
    {
      signal: controller.signal,
      onProgress: ({ currentIndex, total, file }) => {
        progressEvents.push(`${currentIndex}/${total}:${file.name}`);
      },
    },
  );

  expect(errors).toEqual([]);
  expect(uploaded).toEqual(["done.pdf"]);
  expect(upload).toHaveBeenCalledTimes(2);
  expect(progressEvents).toEqual(["1/3:done.pdf", "2/3:large.mp4"]);
});

it("does not invoke upload or onUploaded when already aborted", async () => {
  const controller = new AbortController();
  controller.abort();
  const upload = vi.fn(async (file: File) => file.name);
  const onUploaded = vi.fn();

  const errors = await uploadAttachments(
    [{ name: "a.pdf" }] as File[],
    upload,
    onUploaded,
    { signal: controller.signal },
  );

  expect(errors).toEqual([]);
  expect(upload).not.toHaveBeenCalled();
  expect(onUploaded).not.toHaveBeenCalled();
});
