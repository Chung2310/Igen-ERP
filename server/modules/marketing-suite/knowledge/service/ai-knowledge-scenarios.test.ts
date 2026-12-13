import { afterEach, expect, it, vi } from "vitest";
import { aiKnowledgeService } from "./ai-knowledge.service";
import { knowledgeUsageFilter } from "./knowledge-chunks";

afterEach(() => vi.restoreAllMocks());

it("retrieves scenario documents from scoped knowledge without a Page-level document link", async () => {
  const search = vi.spyOn(aiKnowledgeService, "searchRelevantContext").mockResolvedValue({
    contextText: "Quy trình chăm sóc khách hàng",
    matches: 1,
    items: [],
    bestScore: 1,
    productCandidateNames: [],
    shouldAskProductConfirmation: false,
    debugQueryTokens: [],
    debugRawQueryTokens: [],
  } as never);

  const result = await aiKnowledgeService.searchScenarioContext({
    companyCode: "ERP",
    query: "Khách hỏi về sản phẩm",
    channel: "facebook",
    pageId: "page-123",
  });

  expect(result.contextText).toBe("Quy trình chăm sóc khách hàng");
  expect(search).toHaveBeenCalledWith(expect.objectContaining({
    companyCode: "ERP",
    channel: "facebook",
    pageId: "page-123",
    documentTypes: ["scenario"],
    strictDocumentTypes: true,
    preserveDocumentOrder: true,
    purpose: ["sales", "support"],
  }));
  expect(search.mock.calls[0][0]).not.toHaveProperty("documentId");
});

it("keeps scenario retrieval within the current channel, care purpose, and Page scope", () => {
  const filter = knowledgeUsageFilter("facebook", ["sales", "support"], "page-123");

  expect(filter.$and[0]).toEqual({ $or: [{ channelScope: { $in: ["all", "facebook"] } }, { channelScope: { $exists: false } }] });
  expect(filter.$and[1]).toEqual({ $or: [{ purposeScope: { $in: ["all", "sales", "support"] } }, { purposeScope: { $exists: false } }] });
  expect(filter.$and[2]).toEqual({ $or: [
    { pageScope: "all" },
    { pageScope: { $exists: false } },
    { pageScope: "selected", pageIds: "page-123" },
  ] });
});
