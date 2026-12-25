import { campaignModelTimeouts } from "../../campaign/service/campaign-planning";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { generateReplyCompletion } from "../../message/service/ai-reply-provider";
import { readTelecomInvoice } from "../../message/service/telecom-invoice-ocr";
import { generateText } from "./gemini/core";
import { geminiChatService } from "./gemini/chat.service";
import { geminiController } from "../controller/gemini.controller";
import { ERP_LLM_MODEL, ERP_LLM_FALLBACK_MODEL } from '../../../../../shared/llm-model';

vi.mock("./ai-subscription.service", () => ({
  billAiCall: (_kind: string, _model: string, action: () => Promise<unknown>) => action(),
}));

vi.mock("./wallet.service", () => ({
  API_COSTS: { GEMINI_FAQ: 1 },
  walletService: { checkBalance: vi.fn(), deductBalance: vi.fn() },
}));

const fetchMock = vi.fn<typeof fetch>();
const reply = (text: string) => Response.json({ choices: [{ message: { content: text } }] });

function usedKeys() {
  return fetchMock.mock.calls.map(([, options]) => new Headers(options?.headers).get("Authorization"));
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("OPENROUTER_API_KEY", "erp-test-key");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("uses the shared OPENROUTER_API_KEY for both Chat Message and shared marketing completions", async () => {
  fetchMock.mockImplementation(async (_url, options) => {
    const key = new Headers(options?.headers).get("Authorization");
    return reply(key === "Bearer erp-test-key" ? "ok" : "unexpected");
  });

  const [message, shared] = await Promise.all([
    generateText("test/model", "Chat reply", { keyScope: "chat-message" }),
    generateText("test/model", "Campaign caption"),
  ]);
  expect(message.text).toBe("ok");
  expect(shared.text).toBe("ok");
  expect(usedKeys()).toEqual(["Bearer erp-test-key", "Bearer erp-test-key"]);
});

it("uses OPENROUTER_API_KEY for both the OCR primary model and its fallback", async () => {
  fetchMock.mockResolvedValueOnce(new Response("Model unavailable", { status: 404 }));
  fetchMock.mockResolvedValueOnce(reply(JSON.stringify({
    kind: "invoice", fields: { subscriber_code: { status: "readable", text: "TEST-001" } },
  })));

  const reading = await readTelecomInvoice("data:image/png;base64,AA==", [
    { key: "subscriber_code", label: "Mã thuê bao", question: "Mã thuê bao là gì?", required: true },
  ], "subscriber_code", Date.now() + 10_000);

  expect(reading.values).toEqual({ subscriber_code: "TEST-001" });
  expect(usedKeys()).toEqual(["Bearer erp-test-key", "Bearer erp-test-key"]);
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).models?.[0] || JSON.parse(String(init?.body)).model)).toEqual([ERP_LLM_MODEL, "thinkingmachines/inkling-2-mini"]);
});

it("uses the campaign fallback model for HTTP 403 when the caller opts in", async () => {
  fetchMock.mockResolvedValueOnce(new Response("budget or model access denied", { status: 403 }));
  fetchMock.mockResolvedValueOnce(reply("fallback plan"));
  const result = await generateText("test/model", "Campaign plan", { fallbackOnForbidden: true });
  expect(result.text).toBe("fallback plan");
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).models?.[0] || JSON.parse(String(init?.body)).model))
    .toEqual([ERP_LLM_MODEL, ERP_LLM_FALLBACK_MODEL]);
});

it("gives the campaign fallback a fresh configured timeout after the primary times out", async () => {
  fetchMock.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
    const signal = options?.signal as AbortSignal;
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
  }));

  const started = Date.now();
  await expect(generateText("test/model", "Campaign plan", { timeoutMs: 1_000, maxRetries: 1 }))
    .rejects.toMatchObject({ name: "TimeoutError" });

  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(Date.now() - started).toBeGreaterThanOrEqual(1_400);
});

it('does not restart an exhausted model chain in generateText', async () => {
  fetchMock.mockResolvedValue(new Response('unavailable', { status: 503 }));
  await expect(generateText('legacy/model', 'Fixture', { keyScope: 'chat-message', maxRetries: 4 })).rejects.toThrow();
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).models?.[0] || JSON.parse(String(init?.body)).model))
    .toEqual([ERP_LLM_MODEL, "thinkingmachines/inkling-2-mini", "microsoft/phi-4"]);
  expect(usedKeys()).toEqual(['Bearer erp-test-key', 'Bearer erp-test-key', 'Bearer erp-test-key']);
});

it("sends no provider request when OPENROUTER_API_KEY is blank", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", " ");

  await expect(generateReplyCompletion({ messages: [{ role: "user", content: "Reply" }] }))
    .rejects.toThrow("OPENROUTER_API_KEY");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("reports missing OpenRouter configuration instead of faking a normal CRM reply", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "");

  await expect(geminiChatService.chat("Cho em hỏi giờ mở cửa", [], { companyName: "Demo" }))
    .rejects.toMatchObject({ code: "CHAT_MESSAGE_OPENROUTER_KEY_MISSING" });
  expect(fetchMock).not.toHaveBeenCalled();
});

it("uses OPENROUTER_API_KEY for knowledge uploads that require AI extraction", async () => {
  fetchMock.mockResolvedValueOnce(reply("Kịch bản tư vấn mẫu."));
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));

  await geminiController.uploadLocalDocument({
    user: { id: "local-user" },
    body: { fileName: "scenario.png", fileBase64: "AA==", mimeType: "image/png", extractOnly: true },
  } as never, { status } as never);

  expect(status).toHaveBeenCalledWith(200);
  expect(json).toHaveBeenCalledWith(expect.objectContaining({ text: "Kịch bản tư vấn mẫu." }));
  expect(usedKeys()).toEqual(["Bearer erp-test-key"]);
});

it("does not send a fallback request after campaign pause", async () => {
  const stopped = Object.assign(new Error("paused"), { code: "CAMPAIGN_SLOT_LEASE_LOST" });
  const beforeAttempt = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(stopped);
  fetchMock.mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"));
  await expect(generateText("test/model", "post", { beforeAttempt, maxRetries: 1 })).rejects.toBe(stopped);
  expect(beforeAttempt).toHaveBeenCalledTimes(2);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("allows five minutes per campaign model even when the primary uses all five minutes", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
  const timer = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => new AbortController().signal);
  try {
    fetchMock.mockImplementationOnce(async () => {
      now.mockReturnValue(1_300_000);
      throw new DOMException("timed out", "TimeoutError");
    }).mockResolvedValueOnce(reply("recovered"));
    const limits = campaignModelTimeouts();
    expect(limits.deadlineAt).toBe(1_600_000);
    const result = await generateText("test/model", "post", { ...limits, maxRetries: 1 });
    expect(result.text).toBe("recovered");
    expect(timer.mock.calls).toEqual([[300_000], [300_000]]);
  } finally {
    timer.mockRestore();
    now.mockRestore();
  }
});
