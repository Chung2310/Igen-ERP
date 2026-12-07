import { describe, expect, it, vi } from "vitest";
import { runAssistantTurnWithRecovery } from "./assistant-turn-recovery";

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
