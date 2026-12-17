// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { resourceService } from "./resourceService";

vi.mock("./authService", () => ({ getAccessToken: () => "test-token" }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("stops reading a cancelled file without sending an upload", async () => {
  const controller = new AbortController();
  const read = vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(() => {});
  const abort = vi.spyOn(FileReader.prototype, "abort");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const upload = resourceService.uploadFile(new File(["test"], "test.txt"), null, undefined, undefined, controller.signal);
  controller.abort();
  await expect(upload).rejects.toMatchObject({ name: "AbortError" });
  expect(read).toHaveBeenCalledOnce();
  expect(abort).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
});

it("passes cancellation to the media request and does not save a late response", async () => {
  const controller = new AbortController();
  const fetch = vi.fn(async (_url, options) => {
    expect(options.signal).toBe(controller.signal);
    controller.abort();
    return { ok: true, json: async () => ({ url: "https://media.example/test.txt" }) };
  });
  vi.stubGlobal("fetch", fetch);
  await expect(resourceService.uploadFile(new File(["test"], "test.txt"), null, undefined, undefined, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][0]).toBe("/api/v1/media/upload");
});

it("uses the same cancellation signal for saving a completed upload", async () => {
  const controller = new AbortController();
  const item = { id: "saved-file" };
  const fetch = vi.fn(async (url, options) => {
    expect(options.signal).toBe(controller.signal);
    return { ok: true, json: async () => url === "/api/v1/media/upload" ? { url: "https://media.example/test.txt" } : { item } };
  });
  vi.stubGlobal("fetch", fetch);
  await expect(resourceService.uploadFile(new File(["test"], "test.txt"), null, undefined, undefined, controller.signal)).resolves.toEqual(item);
  expect(fetch).toHaveBeenCalledTimes(2);
});
