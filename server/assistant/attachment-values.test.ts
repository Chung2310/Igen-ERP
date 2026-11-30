import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ openrouterChat: vi.fn() }));
vi.mock("../service/openrouter.service", () => ({ openrouterChat: state.openrouterChat }));

import { operationById } from "./catalog";
import { extractAssistantAttachmentValues } from "./attachment-values";

describe("assistant image field extraction", () => {
  beforeEach(() => state.openrouterChat.mockReset());

  it("extracts document data without inventing image content", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ displayName: "Nguyễn An", password: "discard" }) });
    const values = await extractAssistantAttachmentValues({ requestText: "Tạo nhân sự theo tài liệu", operation: operationById("employee.create")!, attachments: [], documentContext: { title: "Hồ sơ", content: "Nguyễn An" } });
    expect(values).toEqual({ displayName: "Nguyễn An" });
    expect(state.openrouterChat.mock.calls[0][0].messages[1].content).toHaveLength(1);
  });

  it("rejects oversized documents before spending provider credits or truncating rows", async () => {
    await expect(extractAssistantAttachmentValues({ requestText: "Tạo hồ sơ", operation: operationById("employee.create")!, attachments: [], documentContext: { title: "Hồ sơ", content: "a".repeat(40001) } })).rejects.toThrow("quá dài");
    expect(state.openrouterChat).not.toHaveBeenCalled();
  });

  it("extracts only allowed employee values from a request image", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({
      displayName: "Nguyễn An",
      birthDate: "1992-03-04",
      email: "an@example.com",
      password: "secret-from-image",
      unrelated: "discard-me",
    }) });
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
    expect(request.messages[1].content).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: "image_url", image_url: { url: "data:image/jpeg;base64,ZmFrZQ==" } }),
    ]));
  });

  it("drops invalid dates and fields outside the operation contract", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({
      birthDate: "04/03/1992",
      email: "",
      branchId: "forbidden-system-scope",
    }) });

    const values = await extractAssistantAttachmentValues({
      requestText: "Tạo nhân sự mới",
      operation: operationById("employee.create")!,
      attachments: [{ fileName: "ho-so.webp", dataUrl: "data:image/jpeg;base64,ZmFrZQ==" }],
    });

    expect(values).toEqual({});
  });

  it("normalizes spaces and punctuation in an extracted student phone number", async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ phone: "0987 654 321" }) });
    const values = await extractAssistantAttachmentValues({
      requestText: "Tạo hồ sơ học viên theo ảnh",
      operation: operationById("student.create")!,
      attachments: [{ fileName: "student.png", dataUrl: "data:image/jpeg;base64,ZmFrZQ==" }],
    });
    expect(values).toEqual({ phone: "0987654321" });
  });

  it('does not take roles or hierarchy changes from an uploaded document', async () => {
    state.openrouterChat.mockResolvedValueOnce({ text: JSON.stringify({ displayName: 'QA Nhân sự', role: 'admin', level: 1, parentId: 'pretend-admin' }) });
    const values = await extractAssistantAttachmentValues({ requestText: 'Tạo nhân sự theo ảnh', operation: operationById('employee.create')!, attachments: [{ fileName: 'qa.png', dataUrl: 'data:image/png;base64,ZmFrZQ==' }] });
    expect(values).toEqual({ displayName: 'QA Nhân sự' });
    const prompt = state.openrouterChat.mock.calls[0][0].messages[1].content[0].text;
    expect(prompt).not.toContain('"key":"role"');
    expect(prompt).not.toContain('"key":"level"');
  });
});
