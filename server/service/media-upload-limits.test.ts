import { afterEach, describe, expect, it, vi } from "vitest";
import { createMediaUploadLimitsService, DEFAULT_MEDIA_UPLOAD_LIMITS } from "./media-upload-limits";

afterEach(() => vi.useRealTimers());

describe("media upload account allowances", () => {
  it("reads per-type byte limits and caps the unchunked relay", async () => {
    const load = vi.fn().mockResolvedValue({ media_limits: {
      image_max_size_bytes: 20 * 1024 ** 2,
      video_max_size_bytes: 1024 ** 3,
      raw_max_size_bytes: 50 * 1024 ** 2,
    } });
    const get = createMediaUploadLimitsService(load);
    expect(await get()).toEqual({ image: 20 * 1024 ** 2, video: 100 * 1024 ** 2, raw: 50 * 1024 ** 2 });
    await get();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("shares concurrent lookups and does not expose mutable cached objects", async () => {
    const load = vi.fn().mockResolvedValue({ media_limits: { raw_max_size_bytes: 1234 } });
    const get = createMediaUploadLimitsService(load);
    const [first, second] = await Promise.all([get(), get()]);
    first.raw = 9;
    expect(second.raw).toBe(1234);
    expect((await get()).raw).toBe(1234);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("keeps safe defaults for unavailable or malformed account metadata", async () => {
    for (const result of [null, {}, { media_limits: { image_max_size_bytes: -1, video_max_size_bytes: "100", raw_max_size_bytes: NaN } }]) {
      const get = createMediaUploadLimitsService(async () => result);
      expect(await get()).toEqual(DEFAULT_MEDIA_UPLOAD_LIMITS);
    }
    const get = createMediaUploadLimitsService(async () => { throw new Error("Provider offline"); });
    expect(await get()).toEqual(DEFAULT_MEDIA_UPLOAD_LIMITS);
  });

  it("refreshes changed plan limits and retains the last known limits on failure", async () => {
    vi.useFakeTimers();
    const load = vi.fn()
      .mockResolvedValueOnce({ media_limits: { raw_max_size_bytes: 20 * 1024 ** 2 } })
      .mockRejectedValueOnce(new Error("Provider offline"))
      .mockResolvedValueOnce({ media_limits: { raw_max_size_bytes: 5 * 1024 ** 2 } });
    const get = createMediaUploadLimitsService(load);
    expect((await get()).raw).toBe(20 * 1024 ** 2);
    vi.advanceTimersByTime(10 * 60_000);
    expect((await get()).raw).toBe(20 * 1024 ** 2);
    vi.advanceTimersByTime(60_000);
    expect((await get()).raw).toBe(5 * 1024 ** 2);
  });
});
