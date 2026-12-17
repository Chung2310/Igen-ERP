import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { ApiBoxHttpError } from "./apibox-sync.service";
import { backfillFailure, initialProgress, nextBackfillStep, startBackfill } from "./apibox-backfill.service";

const create = vi.hoisted(() => vi.fn());
vi.mock("./legal-document.service", () => ({ createLegalDocument: create, createLegalRevision: vi.fn() }));
vi.mock("../models/legal-reference.model", () => ({
  LegalDocumentModel: { findOne: async () => null }, LegalChunkModel: {}, LegalSyncStateModel: {},
}));
vi.mock("../../../model/company.model", () => ({ CompanyModel: {} }));
const item = { id: "45", title: "Hướng dẫn", number: "45/2025", agency: "UBND", content: "Điều 1. Ví dụ" };

describe("shared APIBox backfill", () => {
  it("persists the page, resumes at the failed record and only advances after storage succeeds", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(Response.json({ items: [{ id: "uuid" }, item] }))
      .mockResolvedValueOnce(Response.json(item))
      .mockResolvedValueOnce(Response.json(item));
    const page = await nextBackfillStep({ ...initialProgress(), scope: "dp", year: 2025 }, "key", fetchImpl);
    const first = await nextBackfillStep(page, "key", fetchImpl);
    expect(first).toMatchObject({ documentsFound: 1, missingOriginal: 1, offset: 1, ids: ["uuid", "45"] });
    create.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ document: {} });
    await expect(nextBackfillStep(first, "key", fetchImpl)).rejects.toThrow("offline");
    expect(first.offset).toBe(1);
    const resumed = await nextBackfillStep(JSON.parse(JSON.stringify(first)), "key", fetchImpl);
    expect(fetchImpl.mock.calls[1][0]).toBe(fetchImpl.mock.calls[2][0]);
    expect(create).toHaveBeenLastCalledWith("@APIBOX:45", "apibox-backfill", expect.objectContaining({ jurisdiction: "local" }), expect.anything());
    expect(resumed).toMatchObject({ year: 2024, page: 1, offset: 0, documentsAdded: 1, documentsFound: 2 });
  });
  it("moves from central to local and completes without restarting", async () => {
    const empty = vi.fn(async () => Response.json({ items: [] }));
    const local = await nextBackfillStep({ ...initialProgress(), year: 1945 }, "key", empty);
    expect(local.scope).toBe("dp");
    const end = await nextBackfillStep({ ...local, year: 1945 }, "key", empty);
    expect(end.finished).toBe(true);
    await nextBackfillStep(end, "key", empty);
    expect(empty).toHaveBeenCalledTimes(2);
  });
  it("keeps the pending ID on a quota response and respects Retry-After", async () => {
    const p = { ...initialProgress(), ids: ["123"] };
    const fail = async () => new Response(null, { status: 429, headers: { "Retry-After": "120" } });
    const result = await nextBackfillStep(p, "test", fail).catch(error => backfillFailure(error, 0));
    expect(result).toMatchObject({ status: "waiting", retryAt: new Date(120000) });
    expect(p.offset).toBe(0);
    expect(backfillFailure(new ApiBoxHttpError(401, "key"))).toMatchObject({ status: "failed" });
  });
});

it("claims expired work only and never resets the stored cursor when the key fails", async () => {
  const jobs = mongoose.models.LegalApiBoxBackfill;
  const update = vi.spyOn(jobs, "updateOne").mockResolvedValue({ acknowledged: true, matchedCount: 1, modifiedCount: 1, upsertedCount: 0, upsertedId: null });
  const claim = vi.spyOn(jobs, "findOneAndUpdate");
  const progress = { ...initialProgress(), ids: ["10", "11"], offset: 1 };
  claim.mockReturnValueOnce({ lean: async () => ({ status: "running", progress }) } as never)
    .mockReturnValueOnce({ lean: async () => null } as never);
  const fetcher = vi.fn(async () => new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("APIBOX_API_KEY", "test");
  try {
    const started = await startBackfill(false);
    expect(started?.offset).toBe(1);
    expect(started).not.toHaveProperty("ids");
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("document/11?"), expect.anything());
    expect(claim.mock.calls[0][0]).toMatchObject({ $or: [
      { status: "running", leaseUntil: { $lte: expect.any(Date) } },
      { status: "waiting", retryAt: { $lte: expect.any(Date) } },
    ] });
    expect(update.mock.calls[0][0]).toMatchObject({ status: "running", owner: expect.any(String) });
    expect(update.mock.calls[0][1]).toMatchObject({ $set: { status: "failed" } });
    expect(update.mock.calls[0][1]).not.toHaveProperty("$set.progress");
    expect(await startBackfill(false)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  }
});
