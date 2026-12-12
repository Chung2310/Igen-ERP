import { describe, expect, it, vi } from "vitest";
import { pollAssistantTurnStatus, runAssistantTurnWithRecovery } from "./assistant-turn-recovery";

describe("runAssistantTurnWithRecovery", () => {
  it("retries a dropped response with the same submit callback", async () => {
    const submit = vi.fn<() => Promise<string>>()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce("completed");

    await expect(runAssistantTurnWithRecovery(submit, new AbortController().signal, [0])).resolves.toBe("completed");
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it("does not retry client errors", async () => {
    const submit = vi.fn<() => Promise<string>>()
      .mockRejectedValue(new (class extends Error { status = 400; }) ("Invalid request"));

    await expect(runAssistantTurnWithRecovery(submit, new AbortController().signal, [0])).rejects.toThrow("Invalid request");
    expect(submit).toHaveBeenCalledTimes(1);
  });
});

describe("pollAssistantTurnStatus", () => {
  it("reads status until the original request has a final result", async () => {
    const readStatus = vi.fn<() => Promise<{ status: string } | null>>()
      .mockResolvedValueOnce({ status: "processing" })
      .mockResolvedValueOnce({ status: "completed" });

    await expect(pollAssistantTurnStatus(readStatus, new AbortController().signal, [0])).resolves.toEqual({ status: "completed" });
    expect(readStatus).toHaveBeenCalledTimes(2);
  });

  it("keeps following a slow turn across transient errors until it completes", async () => {
    const readStatus = vi.fn<() => Promise<{ status: string } | null>>()
      .mockResolvedValueOnce({ status: "processing" }).mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce({ status: "processing" }).mockResolvedValue({ status: "completed" });

    await expect(pollAssistantTurnStatus(readStatus, new AbortController().signal, [0])).resolves.toEqual({ status: "completed" });
    expect(readStatus).toHaveBeenCalledTimes(4);
  });

  it("stops polling when the caller aborts", async () => {
    const controller = new AbortController();
    const readStatus = vi.fn<() => Promise<{ status: string } | null>>().mockResolvedValue({ status: "processing" });
    const pending = pollAssistantTurnStatus(readStatus, controller.signal, [50]);
    controller.abort();

    await expect(pending).rejects.toThrow();
    expect(readStatus).toHaveBeenCalledTimes(1);
  });
});
