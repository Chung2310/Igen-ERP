import { expect, it, vi } from "vitest";
import { apiFetch } from "../../../shared/lib/apiFetch";
import { crmService } from "./crmService";

vi.mock("../../../shared/lib/apiFetch", () => ({ apiFetch: vi.fn() }));

it("submits all selected IDs in server-sized batches and totals the results", async () => {
  const ids = Array.from({ length: 1001 }, (_, n) => String(n));
  const batches: string[][] = [];
  vi.mocked(apiFetch).mockImplementation(async (_path, init) => {
    const batch = JSON.parse(String(init.body)).ids as string[];
    batches.push(batch);
    return { data: { affected: batch.length, skipped: 0 } };
  });
  expect(await crmService.applyLeadBulkAction([...ids, ids[0]], { action: "delete" })).toEqual({ affected: 1001, skipped: 0 });
  expect(batches.every(batch => batch.length <= 100)).toBe(true);
  expect(batches.flat()).toEqual(ids);
});
