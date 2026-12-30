import { afterEach, expect, it, vi } from "vitest";
import { openrouterChat } from "../../../service/openrouter.service";
import { mergeIntentEvidence, planLegalIntent } from "./legal-intent";

vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

const ask = "quy định mới về tạm trú và thường trú";
const planning = { allowModel: true };
const valid = {
  kind: "change", topics: ["tạm trú", "thường trú"],
  queries: ["điều kiện đăng ký tạm trú", "điều kiện đăng ký thường trú"],
};
const model = vi.mocked(openrouterChat);

it("only calls the model with explicit opt-in, using the configured ERP billing path", async () => {
  vi.stubEnv("LEGAL_INTENT_PLANNING", "false");
  expect(await planLegalIntent(ask, planning)).toEqual({
    source: "rules", kind: "change", topics: valid.topics, queries: valid.topics, needsAmendments: true,
  });
  vi.stubEnv("LEGAL_INTENT_PLANNING", "true");
  expect((await planLegalIntent(ask)).queries).toEqual(valid.topics);
  expect(model).not.toHaveBeenCalled();
  model.mockResolvedValueOnce({ text: JSON.stringify(valid) });
  expect(await planLegalIntent(ask, planning)).toEqual({ source: "model", ...valid, needsAmendments: true });
  expect(model).toHaveBeenCalledOnce();
  expect(model).toHaveBeenCalledWith(expect.objectContaining({
    model: "openai/gpt-6-luna", modelPolicy: "legal-reference",
    jsonMode: true, maxRetries: 1, maxTokens: 350, temperature: 0, timeoutMs: 3500, allowFallback: false,
  }));
});

it.each([
  ["Quyền và nghĩa vụ của người tiêu dùng", ["Quyền của người tiêu dùng", "nghĩa vụ của người tiêu dùng"]],
  ["Ho so va thu tuc dang ky ket hon", ["Ho so dang ky ket hon", "thu tuc dang ky ket hon"]],
  ["Thủ tục đăng ký khai sinh và khai tử", ["Thủ tục đăng ký khai sinh", "Thủ tục đăng ký khai tử"]],
  ["So sánh thường trú với tạm trú", ["thường trú", "tạm trú"]],
  ["Cho tôi hỏi quy định về bảo hiểm y tế và bảo hiểm xã hội", ["bảo hiểm y tế", "bảo hiểm xã hội"]],
  ["BHXH và BHYT", ["bao hiem xa hoi", "bao hiem y te"]],
  ["quy định về sang tên sổ đỏ", ["chuyen nhuong quyen su dung dat"]],
  ["Quy định về tài sản chung và tài sản riêng", ["tài sản chung", "tài sản riêng"]],
  ["Tính thuế thu nhập và tính thuế tiêu thụ", ["Tính thuế thu nhập", "tính thuế tiêu thụ"]],
  ["Điều kiện đăng ký tạm trú", []],
  ["mức phạt vượt đèn đỏ và đi sai làn đường", []],
])("retains shared context for %s", async (query, expected) => {
  expect((await planLegalIntent(query)).queries).toEqual(expected);
});

it.each([
  "Điều 27 Luật Cư trú", "91/2015/QH13", "khoản 1 Điều 20 về cư trú", "Mức phạt năm 2026",
  "Tạm trú và thường trú tại Vĩnh Long", "Tạm trú và thường trú ở xã Bình Chánh", "quy định của tỉnh An Giang",
  "hồ sơ khai sinh và khai tử cho người nước ngoài", "thủ tục đăng ký tạm trú ngoại trừ người nước ngoài",
  "quy định ở Đà Nẵng", "cho tôi hỏi thủ tục cấp lại CCCD\nCâu hỏi tiếp: còn khai sinh?",
  "văn bản “Quy chế lao động”", "Theo https://example.com/document", "Liên hệ abc@example.com",
  "a".repeat(501),
])("retains hard constraints and avoids calling the planner for %s", async query => {
  vi.stubEnv("LEGAL_INTENT_PLANNING", "true");
  const plan = await planLegalIntent(query, planning);
  expect(plan.queries).toEqual([]);
  expect(model).not.toHaveBeenCalled();
});

it.each([
  "invalid JSON", "null", JSON.stringify({ ...valid, kind: "advice" }),
  JSON.stringify({ ...valid, jurisdiction: "local" }),
  JSON.stringify({ ...valid, queries: ["Điều 99 tạm trú", "thường trú"] }),
  JSON.stringify({ ...valid, queries: ["hồ sơ tạm trú ở Huế", "thường trú"] }),
  JSON.stringify({ ...valid, queries: ["hồ sơ tạm trú", "thủ tục ly hôn"] }),
  JSON.stringify({ ...valid, queries: ["mức phạt tạm trú", "thường trú"] }),
  JSON.stringify({ ...valid, queries: ["https://example.org", "thường trú"] }),
  JSON.stringify({ ...valid, queries: ["tạm trú", "tạm trú"] }),
  JSON.stringify({ ...valid, topics: ["tạm trú"], queries: ["hồ sơ tạm trú"] }),
  JSON.stringify({ ...valid, topics: ["tạm trú", "tạm trú"], queries: ["hồ sơ tạm trú", "thủ tục tạm trú"] }),
  JSON.stringify({ ...valid, topics: ["tạm trú", "tạm trú", "tạm trú", "thường trú"] }),
])("rejects invalid or ungrounded plans %#", async text => {
  vi.stubEnv("LEGAL_INTENT_PLANNING", "true");
  model.mockResolvedValueOnce({ text });
  expect(await planLegalIntent(ask, planning)).toEqual(await planLegalIntent(ask));
});

it("continues with deterministic search after a model outage", async () => {
  vi.stubEnv("LEGAL_INTENT_PLANNING", "true");
  model.mockRejectedValueOnce(Error("timeout"));
  expect(await planLegalIntent(ask, planning)).toEqual(await planLegalIntent(ask));
});

it("deduplicates matching excerpts without discarding different versions, articles or sources", () => {
  const a = { symbol: "A", text: "Một", sourceUrl: "https://example.org/a", versionNumber: 1, article: "Điều 1", score: 10 };
  const b = { ...a, symbol: "B", sourceUrl: "https://example.org/b", score: 3 };
  const c = { ...a, versionNumber: 2 };
  const d = { ...a, article: "Điều 2" };
  const primary = [a, c, d];
  const extras = [[{ ...a, score: 4 }, b], [b]];
  expect(mergeIntentEvidence(primary, extras)).toEqual([a, b, c, d]);
  expect(mergeIntentEvidence(primary, extras, 2)).toEqual([a, b]);
  expect(mergeIntentEvidence([], [[b]])[0].score).toBe(3);
  expect(mergeIntentEvidence(primary, extras, 0)).toEqual([]);
  expect(primary).toEqual([a, c, d]);
});
