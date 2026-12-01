import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ openrouterChat: vi.fn() }));
vi.mock("../service/openrouter.service", () => ({ openrouterChat: state.openrouterChat }));

import { operationById } from "./catalog";
import { extractAssistantAttachmentValues } from "./attachment-values";

const image = [{ fileName: "qa.png", dataUrl: "data:image/png;base64,ZmFrZQ==" }];
const extracted = (value: unknown, evidence: string, confidence = "high") => ({ value, confidence, evidence });

describe("assistant attachment field extraction", () => {
  beforeEach(() => state.openrouterChat.mockReset());

  it("extracts document data only when the returned evidence supports each value", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
      displayName: extracted("Nguyễn An", "Họ tên: Nguyễn An"),
      email: extracted("an@example.com", "Email: an@example.com"),
      password: extracted("discard", "Password: discard"),
    } }) });
    const values = await extractAssistantAttachmentValues({ requestText: "Tạo nhân sự theo tài liệu", operation: operationById("employee.create")!, attachments: [], documentContext: { title: "Hồ sơ", content: "Nguyễn An" } });
    expect(values).toEqual({ displayName: "Nguyễn An", email: "an@example.com" });
    expect(state.openrouterChat.mock.calls[0][0].messages[1].content).toHaveLength(1);
    expect(state.openrouterChat.mock.calls[0][0].messages[1].content[0].text).toContain('"confidence"');
    expect(state.openrouterChat.mock.calls[0][0].messages[1].content[0].text).toContain('"evidence"');
  });

  it("rejects oversized documents before spending provider credits or truncating rows", async () => {
    await expect(extractAssistantAttachmentValues({ requestText: "Tạo hồ sơ", operation: operationById("employee.create")!, attachments: [], documentContext: { title: "Hồ sơ", content: "a".repeat(40001) } })).rejects.toThrow("quá dài");
    expect(state.openrouterChat).not.toHaveBeenCalled();
  });

  it("accepts high confidence values when the visible evidence matches", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
      displayName: extracted("Nguyễn An", "Họ tên: Nguyễn An"),
      birthDate: extracted("1992-03-04", "Ngày sinh: 04/03/1992"),
      email: extracted("an@example.com", "Email: an@example.com"),
      password: extracted("secret-from-image", "Mật khẩu: secret-from-image"),
    } }) });
    const operation = operationById("employee.create")!;

    const values = await extractAssistantAttachmentValues({
      requestText: "Tạo nhân sự mới theo thông tin trên CCCD",
      operation,
      attachments: [{ fileName: "cccd.png", dataUrl: "data:image/jpeg;base64,ZmFrZQ==" }],
    });

    expect(values).toEqual({ displayName: "Nguyễn An", birthDate: "1992-03-04", email: "an@example.com" });
    const request = state.openrouterChat.mock.calls[0]?.[0];
    expect(request.maxRetries).toBe(1);
    expect(request.messages[0].content).toContain("không đáng tin cậy");
    expect(request.messages[1].content[0].text).toContain('"fields"');
    expect(request.messages[1].content[0].text).toContain("confidence là high");
    expect(request.messages[1].content).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "image_url", image_url: { url: "data:image/jpeg;base64,ZmFrZQ==" } }),
    ]));
  });

  it("drops medium or low confidence values and high confidence claims unsupported by their evidence", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
      displayName: extracted("Nguyễn An", "Họ tên: Nguyễn An", "medium"),
      email: extracted("an@example.com", "Email: an@example.com", "low"),
      phone: extracted("0900000000", "Số điện thoại: 0911111111"),
    } }) });
    const values = await extractAssistantAttachmentValues({ requestText: "Tạo nhân sự theo ảnh", operation: operationById("employee.create")!, attachments: image });
    expect(values).toEqual({});
  });

  it("drops invalid dates and fields outside the operation contract", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
      birthDate: extracted("04/03/1992", "Ngày sinh: 04/03/1992"),
      email: extracted("", "Email: an@example.com"),
      branchId: extracted("forbidden-system-scope", "Chi nhánh: forbidden-system-scope"),
    } }) });

    const values = await extractAssistantAttachmentValues({
      requestText: "Tạo nhân sự mới",
      operation: operationById("employee.create")!,
      attachments: [{ fileName: "ho-so.webp", dataUrl: "data:image/jpeg;base64,ZmFrZQ==" }],
    });

    expect(values).toEqual({});
  });

  it("normalizes a supported Vietnamese phone format after checking its evidence", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
      phone: extracted("0987 654 321", "Số điện thoại: 0987 654 321"),
    } }) });
    const values = await extractAssistantAttachmentValues({
      requestText: "Tạo hồ sơ học viên theo ảnh",
      operation: operationById("student.create")!,
      attachments: [{ fileName: "student.png", dataUrl: "data:image/jpeg;base64,ZmFrZQ==" }],
    });
    expect(values).toEqual({ phone: "0987654321" });
  });

  it("accepts a Vietnamese international phone spelling when its digits match", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
      phone: extracted("+84987654321", "Số điện thoại: +84 987 654 321"),
    } }) });
    const values = await extractAssistantAttachmentValues({ requestText: "Tạo hồ sơ học viên", operation: operationById("student.create")!, attachments: image });
    expect(values).toEqual({ phone: "+84987654321" });
  });

  it("does not take roles or hierarchy changes from an uploaded document", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
      displayName: extracted("QA Nhân sự", "Họ tên: QA Nhân sự"),
      role: extracted("admin", "Vai trò: admin"),
      level: extracted(1, "Cấp bậc: 1"),
      parentId: extracted("pretend-admin", "Quản lý: pretend-admin"),
    } }) });
    const values = await extractAssistantAttachmentValues({ requestText: "Tạo nhân sự theo ảnh", operation: operationById("employee.create")!, attachments: image });
    expect(values).toEqual({ displayName: "QA Nhân sự" });
    const prompt = state.openrouterChat.mock.calls[0][0].messages[1].content[0].text;
    expect(prompt).not.toContain('"key":"role"');
    expect(prompt).not.toContain('"key":"level"');
  });

  it("treats legacy or malformed model output as no extracted fields so the workflow can ask for specifics", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ fullName: "Nguyễn An", phone: "0900000000" }) });
    const legacy = await extractAssistantAttachmentValues({ requestText: "Tạo hồ sơ học viên", operation: operationById("student.create")!, attachments: image });
    expect(legacy).toEqual({});

    state.openrouterChat.mockResolvedValueOnce({ text: "không đọc được ảnh" });
    const malformed = await extractAssistantAttachmentValues({ requestText: "Tạo hồ sơ học viên", operation: operationById("student.create")!, attachments: image });
    expect(malformed).toEqual({});
  });
});
