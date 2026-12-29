import { beforeEach, describe, expect, it, vi } from "vitest";
import { isApiBoxSyncConfigured, normalizeApiBoxDocument, runApiBoxSync } from "./apibox-sync.service";

const db = vi.hoisted(() => ({
  findOne: vi.fn(), save: vi.fn(), create: vi.fn(), revise: vi.fn(), previous: vi.fn(),
}));
vi.mock("../../../model/company.model", () => ({ CompanyModel: {} }));
vi.mock("../models/legal-reference.model", () => ({
  LegalSyncStateModel: { findOne: () => ({ select: () => ({ lean: db.previous }) }), updateOne: db.save },
  LegalDocumentModel: { findOne: db.findOne }, LegalChunkModel: {},
}));
vi.mock("./legal-document.service", () => ({ createLegalDocument: db.create, createLegalRevision: db.revise }));

const env = { APIBOX_API_KEY: "test", APIBOX_SYNC_DETAIL_LIMIT: "1" };
const detail = {
  id: "139264", number: "45/2019/QH14", title: "Bộ luật Lao động", agency: "Quốc hội",
  status: "Hết hiệu lực một phần", inForce: true, effectiveDate: "01/01/2021", issuedDate: "20/11/2019",
  content: "Điều 1. Phạm vi điều chỉnh", url: "https://thuvienphapluat.io.vn/van-ban/139264",
};
beforeEach(() => {
  vi.resetAllMocks();
  db.create.mockResolvedValue({ document: { reviewRequired: false } });
});
describe("APIBox sync", () => {
  it("validates the document type and QH code independently of vendor IDs", () => {
    const law = { ...detail, id: "185659", number: "135/2025/QH15", title: "Luật Xây dựng số 135/2025/QH15", agency: "Bộ Xây dựng" };
    expect(normalizeApiBoxDocument(law)).toMatchObject({ issuingAuthority: "Quốc hội", jurisdiction: "central" });
    expect(normalizeApiBoxDocument({ ...law, id: "1" }).issuingAuthority).toBe("Quốc hội");
    for (const other of [{ ...law, title: "Thông tư hướng dẫn Luật Xây dựng" }, { ...law, number: "101/2025/QH15" }, { ...law, number: "135/2025/TT-BXD" }]) {
      expect(normalizeApiBoxDocument(other)).toMatchObject({ issuingAuthority: "Bộ Xây dựng", jurisdiction: "ministry" });
    }
  });
  it("requires the server key and preserves partial effectiveness", () => {
    expect(isApiBoxSyncConfigured({})).toBe(false);
    expect(normalizeApiBoxDocument(detail)).toMatchObject({
      sourceSystem: "apibox", status: "partially_effective", issueDate: "2019-11-20", effectiveDate: "2021-01-01",
    });
    expect(normalizeApiBoxDocument({ ...detail, effectiveDate: "31/02/2026" }).status).toBe("unknown");
  });
  it("skips unsupported IDs, stores text and resumes inside the same page", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(Response.json({ items: [{ id: "a-b" }, detail, { id: "7" }] }))
      .mockResolvedValueOnce(Response.json(detail));
    const stats = await runApiBoxSync("abc", "admin", { env, fetchImpl });
    expect(stats).toMatchObject({ documentsAdded: 1, missingOriginal: 1 });
    expect(fetchImpl).toHaveBeenCalledWith("https://apibox.io.vn/v1/vn-law-document/139264?content=text",
      expect.objectContaining({ headers: { Authorization: "Bearer test" }, redirect: "error" }));
    expect(db.create).toHaveBeenCalledWith("ABC", "admin", expect.objectContaining({ symbol: detail.number }),
      expect.objectContaining({ buffer: Buffer.from(detail.content) }));
    const cursors = db.save.mock.calls[0][1].$set.cursors;
    expect(cursors.apiBoxOffset).toBe(2);
    db.previous.mockReturnValue({ cursors });
    fetchImpl.mockResolvedValueOnce(Response.json({ items: [{}, {}, { id: "7" }] }))
      .mockResolvedValueOnce(Response.json({ id: "7", hasContent: false }));
    expect(await runApiBoxSync("abc", "admin", { env, fetchImpl })).toMatchObject({ missingOriginal: 1 });
    expect(db.create).toHaveBeenCalledTimes(1);
  });
  it("does not overwrite manual uploads", async () => {
    db.findOne.mockResolvedValue({ sourceSystem: "uploaded" });
    const fetchImpl = vi.fn().mockResolvedValueOnce(Response.json({ items: [detail] })).mockResolvedValueOnce(Response.json(detail));
    await runApiBoxSync("abc", "admin", { env, fetchImpl });
    expect(db.revise).not.toHaveBeenCalled();
    expect(db.create).not.toHaveBeenCalled();
  });
  it("stops on quota errors without advancing the cursor", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({}, { status: 429 }));
    await expect(runApiBoxSync("abc", "admin", { env, fetchImpl })).rejects.toThrow("giới hạn");
    expect(db.save).not.toHaveBeenCalled();
  });
});
