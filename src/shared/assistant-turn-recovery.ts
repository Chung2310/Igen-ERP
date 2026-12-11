const retryDelays = [1_500, 3_000, 6_000] as const;
export const assistantTurnStatusPollDelays = [1_500, 3_000, 5_000, 5_000, 5_000] as const;

function isRetryableTurnError(error: unknown): boolean {
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    return typeof status === "number" && status >= 500;
  }
  return true;
}

function waitForRetry(delay: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error("Yêu cầu đã dừng."));
      return;
    }
    const finish = () => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    };
    const timer = setTimeout(finish, delay);
    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(signal.reason ?? new Error("Yêu cầu đã dừng."));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Retries a turn with its original request ID so the server can return the in-flight or cached result. */
export async function runAssistantTurnWithRecovery<T>(
  submit: () => Promise<T>,
  signal: AbortSignal,
  delays: readonly number[] = retryDelays,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await submit();
    } catch (error) {
      if (signal.aborted || attempt >= delays.length || !isRetryableTurnError(error)) throw error;
      await waitForRetry(delays[attempt], signal);
    }
  }
}

/** Polls a read-only status endpoint; it never resubmits or executes a turn. */
export async function pollAssistantTurnStatus<T extends { status: string }>(
  readStatus: () => Promise<T | null>,
  signal: AbortSignal,
  delays: readonly number[] = assistantTurnStatusPollDelays,
): Promise<T | null> {
  let missingReads = 0;
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw signal.reason ?? new Error("Yêu cầu đã dừng.");
    let result: T | null;
    try {
      result = await readStatus();
    } catch (error) {
      if (signal.aborted || !isRetryableTurnError(error)) throw error;
      await waitForRetry(delays[Math.min(attempt, delays.length - 1)] ?? 5_000, signal);
      continue;
    }
    if (result && result.status !== "processing") return result;
    if (result) missingReads = 0;
    else if (++missingReads > delays.length) return null;
    await waitForRetry(delays[Math.min(attempt, delays.length - 1)] ?? 5_000, signal);
  }
}
