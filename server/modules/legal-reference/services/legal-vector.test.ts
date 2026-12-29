import { afterEach, describe, expect, it, vi } from "vitest";
import { chunkBoosts, getVectorStatus, vectorBoosts, vectorCandidates } from "./legal-semantic";

const query = "Đăng ký thường trú cần giấy tờ gì?";
const uuid = "d55c5d20-60c5-11f1-a900-9784efb0f1fb";
const allowed = new Set(["7", uuid]);

function enable(...values: unknown[]) {
  vi.stubEnv("LEGAL_SEMANTIC_SEARCH", "true");
  vi.stubEnv("LEGAL_VECTOR_SEARCH", "true");
  const request = vi.fn();
  for (const value of values) {
    if (value instanceof Error) request.mockRejectedValueOnce(value);
    else request.mockResolvedValueOnce(Response.json(value));
  }
  vi.stubGlobal("fetch", request);
  return request;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("shared legal vector search", () => {
  it("requires both flags, an eligible set and bounded input before any network request", async () => {
    const request = enable();
    for (const bad of ["", "   ", "x".repeat(501)]) {
      expect(await vectorCandidates(bad, allowed)).toEqual([]);
    }
    expect(await vectorCandidates(query, new Set())).toEqual([]);
    vi.stubEnv("LEGAL_VECTOR_SEARCH", "false");
    expect(await vectorCandidates(query, allowed)).toEqual([]);
    vi.stubEnv("LEGAL_VECTOR_SEARCH", "true");
    vi.stubEnv("LEGAL_SEMANTIC_SEARCH", "false");
    expect(await vectorCandidates(query, allowed)).toEqual([]);
    expect(await getVectorStatus()).toMatchObject({ backend: "disabled", available: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("uses eligible IDs, ignores invalid points and never sends the allowlist", async () => {
    const request = enable([
      ["9", 0, 0.99], ["7", -1, 0.9], ["7", 2.5, 0.9], ["7", 1, "1"], ["7", 1, 1.1],
      [uuid, 0, 0.95], [uuid, 0, 0.94], ["7", 8, 0.84], ["7", 1, 0.799], ["7:8", 0, 1],
      ["7", 1886096, 1], null,
    ]);
    const rows = await vectorCandidates(query, new Set([...allowed, "7:8"]));
    expect(rows).toEqual([{ id: uuid, index: 0, score: 0.95 }, { id: "7", index: 8, score: 0.84 }]);
    expect(request).toHaveBeenCalledWith("http://127.0.0.1:18345/search", expect.objectContaining({
      method: "POST", body: JSON.stringify({ query }), redirect: "error",
    }));
    const boosts = vectorBoosts(rows);
    expect(boosts.get(uuid + ":0")).toBe(0.25);
    expect(boosts.get("7:8")).toBeCloseTo(0.08);
    expect(vectorBoosts([{ id: "7", index: 2, score: Number.NaN }]).size).toBe(0);
  });

  it("limits results and handles UUIDs in per-document lookups", async () => {
    enable(Array.from({ length: 100 }, (_, i) => ["7", i, 0.95]), [[0, 0.95]]);
    expect(await vectorCandidates(query, allowed)).toHaveLength(40);
    expect(await chunkBoosts(query, uuid)).toEqual(new Map([[uuid + ":0", 0.25]]));
  });

  it("reports only allowlisted status details and never labels a partial snapshot complete", async () => {
    const status = { backend: "qdrant", indexed: 14_351, total: 1_886_096, complete: false, available: false };
    enable({ ...status, secret: "private", path: "private" }, { ...status, complete: true },
      { ...status, backend: "bad" }, { ...status, available: true, complete: true, indexed: status.total });
    expect(await getVectorStatus()).toEqual(status);
    expect(await getVectorStatus()).toMatchObject({ backend: "unavailable", available: false });
    expect(await getVectorStatus()).toMatchObject({ backend: "unavailable", available: false });
    expect(await getVectorStatus()).toMatchObject({ backend: "qdrant", available: true, complete: true });
  });

  it("falls back on unavailable services or malformed replies", async () => {
    enable(Error("down"), {}, Error("timeout"));
    expect(await vectorCandidates(query, allowed)).toEqual([]);
    expect(await vectorCandidates(query, allowed)).toEqual([]);
    expect(await getVectorStatus()).toMatchObject({ available: false, indexed: 0 });
  });
});
