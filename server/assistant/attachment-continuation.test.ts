import { describe, expect, it } from "vitest";
import { pendingActionIdForImageContinuation } from "./attachment-continuation";

describe("pending assistant operation with an image", () => {
  const collectingCreate = {
    mode: "work" as const,
    hasVisualAttachments: true,
    pendingActionId: "employee.create",
    pendingStatus: "collecting",
    pendingActionMethod: "POST",
    interpretedActionId: null,
  };

  it("keeps the pending create operation when the user sends an image as its answer", () => {
    expect(pendingActionIdForImageContinuation(collectingCreate)).toBe("employee.create");
  });

  it("does not replace a newly selected action or an explicit new request", () => {
    expect(pendingActionIdForImageContinuation({ ...collectingCreate, interpretedActionId: "customer.create" })).toBeUndefined();
    expect(pendingActionIdForImageContinuation({ ...collectingCreate, interpretedNewRequest: true })).toBeUndefined();
  });

  it("only resumes a collecting write operation in ERP operation mode", () => {
    expect(pendingActionIdForImageContinuation({ ...collectingCreate, mode: "qa" })).toBeUndefined();
    expect(pendingActionIdForImageContinuation({ ...collectingCreate, pendingStatus: "confirmation" })).toBeUndefined();
    expect(pendingActionIdForImageContinuation({ ...collectingCreate, pendingActionMethod: "GET" })).toBeUndefined();
    expect(pendingActionIdForImageContinuation({ ...collectingCreate, pendingActionReadOnly: true })).toBeUndefined();
    expect(pendingActionIdForImageContinuation({ ...collectingCreate, hasVisualAttachments: false })).toBeUndefined();
  });
});
