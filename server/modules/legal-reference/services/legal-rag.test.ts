import { describe, expect, it, vi } from "vitest";
import { findLegalMatches, legalAnswerMessages } from "../router";

const data = vi.hoisted(() => ({ documents: vi.fn(), versions: vi.fn(), chunks: vi.fn() }));
vi.mock("../../../middleware/auth", () => ({ requirePermission: () => () => {} }));
vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));
vi.mock("./legal-seed", () => ({ sharedCatalog: async () => ({ rows: [] }), seedMatches: async () => [], blockedSourceIds: async () => new Set<string>() }));
vi.mock("./apibox-sync.service", () => ({}));
vi.mock("../models/legal-reference.model", () => ({
  LegalDocumentModel: { find: data.documents },
  LegalVersionModel: { find: data.versions },
  LegalChunkModel: { find: data.chunks },
  LegalReviewTaskModel: {}, LegalSyncStateModel: {},
}));

describe("shared legal retrieval", () => {
  it("shares indexed APIBox text once and isolates manual content, including revisions of public documents", async () => {
    const records = [
      ["A", "uploaded", "", "Nghỉ phép riêng A"],
      ["B", "uploaded", "", "Nghỉ phép riêng B"],
      ["@APIBOX:99", "apibox", "99", "Nghỉ phép chung"],
      ["C", "apibox", "99", "Nghỉ phép chung"],
      ["B", "apibox", "", "Nghỉ phép sửa riêng"],
      ["@APIBOX:77", "apibox", "77", "Nghỉ phép chưa hiệu lực"],
      ["@APIBOX:88", "apibox", "88", "Nghỉ phép chưa xác minh"],
      ["@APIBOX:89", "apibox", "89", "Nghỉ phép hết hiệu lực một phần"],
      ["@APIBOX:90", "apibox", "90", "Nghỉ phép chưa rà soát theo điều"],
    ];
    const chain = (values: unknown[]) => ({ select: () => ({ lean: () => values }) });
    data.documents.mockReturnValue(chain(records.map(([companyCode, sourceSystem, sourceDocumentId], i) => ({
      companyCode, _id: i, sourceSystem, sourceDocumentId: sourceDocumentId || "99", currentVersionId: "v" + i,
      status: i === 7 ? "partially_effective" : "effective", title: "Văn bản", symbol: "VB", sourceUrl: "https://private.example",
    }))));
    data.versions.mockReturnValue(chain(records.map(([companyCode], i) => ({
      companyCode, _id: "v" + i, documentId: i, extractionStatus: i === 6 ? "needs_review" : "indexed",
      lifecycleStatus: "current", effectiveFrom: new Date(i === 5 ? "2030-01-01" : "2020-01-01"),
    }))));
    data.chunks.mockReturnValue({ limit: () => ({ maxTimeMS: () => ({ lean: () => records.map(([companyCode, , publicApiBoxId, text], i) => ({
      companyCode, publicApiBoxId, text, documentId: i, versionId: "v" + i, chunkIndex: 0,
      status: i === 8 ? "partially_effective" : "effective", sourceUrl: "https://apibox.io.vn/",
    })) }) }) });
    const matches = await findLegalMatches("phép", new Date("2026-01-01"), {});
    expect(data.chunks).toHaveBeenCalledWith(expect.objectContaining({ companyCode: /^@APIBOX:/, publicApiBoxId: { $exists: true } }));
    expect(matches.map(match => match.text).sort()).toEqual(["Nghỉ phép chung"]);
    expect(matches.find(match => match.text === "Nghỉ phép chung")?.sourceUrl).toBe("https://apibox.io.vn/");
  });
});

it("keeps the retrieval date out of legal evidence and preserves dates in the source", () => {
  const [system, user] = legalAnswerMessages("Mức lương vùng I?", "[1] Có hiệu lực từ 01/01/2026.");
  expect(system.content).toContain("Không suy ra ngày hiệu lực từ ngày tra cứu");
  expect(user.content).toBe("Câu hỏi: Mức lương vùng I?\n\nĐoạn nguồn đã lọc theo ngày tra cứu:\n[1] Có hiệu lực từ 01/01/2026.");
});

it("distinguishes a short list entry from missing evidence without suppressing uncertainty", () => {
  const context = "[8] Điều 2 / Khoản 6\nĐối tượng thanh tra.";
  const [system, user] = legalAnswerMessages("Điều 2 quy định những đối tượng nào?", context);
  expect(user.content).toContain(context);
  expect(system.content).toContain("Không suy ra thiếu nội dung chỉ vì mục đó ngắn");
  expect(system.content).toContain("Nếu nguồn chưa đủ để kết luận");
});
