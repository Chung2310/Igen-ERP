import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { googleDriveController } from "./google-drive.controller";
import { GoogleDriveService } from "../service/personal-google-drive.service";
import { CompanyModel } from "../model/company.model";
import { UserModel } from "../model/user.model";
import { ResourceModel } from "../model/resource.model";

afterEach(() => vi.restoreAllMocks());

function fixture() {
  vi.spyOn(CompanyModel, "findOne").mockResolvedValue(null);
  vi.spyOn(UserModel, "findById").mockResolvedValue({ companyCode: "TEST", googleDriveIntegration: { isConnected: true, rootFolderId: "root-folder" } } as any);
  vi.spyOn(GoogleDriveService, "getClientForUser").mockResolvedValue({} as any);
  const req = { user: { id: "actor", companyCode: "TEST", role: "admin" }, body: { file: "dGVzdA==", name: "test.txt", mimeType: "text/plain" } };
  const res = Object.assign(new EventEmitter(), { writableEnded: false, status: vi.fn(), json: vi.fn() });
  res.status.mockReturnValue(res);
  return { req, res };
}

it("aborts the Drive upload on disconnect and never saves or reports success", async () => {
  const { req, res } = fixture();
  const save = vi.spyOn(ResourceModel, "create");
  vi.spyOn(GoogleDriveService, "uploadFile").mockImplementation(async (...args) => {
    const signal = args[5]!;
    res.emit("close");
    expect(signal.aborted).toBe(true);
    throw signal.reason;
  });
  await googleDriveController.uploadResource(req as any, res as any);
  expect(save).not.toHaveBeenCalled();
  expect(res.json).not.toHaveBeenCalled();
  expect(res.listenerCount("close")).toBe(0);
});

it("rolls back the Drive file and metadata when cancellation arrives during the save", async () => {
  const { req, res } = fixture();
  vi.spyOn(GoogleDriveService, "uploadFile").mockResolvedValue({ id: "drive-file", name: "test.txt" });
  vi.spyOn(ResourceModel, "create").mockImplementation((async () => {
    res.emit("close");
    return { _id: "metadata-id" };
  }) as any);
  const removeFile = vi.spyOn(GoogleDriveService, "deleteFile").mockResolvedValue();
  const removeMetadata = vi.spyOn(ResourceModel, "deleteOne").mockResolvedValue({ deletedCount: 1, acknowledged: true });
  await googleDriveController.uploadResource(req as any, res as any);
  expect(removeFile).toHaveBeenCalledWith({}, "drive-file");
  expect(removeMetadata).toHaveBeenCalledWith({ _id: "metadata-id" });
  expect(res.json).not.toHaveBeenCalled();
});
