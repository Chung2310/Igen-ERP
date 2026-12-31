// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantQuickPromptSuggestions, ChatbotWidget } from "./ChatbotWidget";
import { assistantService } from "../../services/assistantService";
import { readAssistantConversationAttachment, storeAssistantConversationAttachments } from "../../services/assistantConversationAttachments";

const legalAccess = vi.hoisted(() => ({ enabled: false, read: false, personalize: true }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ isModuleEnabled: (name: string) => name === "legal-reference" && legalAccess.enabled, hasPermission: (name: string) => name === "legal-reference:read" && legalAccess.read, userProfile: { canPersonalizeAssistant: legalAccess.personalize, displayName: "An", companyCode: "MAIN", uid: "test" } }),
}));
vi.mock("../../context/BranchContext", () => ({ useBranchOptional: () => null }));
vi.mock("../../services/assistantService", () => ({ AssistantServiceError: class AssistantServiceError extends Error {
  constructor(message: string, public status: number) { super(message); }
}, assistantService: {
  projects: () => Promise.resolve([]),
  saveProjects: (projects: unknown[]) => Promise.resolve(projects),
  settings: () => new Promise(() => undefined),
  state: vi.fn(() => new Promise(() => undefined)),
  turn: vi.fn(),
  turnStatus: vi.fn(),
  legalProgress: vi.fn(),
  conversations: () => Promise.resolve({ items: [], nextCursor: null }),
  promptTemplates: () => Promise.resolve({
    templates: [
      {
        id: "igen-marketing-plan",
        title: "Lập kế hoạch nội dung mạng xã hội",
        description: "Tạo lịch nội dung theo mục tiêu, nhóm khách hàng và kênh truyền thông.",
        category: "Marketing",
        prompt: "Bạn là chuyên gia marketing. Hãy lập kế hoạch nội dung mạng xã hội trong [thời gian] cho [sản phẩm/dịch vụ], hướng đến [nhóm khách hàng]. Mục tiêu là [mục tiêu]. Trình bày thành bảng gồm ngày đăng, chủ đề, thông điệp, định dạng và lời kêu gọi hành động. Giữ giọng điệu [phong cách] và không tự thêm thông tin chưa được cung cấp.",
        owner: "igen",
      },
    ],
  }),
} }));
vi.mock("../../services/assistantConversationAttachments", () => ({
  readAssistantConversationAttachment: vi.fn(),
  storeAssistantConversationAttachments: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("./assistant-table-file", () => ({
  readAssistantTableFile: vi.fn(async (file: File) => ({
    fileName: file.name,
    headers: ["Học viên"],
    rows: [{ "Học viên": "Minh" }],
  })),
}));
const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");

afterEach(() => {
  legalAccess.personalize = true;
  legalAccess.enabled = legalAccess.read = false;
  vi.useRealTimers();
  cleanup(); localStorage.clear();
  window.history.replaceState({}, "", "/");
  if (originalCreateObjectURL) Object.defineProperty(URL, "createObjectURL", originalCreateObjectURL);
  else Reflect.deleteProperty(URL, "createObjectURL");
  if (originalRevokeObjectURL) Object.defineProperty(URL, "revokeObjectURL", originalRevokeObjectURL);
  else Reflect.deleteProperty(URL, "revokeObjectURL");
  vi.clearAllMocks();
  vi.mocked(assistantService.state).mockImplementation(() => new Promise(() => undefined));
  vi.mocked(assistantService.turn).mockReset();
  vi.mocked(assistantService.turnStatus).mockReset();
  vi.mocked(readAssistantConversationAttachment).mockReset();
  vi.mocked(storeAssistantConversationAttachments).mockReset().mockResolvedValue(undefined);
});

describe("ChatbotWidget welcome", () => {
  it("refreshes a pending quotation attachment without submitting the creation again", async () => {
    vi.useFakeTimers();
    const pending = { role: "assistant" as const, content: "Đang tạo file", filePending: true };
    const ready = { ...pending, content: "Đã tạo file báo giá", filePending: false,
      files: [{ fileName: "BG-COPY.xlsx", format: "xlsx" as const, size: 300, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        id: "file", conversationId: "conversation", documentId: "document", version: 1 }] };
    vi.mocked(assistantService.state).mockResolvedValueOnce({ messages: [pending], lastReply: null, busy: false, mode: "work" })
      .mockResolvedValue({ messages: [ready], lastReply: null, busy: false, mode: "work" });
    await act(async () => { render(<ChatbotWidget storageScope="late-copy" mode="standalone" />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    expect(screen.getByText(/BG-COPY\.xlsx/)).toBeTruthy();
    expect(assistantService.turn).not.toHaveBeenCalled();
  });

  it("regenerates the selected older answer in place and preserves following turns after reload", async () => {
    const scope = "regenerate-old-answer-test";
    const messages = [
      { role: "user" as const, content: "Viết lời chào khách hàng" },
      { role: "assistant" as const, content: "Lời chào cũ", createdAt: "2026-01-01T00:00:01Z" },
      { role: "user" as const, content: "Câu hỏi phía sau" },
      { role: "assistant" as const, content: "Câu trả lời phía sau", createdAt: "2026-01-01T00:00:03Z" },
    ];
    localStorage.setItem(`igen_erp_chatbot_mode:${scope}:company`, "qa");
    vi.mocked(assistantService.state).mockResolvedValue({ messages, lastReply: { status: "completed", reply: "Câu trả lời phía sau" }, busy: false, mode: "qa" });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "completed", reply: "Lời chào mới" });
    const view = render(<ChatbotWidget storageScope={scope} mode="standalone" />);
    await screen.findByText("Lời chào cũ");
    fireEvent.click(screen.getAllByRole("button", { name: "Tạo lại câu trả lời" })[0]);
    expect(await screen.findByText("Lời chào mới")).toBeTruthy();
    expect(screen.queryByText("Lời chào cũ")).toBeNull();
    expect(screen.getAllByText("Viết lời chào khách hàng")).toHaveLength(1);
    expect(screen.getAllByText("Câu trả lời phía sau")).toHaveLength(1);
    expect(screen.getByText("Lời chào mới").compareDocumentPosition(screen.getByText("Câu trả lời phía sau")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(vi.mocked(assistantService.turn).mock.calls[0][0]).toMatchObject({ text: "Viết lời chào khách hàng", regenerate: { answer: "Lời chào cũ", occurrence: 0 } });
    const saved = JSON.parse(localStorage.getItem(`igen_erp_chatbot_history:${scope}:company:qa`)!);
    expect(saved.map((message: { content: string }) => message.content)).toEqual(["Viết lời chào khách hàng", "Lời chào mới", "Câu hỏi phía sau", "Câu trả lời phía sau"]);
    view.unmount();
    vi.mocked(assistantService.state).mockResolvedValue({ messages: saved, lastReply: { status: "completed", reply: "Câu trả lời phía sau" }, busy: false, mode: "qa" });
    render(<ChatbotWidget storageScope={scope} mode="standalone" />);
    expect(await screen.findByText("Lời chào mới")).toBeTruthy();
    expect(screen.queryByText("Lời chào cũ")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Tạo lại câu trả lời" })).toHaveLength(2);
  });

  it("keeps the existing answer when regeneration fails and allows generating again", async () => {
    const scope = "regenerate-failure-test";
    localStorage.setItem(`igen_erp_chatbot_mode:${scope}:company`, "qa");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [{ role: "user", content: "Lời chào" }, { role: "assistant", content: "Câu trả lời đang có" }], lastReply: null, busy: false, mode: "qa" });
    vi.mocked(assistantService.turn).mockResolvedValueOnce({ status: "failed", reply: "Chưa tạo lại được câu trả lời." }).mockResolvedValueOnce({ status: "completed", reply: "Câu trả lời mới" });
    render(<ChatbotWidget storageScope={scope} mode="standalone" />);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo lại câu trả lời" }));
    await waitFor(() => expect(assistantService.turn).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Chưa tạo lại được câu trả lời.")).toBeTruthy();
    expect(screen.getByText("Câu trả lời đang có")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Tạo lại câu trả lời" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
    expect(await screen.findByText("Câu trả lời mới")).toBeTruthy();
    expect(screen.queryByText("Câu trả lời đang có")).toBeNull();
  });

  it("reattaches the original file when regenerating an answer", async () => {
    const scope = "regenerate-attachment-test";
    const file = new File(["pdf"], "brief.pdf", { type: "application/pdf" });
    localStorage.setItem(`igen_erp_chatbot_mode:${scope}:company`, "qa");
    vi.mocked(readAssistantConversationAttachment).mockResolvedValue(file);
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [{ role: "user", content: "Tóm tắt tệp\nĐã đính kèm tệp brief.pdf.", attachmentRefs: [{ id: "original-file", fileName: "brief.pdf" }] }, { role: "assistant", content: "Bản tóm tắt cũ" }], lastReply: null, busy: false, mode: "qa" });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "completed", reply: "Bản tóm tắt mới" });
    render(<ChatbotWidget storageScope={scope} mode="standalone" />);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo lại câu trả lời" }));
    expect(await screen.findByText("Bản tóm tắt mới")).toBeTruthy();
    expect(vi.mocked(assistantService.turn).mock.calls[0][0]).toMatchObject({ file, regenerate: { answer: "Bản tóm tắt cũ", occurrence: 0 } });
  });

  it("reconciles a processing response through status reads without posting the turn again", async () => {
    const scope = "turn-status-reconciliation-test";
    const finalReply = "Yêu cầu đã hoàn tất.";
    localStorage.setItem(`igen_erp_chatbot_mode:${scope}:company`, "work");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "work" });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "processing", reply: "Đang xử lý." });
    vi.mocked(assistantService.turnStatus).mockResolvedValue({ status: "completed", reply: finalReply });

    const { container } = render(<ChatbotWidget storageScope={scope} mode="standalone" />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.change(container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!, { target: { value: "Tạo bản ghi test" } });
    fireEvent.click(container.querySelector<HTMLButtonElement>('button[type="submit"]')!);

    expect(await screen.findByText(finalReply)).toBeTruthy();
    expect(assistantService.turn).toHaveBeenCalledTimes(1);
    expect(assistantService.turnStatus).toHaveBeenCalledTimes(1);
    expect(vi.mocked(assistantService.turnStatus).mock.calls[0]?.[0]).toBe(vi.mocked(assistantService.turn).mock.calls[0]?.[0].requestId);
  });

  it("keeps waiting for a slow turn and displays its result without a manual status check", async () => {
    const scope = "slow-turn-status-test";
    const finalReply = "Tác vụ vừa hoàn tất.";
    let completeStatus = false;
    localStorage.setItem(`igen_erp_chatbot_mode:${scope}:company`, "work");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "work" });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "processing", reply: "Đang xử lý." });
    vi.mocked(assistantService.turnStatus).mockImplementation(async () => completeStatus
      ? { status: "completed", reply: finalReply }
      : { status: "processing", reply: "Đang xử lý." });

    const { container } = render(<ChatbotWidget storageScope={scope} mode="standalone" />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.change(container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!, { target: { value: "Tạo bản ghi test" } });
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(container.querySelector<HTMLButtonElement>('button[type="submit"]')!);
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(screen.queryByRole("button", { name: "Kiểm tra trạng thái" })).toBeNull();
    expect(screen.queryByText("Yêu cầu vẫn đang được xử lý. Bạn chưa cần gửi lại.")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    completeStatus = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(screen.getByText(finalReply)).toBeTruthy();
    expect(assistantService.turn).toHaveBeenCalledTimes(1);
    expect(assistantService.turnStatus).toHaveBeenCalledTimes(7);
  });

  it("sends quotation page context with work chat turns", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:quotation-context-test:company", "work");
    window.history.replaceState({}, "", "/bao-gia?sub=bao-gia-khach");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "work" });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "collecting", reply: "Bạn cho mình tên khách hàng nhé." });

    const { container } = render(<ChatbotWidget storageScope="quotation-context-test" mode="standalone" />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.change(container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!, { target: { value: "xây dựng 1 hệ thống camera, wifi cho 1 căn nhà 3 tầng" } });
    fireEvent.click(container.querySelector<HTMLButtonElement>('button[type="submit"]')!);

    await waitFor(() => expect(assistantService.turn).toHaveBeenCalledTimes(1));
    expect(vi.mocked(assistantService.turn).mock.calls[0]?.[0]).toMatchObject({ moduleContext: "quotation", text: "xây dựng 1 hệ thống camera, wifi cho 1 căn nhà 3 tầng" });
  });

  it("restores an uploaded file when editing and resending its request", async () => {
    const scope = "edit-attachment-message-test";
    const file = new File(["image bytes"], "student.png", { type: "image/png" });
    const attachmentRefs = [{ id: "11111111-1111-4111-8111-111111111111", fileName: file.name }];
    localStorage.setItem(`igen_erp_chatbot_mode:${scope}:company`, "qa");
    vi.mocked(assistantService.state).mockResolvedValue({
      messages: [{ role: "user", content: `Tạo học viên mới\n📎 ${file.name}`, createdAt: new Date().toISOString(), attachmentRefs }],
      busy: false,
      mode: "qa",
      lastReply: null,
    });
    vi.mocked(readAssistantConversationAttachment).mockResolvedValue(file);
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "completed", reply: "Đã tạo học viên." });

    render(<ChatbotWidget storageScope={scope} mode="standalone" />);
    fireEvent.click(await screen.findByRole("button", { name: "Sửa yêu cầu" }));

    const input = screen.getByRole("textbox", { name: "Tin nhắn cho trợ lý ảo" }) as HTMLTextAreaElement;
    await waitFor(() => expect(input.value).toBe("Tạo học viên mới"));
    expect(await screen.findByRole("button", { name: "Xóa tệp student.png" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));

    await waitFor(() => expect(assistantService.turn).toHaveBeenCalledTimes(1));
    expect(vi.mocked(assistantService.turn).mock.calls[0][0]).toMatchObject({ text: "Tạo học viên mới", file });
    expect(vi.mocked(assistantService.turn).mock.calls[0][0].attachmentRefs).toEqual([expect.objectContaining({ fileName: file.name, id: expect.any(String) })]);
    expect(storeAssistantConversationAttachments).toHaveBeenCalledWith(vi.mocked(assistantService.turn).mock.calls[0][0].attachmentRefs!, [file]);
  }, 15000);

  it("submits missing scalar fields and reference choices together without sending prose to the model", async () => {
    const scope = "missing-info-form-test";
    localStorage.setItem(`igen_erp_chatbot_mode:${scope}:company`, "work");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [{ role: "assistant", content: "Bạn bổ sung thông tin nhé.", createdAt: new Date().toISOString() }], busy: false, mode: "work", lastReply: {
      status: "collecting", reply: "Bạn bổ sung thông tin nhé.", inputForm: { id: "draft-token", fields: [{ key: "code", label: "Mã dự án", type: "text", required: true }] },
      referenceSelections: [{ key: "workerIds", label: "Tên lao động", multiple: true, required: false, options: [{ value: "worker-token", label: "Lê Minh" }] }],
    } });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "confirmation", reply: "Bạn kiểm tra thông tin nhé." });
    render(<ChatbotWidget storageScope={scope} mode="standalone" />);
    fireEvent.change(await screen.findByRole("textbox", { name: /Mã dự án/ }), { target: { value: "VIN20" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Lê Minh" }));
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));
    await waitFor(() => expect(assistantService.turn).toHaveBeenCalledTimes(1));
    expect(vi.mocked(assistantService.turn).mock.calls[0][0]).toMatchObject({ formValues: { id: "draft-token", values: { code: "VIN20" }, referenceSelections: { workerIds: ["worker-token"] }, skipReferenceKeys: [] } });
    expect(vi.mocked(assistantService.turn).mock.calls[0][0]).not.toHaveProperty("text");
  });
  it("submits the opaque server-owned workflow choice", async () => {
    const scope = "workflow-choice-form-test";
    localStorage.setItem(`igen_erp_chatbot_mode:${scope}:company`, "work");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [{ role: "assistant", content: "Bạn chọn thao tác nhé.", createdAt: new Date().toISOString() }], busy: false, mode: "work", lastReply: {
      status: "collecting", reply: "Bạn chọn thao tác nhé.", workflowSelection: { id: "choice-token", options: [{ value: "option-token", label: "Tạo dự án lao động" }] },
    } });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "collecting", reply: "Bạn bổ sung mã dự án nhé." });
    render(<ChatbotWidget storageScope={scope} mode="standalone" />);
    fireEvent.click(await screen.findByRole("button", { name: "Thao tác muốn thực hiện" }));
    fireEvent.click(screen.getByRole("option", { name: "Tạo dự án lao động" }));
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));
    await waitFor(() => expect(assistantService.turn).toHaveBeenCalledTimes(1));
    expect(vi.mocked(assistantService.turn).mock.calls[0][0]).toMatchObject({ workflowSelection: { id: "choice-token", value: "option-token" } });
    expect(vi.mocked(assistantService.turn).mock.calls[0][0]).not.toHaveProperty("text");
  });
  it("omits settings from desktop and mobile assistant navigation", () => {
    const { container } = render(<ChatbotWidget storageScope="settings-navigation-test" mode="standalone" />);
    for (const selector of [".assistant-sidebar", ".assistant-mobile-mode-nav"]) {
      const nav = container.querySelector(selector)!;
      expect(nav.textContent).not.toContain("Cài đặt");
      expect(nav.querySelector('[aria-label="Cài đặt trợ lý"]')).toBeNull();
    }
  });

  it("keeps the Trợ lý AI tab locked in desktop and mobile navigation", () => {
    const { container } = render(<ChatbotWidget storageScope="agents-navigation-test" mode="standalone" />);
    const sidebar = container.querySelector(".assistant-sidebar")!;
    const agentButton = sidebar.querySelector<HTMLButtonElement>('button[aria-label="Trợ lý AI"]')!;
    const historyButton = sidebar.querySelector<HTMLButtonElement>('button[aria-label="Lịch sử trò chuyện"]')!;
    expect(agentButton.compareDocumentPosition(historyButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(agentButton.disabled).toBe(true);
    fireEvent.click(agentButton);
    const mobileAgent = Array.from(container.querySelectorAll<HTMLButtonElement>(".assistant-mobile-mode-nav button")).find(button => button.textContent?.includes("Trợ lý AI"))!;
    expect(mobileAgent.disabled).toBe(true);
    fireEvent.click(mobileAgent);
    expect(screen.queryByRole("button", { name: "Tạo Trợ lý AI" })).toBeNull();
  });

  it("keeps the Dự án tab locked in desktop and mobile navigation", () => {
    const { container } = render(<ChatbotWidget storageScope="projects-navigation-test" mode="standalone" />);
    const desktopProjects = container.querySelector<HTMLButtonElement>('.assistant-sidebar button[aria-label="Dự án"]')!;
    const mobileProjects = Array.from(container.querySelectorAll<HTMLButtonElement>('.assistant-mobile-mode-nav button')).find(button => button.textContent?.includes("Dự án"))!;

    expect(desktopProjects.disabled).toBe(true);
    fireEvent.click(desktopProjects);
    expect(screen.queryByRole("heading", { name: "Dự án" })).toBeNull();
    expect(desktopProjects.querySelector("svg")).not.toBeNull();
    expect(container.querySelector('.assistant-sidebar button[aria-label="Mở danh sách dự án"]')).toBeNull();
    expect(mobileProjects.disabled).toBe(true);
    fireEvent.click(mobileProjects);
    expect(screen.queryByRole("heading", { name: "Dự án" })).toBeNull();
  });

  it("does not render AI Studio inside Assistant sidebar and routes studio shortcuts to Phòng Marketing AI", () => {
    localStorage.setItem("igen_erp_chatbot_mode:studio-switch-test:company", "qa");
    const { container } = render(<ChatbotWidget storageScope="studio-switch-test" mode="standalone" />);

    expect(container.querySelector('section[aria-label="AI Studio"]')).toBeNull();
    expect(container.querySelector('nav[aria-label="Chế độ trợ lý"] button[aria-label="AI Studio"]')).toBeNull();

    const imageAction = screen.getByRole("button", { name: "Tạo hình ảnh" });
    fireEvent.click(imageAction);
    expect(window.location.pathname).toBe("/chien-dich-noi-dung");
    expect(window.location.search).toBe("?sub=ai-studio&tool=create-image");
  });

  it("keeps the prompt library out of the compact popup composer", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:popup-test:company", "qa");
    const originalShowPopover = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "showPopover");
    Object.defineProperty(HTMLElement.prototype, "showPopover", { configurable: true, value: vi.fn() });
    try {
      const { container } = render(<ChatbotWidget storageScope="popup-test" mode="popup" headerPanel openRequest={1} />);

      await waitFor(() => expect(container.querySelector("form")).not.toBeNull());
      expect(container.querySelector('button[aria-label="Mở thư viện câu lệnh mẫu"]')).toBeNull();
    } finally {
      if (originalShowPopover) Object.defineProperty(HTMLElement.prototype, "showPopover", originalShowPopover);
      else delete (HTMLElement.prototype as HTMLElement & { showPopover?: () => void }).showPopover;
    }
  });

  it("keeps suggested prompts left-aligned and wrapped in narrow chat layouts", () => {
    const onSelect = vi.fn();
    render(<div style={{ width: "22rem" }}><AssistantQuickPromptSuggestions mode="qa" disabled={false} onSelect={onSelect} /></div>);
    const group = screen.getByRole("group", { name: "Gợi ý câu hỏi" });

    expect(group.classList.contains("w-full")).toBe(true);
    expect(group.classList.contains("min-w-0")).toBe(true);
    expect(group.classList.contains("justify-start")).toBe(true);
    for (const suggestion of Array.from(group.querySelectorAll("button"))) {
      expect(suggestion.classList.contains("min-w-0")).toBe(true);
      expect(suggestion.classList.contains("max-w-full")).toBe(true);
      expect(suggestion.classList.contains("whitespace-normal")).toBe(true);
      expect(suggestion.classList.contains("break-words")).toBe(true);
      expect(suggestion.classList.contains("text-left")).toBe(true);
      fireEvent.click(suggestion);
    }
    expect(onSelect).toHaveBeenCalledTimes(group.querySelectorAll("button").length);
  });

  it.each(["qa", "work"] as const)("shows greeting and composer in %s mode", mode => {
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", mode);
    const markup = renderToStaticMarkup(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
    const root = document.createElement("div");
    root.innerHTML = markup;
    const welcome = root.querySelector(".assistant-welcome");

    expect(welcome?.querySelector("h1")?.textContent).toContain(mode === "qa" ? "Chào An, tôi có thể giúp gì cho bạn?" : "Xin chào An, mình có thể giúp gì cho bạn?");
    expect(welcome?.querySelectorAll("form")).toHaveLength(1);
    expect(welcome?.querySelector("textarea")).not.toBeNull();
  });

  it("replaces the voice action with send while a message is typed in qa mode", () => {
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", "qa");
    const { container } = render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
    const input = container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!;
    const composer = input.closest("form")!;

    expect(composer.querySelector('button[aria-label="Mở thư viện câu lệnh mẫu"]')).not.toBeNull();
    expect(composer.querySelector('button[type="submit"]')).toBeNull();

    fireEvent.change(input, { target: { value: "Hãy giúp tôi" } });
    expect(composer.querySelector('button[type="submit"]')).not.toBeNull();

    fireEvent.change(input, { target: { value: "   " } });
    expect(composer.querySelector('button[type="submit"]')).toBeNull();
  });

  it("replaces two-way voice with send while a message is typed in work mode", () => {
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", "work");
    const { container } = render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
    const input = container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!;
    const composer = input.closest("form")!;

    expect(composer.querySelector('[aria-label="Bật chế độ 2 chiều"]')).not.toBeNull();
    expect(composer.querySelector('button[type="submit"]')).toBeNull();

    fireEvent.change(input, { target: { value: "Hãy giúp tôi" } });
    expect(composer.querySelector('[aria-label="Bật chế độ 2 chiều"]')).toBeNull();
    expect(composer.querySelector('button[type="submit"]')).not.toBeNull();

    fireEvent.change(input, { target: { value: "   " } });
    expect(composer.querySelector('[aria-label="Bật chế độ 2 chiều"]')).not.toBeNull();
    expect(composer.querySelector('button[type="submit"]')).toBeNull();
  });

  it("sends an attached table with a question in chat mode and clears the upload preview", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", "qa");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "qa" });
    let finishTurn!: (result: Awaited<ReturnType<typeof assistantService.turn>>) => void;
    vi.mocked(assistantService.turn).mockReturnValue(new Promise(resolve => { finishTurn = resolve; }));
    const { container } = render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [new File(["Học viên\nMinh"], "danh_sach.csv", { type: "text/csv" })] } });
    await screen.findByText("1 dòng · sẵn sàng gửi");
    const input = container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!;
    fireEvent.change(input, { target: { value: "Tóm tắt tệp này" } });
    fireEvent.click(container.querySelector<HTMLButtonElement>('button[type="submit"]')!);

    await waitFor(() => expect(assistantService.turn).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText("1 dòng · sẵn sàng gửi")).toBeNull());
    finishTurn({ status: "completed", reply: "done" });
    expect(vi.mocked(assistantService.turn).mock.calls[0]?.[0]).toMatchObject({
      mode: "qa",
      text: "Tóm tắt tệp này",
      attachment: { fileName: "danh_sach.csv", rows: [{ "Học viên": "Minh" }] },
    });
    await waitFor(() => expect(screen.queryByText("1 dòng · sẵn sàng gửi")).toBeNull());
  });

  it("retries a reused assistant request ID once with a fresh ID", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:request-id-conflict-test:company", "work");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "work" });
    const conflict = Object.assign(new Error("Mã yêu cầu đã được dùng cho nội dung khác."), { status: 409 });
    vi.mocked(assistantService.turn).mockRejectedValueOnce(conflict).mockResolvedValueOnce({ status: "completed", reply: "Đã tìm thấy nhân sự." });
    const { container } = render(<ChatbotWidget storageScope="request-id-conflict-test" mode="standalone" />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));

    fireEvent.change(container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!, { target: { value: "Danh sách nhân sự phòng IT" } });
    fireEvent.click(container.querySelector<HTMLButtonElement>('button[type="submit"]')!);

    await waitFor(() => expect(assistantService.turn).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(assistantService.turn).mock.calls;
    expect(calls[0]?.[0].requestId).not.toBe(calls[1]?.[0].requestId);
    expect(calls[1]?.[0].text).toBe("Danh sách nhân sự phòng IT");
    expect(await screen.findByText("Đã tìm thấy nhân sự.")).toBeTruthy();
  });

  it.each(["failed", "unsupported", "uncertain"] as const)("restores a manual fallback link for %s without presenting it as a result", async (status) => {
    const scope = `manual-fallback-${status}`;
    localStorage.setItem(`igen_erp_chatbot_mode:${scope}:company`, "work");
    const reply = "Hướng dẫn dự phòng: Kiểm tra học phí trước khi thao tác lại.";
    vi.mocked(assistantService.state).mockResolvedValue({
      messages: [{ role: "assistant", content: reply, createdAt: new Date().toISOString() }],
      lastReply: { status, reply, link: "/quan-ly-hoc-vien?sub=hoc-phi" },
      busy: false,
      mode: "work",
    });
    render(<ChatbotWidget storageScope={scope} mode="standalone" />);
    const link = await screen.findByRole("link", { name: "Mở phân hệ để kiểm tra" });
    expect(link.getAttribute("href")).toBe("/quan-ly-hoc-vien?sub=hoc-phi");
    expect(screen.queryByRole("link", { name: "Xem kết quả" })).toBeNull();
    expect(assistantService.turn).not.toHaveBeenCalled();
  });

  it("refreshes the employee roster after a confirmed employee update", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:employee-update-refresh-test:company", "work");
    vi.mocked(assistantService.state).mockResolvedValue({
      messages: [{ role: "assistant", content: "Mình đã chuẩn bị bản xem trước.", createdAt: new Date().toISOString() }],
      lastReply: {
        status: "confirmation",
        reply: "Mình đã chuẩn bị bản xem trước.",
        action: { id: "employee-update-action", title: "Cập nhật nhân sự", values: [] },
        link: "/nhan-su",
      },
      busy: false,
      mode: "work",
    });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "completed", reply: "Đã cập nhật số điện thoại.", link: "/nhan-su" });
    const rosterRefresh = vi.fn();
    window.addEventListener("user-mutation", rosterRefresh);
    try {
      render(<ChatbotWidget storageScope="employee-update-refresh-test" mode="standalone" />);
      fireEvent.click(await screen.findByRole("button", { name: "Xác nhận thực hiện" }));
      await waitFor(() => expect(assistantService.turn).toHaveBeenCalled());
      expect(vi.mocked(assistantService.turn).mock.calls.at(-1)?.[0]).toMatchObject({ decision: { id: "employee-update-action", confirmed: true } });
      await waitFor(() => expect(rosterRefresh).toHaveBeenCalledTimes(1));
    } finally {
      window.removeEventListener("user-mutation", rosterRefresh);
    }
  });

  it("filters a long course list by Vietnamese text and submits the selected course", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:course-selector-test:company", "work");
    const options = Array.from({ length: 12 }, (_, index) => {
      const label = index === 11 ? "Khóa học nâng cao — KH12" : `Khóa học cơ bản ${String(index + 1).padStart(2, "0")}`;
      return { label, value: label };
    });
    vi.mocked(assistantService.state).mockResolvedValue({
      messages: [
        { role: "user", content: "Tạo lớp học", createdAt: new Date().toISOString() },
        { role: "assistant", content: "Mình tìm thấy danh sách khóa học. Bạn chọn một khóa nhé.", createdAt: new Date().toISOString() },
      ],
      lastReply: {
        reply: "Mình tìm thấy danh sách khóa học. Bạn chọn một khóa nhé.",
        status: "collecting",
        referenceSelections: [{ key: "courseId", label: "Tên hoặc mã khóa học", required: true, multiple: false, options }],
      },
      busy: false,
      mode: "work",
    });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "completed", reply: "Đã chọn khóa học." });

    render(<ChatbotWidget storageScope="course-selector-test" mode="standalone" />);

    const search = await screen.findByRole("searchbox", { name: "Tìm trong danh sách tên hoặc mã khóa học" });
    expect(screen.getByRole("button", { name: "Tên hoặc mã khóa học" })).toBeTruthy();
    fireEvent.change(search, { target: { value: "khong-co" } });
    expect(screen.getByText(/Không tìm thấy lựa chọn/)).toBeTruthy();
    fireEvent.change(search, { target: { value: "nang cao" } });
    expect(screen.getByText("1 lựa chọn phù hợp.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tên hoặc mã khóa học" }));
    const selectedCourse = screen.getByRole("option", { name: "Khóa học nâng cao — KH12" });
    fireEvent.click(selectedCourse);
    expect(screen.getByText("Đang chọn: Khóa học nâng cao — KH12")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));

    await waitFor(() => expect(assistantService.turn).toHaveBeenCalled());
    expect(vi.mocked(assistantService.turn).mock.calls.at(-1)?.[0]).toMatchObject({
      referenceSelections: { courseId: ["Khóa học nâng cao — KH12"] },
    });
  });

  it("lets the user choose multiple student records and submits all selected values", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:student-multi-selector-test:company", "work");
    const options = [
      { label: "Nguyễn An — 0900000000", value: "student-a" },
      { label: "Trần Bình — 0910000000", value: "student-b" },
      { label: "Lê Chi — 0920000000", value: "student-c" },
    ];
    vi.mocked(assistantService.state).mockResolvedValue({
      messages: [
        { role: "user", content: "Gán học viên vào kỳ thi", createdAt: new Date().toISOString() },
        { role: "assistant", content: "Chọn một hoặc nhiều học viên đủ điều kiện.", createdAt: new Date().toISOString() },
      ],
      lastReply: {
        reply: "Chọn một hoặc nhiều học viên đủ điều kiện.",
        status: "collecting",
        referenceSelections: [{ key: "studentIds", label: "Học viên đủ điều kiện", required: true, multiple: true, options }],
      },
      busy: false,
      mode: "work",
    });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "confirmation", reply: "Đã tạo bản xem trước." });

    render(<ChatbotWidget storageScope="student-multi-selector-test" mode="standalone" />);

    expect(await screen.findAllByRole("checkbox")).toHaveLength(3);
    fireEvent.click(screen.getByRole("checkbox", { name: "Nguyễn An — 0900000000" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Trần Bình — 0910000000" }));
    expect(screen.getByText("Đang chọn: Nguyễn An — 0900000000, Trần Bình — 0910000000")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));

    await waitFor(() => expect(assistantService.turn).toHaveBeenCalled());
    expect(vi.mocked(assistantService.turn).mock.calls.at(-1)?.[0]).toMatchObject({
      referenceSelections: { studentIds: ["student-a", "student-b"] },
    });
  });

  it("sends a PDF file with its question and clears the composer preview", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", "qa");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "qa" });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "completed", reply: "Đã đọc tài liệu." });
    const { container } = render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));

    const file = new File(["%PDF-1.7"], "huong-dan.pdf", { type: "application/pdf" });
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [file] } });
    expect(await screen.findByText("Tệp sẽ được đọc khi gửi")).toBeTruthy();
    fireEvent.change(container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!, { target: { value: "Tóm tắt tài liệu này" } });
    fireEvent.click(container.querySelector<HTMLButtonElement>('button[type="submit"]')!);

    await waitFor(() => expect(assistantService.turn).toHaveBeenCalled());
    expect(vi.mocked(assistantService.turn).mock.calls.at(-1)?.[0]).toMatchObject({
      mode: "qa",
      text: "Tóm tắt tài liệu này",
      file,
    });
    await waitFor(() => expect(screen.queryByText("Tệp sẽ được đọc khi gửi")).toBeNull());
  });

  it("shows and sends multiple images in Trò chuyện", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", "qa");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "qa" });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "completed", reply: "Mình đã xem hai ảnh." });
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn((file: File) => `blob:${file.name}`) });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const { container } = render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));

    const images = [
      new File(["image one"], "anh-mot.png", { type: "image/png" }),
      new File(["image two"], "anh-hai.jpg", { type: "image/jpeg" }),
    ];
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(fileInput.multiple).toBe(true);
    fireEvent.change(fileInput, { target: { files: images } });

    expect(await screen.findByAltText("Xem trước ảnh anh-mot.png")).toBeTruthy();
    expect(await screen.findByAltText("Xem trước ảnh anh-hai.jpg")).toBeTruthy();
    expect(screen.getByText("Ảnh đính kèm (2/10)")).toBeTruthy();
    expect(screen.queryByText("anh-mot.png")).toBeNull();
    expect(screen.queryByText("anh-hai.jpg")).toBeNull();
    fireEvent.change(container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!, { target: { value: "So sánh hai ảnh này" } });
    fireEvent.click(container.querySelector<HTMLButtonElement>('button[type="submit"]')!);

    await waitFor(() => expect(assistantService.turn).toHaveBeenCalled());
    expect(vi.mocked(assistantService.turn).mock.calls.at(-1)?.[0]).toMatchObject({
      mode: "qa",
      text: "So sánh hai ảnh này",
      files: images,
    });
  });

  it("sends an image with an ERP request in work mode", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", "work");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "work" });
    vi.mocked(assistantService.turn).mockResolvedValue({ status: "collecting", reply: "Mình cần thêm email." });
    const { container } = render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));

    const file = new File(["image bytes"], "cccd.png", { type: "image/png" });
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [file] } });
    expect(await screen.findByAltText("Xem trước ảnh cccd.png")).toBeTruthy();
    expect(screen.queryByText("cccd.png")).toBeNull();
    expect(screen.queryByText("Tệp sẽ được đọc khi gửi")).toBeNull();
    fireEvent.change(container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!, { target: { value: "Tạo nhân sự theo thông tin trên CCCD này" } });
    fireEvent.click(container.querySelector<HTMLButtonElement>('button[type="submit"]')!);

    await waitFor(() => expect(assistantService.turn).toHaveBeenCalled());
    expect(vi.mocked(assistantService.turn).mock.calls.at(-1)?.[0]).toMatchObject({
      mode: "work",
      text: "Tạo nhân sự theo thông tin trên CCCD này",
      file,
    });
  });

  it.each([
    { fileName: "logo.png", mimeType: "image/png", selector: "img", label: "Xem trước ảnh logo.png" },
    { fileName: "gioi-thieu.mp4", mimeType: "video/mp4", selector: "video", label: "Xem trước video gioi-thieu.mp4" },
  ])("shows a direct preview for $selector attachments", async ({ fileName, mimeType, selector, label }) => {
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", "qa");
    vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "qa" });
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:chat-preview") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const { container } = render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));

    fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files: [new File(["media"], fileName, { type: mimeType })] },
    });

    const preview = selector === "img"
      ? await screen.findByAltText(label)
      : await screen.findByLabelText(label);
    expect(preview.tagName.toLocaleLowerCase()).toBe(selector);
    expect(preview.getAttribute("src")).toBe("blob:chat-preview");
    if (selector === "video") expect(preview.hasAttribute("controls")).toBe(true);
  });

  it("keeps the ordinary composer without the prompt library on Basic", () => {
    legalAccess.personalize = false;
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", "qa");
    const { container } = render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
    expect(container.querySelector("#erp-chatbot-input")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Mở thư viện câu lệnh mẫu" })).toBeNull();
  });

  it("inserts a library prompt into the composer and shows editable placeholder chips", async () => {
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", "qa");
    const { container } = render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);

    fireEvent.click(screen.getByRole("button", { name: "Mở thư viện câu lệnh mẫu" }));
    fireEvent.click(await screen.findByRole("button", { name: "Dùng mẫu: Lập kế hoạch nội dung mạng xã hội" }));

    const input = container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!;
    expect(input.value).toContain("Bạn là chuyên gia marketing.");

    // Verify placeholder chips are displayed
    const placeholderRegion = container.querySelector('[aria-label="Các vị trí cần điền"]');
    expect(placeholderRegion).not.toBeNull();
    expect(placeholderRegion?.textContent).toContain("[thời gian]");
    expect(placeholderRegion?.textContent).toContain("[sản phẩm/dịch vụ]");

    // Clicking a placeholder chip selects that text in the textarea
    const timeChip = screen.getByRole("button", { name: /thời gian/i });
    fireEvent.click(timeChip);
    expect(input.selectionStart).toBe(input.value.indexOf("[thời gian]"));
    expect(input.selectionEnd).toBe(input.value.indexOf("[thời gian]") + "[thời gian]".length);
  }, 15000);

  it("opens the latest meeting result instead of the default chat when returning to the assistant", () => {
    const key = "igen_erp_meeting_minutes:welcome-test:company";
    const entry = {
      id: "finished", title: "Họp cuối tháng", notes: "", transcript: "Đã chốt lịch",
      summary: "Chốt lịch vào thứ hai", fileName: "hop.webm", createdAt: new Date().toISOString(),
    };
    localStorage.setItem(key, JSON.stringify([entry]));
    sessionStorage.setItem(key + ":current", entry.id);
    try {
      render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
      expect(screen.getByRole("heading", { name: entry.title })).toBeTruthy();
      expect(screen.getByText(entry.summary)).toBeTruthy();
      expect(screen.queryByText("Bắt đầu ghi âm")).toBeNull();
    } finally {
      sessionStorage.removeItem(key + ":current");
    }
  });

  it("reopens Notebook and Excel results from sidebar history", async () => {
    const { container } = render(<ChatbotWidget storageScope="history-links" mode="standalone" />);
    const nav = (label: string) => fireEvent.click(container.querySelector<HTMLButtonElement>(`.assistant-sidebar button[aria-label="${label}"]`)!);
    nav("Notebook");
    fireEvent.click(screen.getByRole("button", { name: /Nghiên cứu tài liệu/ }));
    nav("Lịch sử trò chuyện");
    fireEvent.click(screen.getByRole("button", { name: /Sổ dữ liệu mới.*Nghiên cứu tài liệu/ }));
    expect(screen.getByRole("heading", { name: "Nguồn tài liệu" })).toBeTruthy();
    nav("Công cụ trợ lý");
    fireEvent.click(screen.getByText("Giải thích công thức Excel"));
    vi.mocked(assistantService.turn).mockResolvedValueOnce({ status: "completed", reply: "Cộng các số" });
    fireEvent.change(screen.getByRole("textbox", { name: /Công thức cần giải thích/ }), { target: { value: "=SUM(A1:A5)" } });
    fireEvent.click(screen.getByRole("button", { name: "Giải thích" }));
    await screen.findByText("Cộng các số");
    fireEvent.click(screen.getByLabelText("Quay lại danh sách công cụ"));
    nav("Lịch sử trò chuyện");
    fireEvent.click(screen.getByRole("button", { name: /SUM\(A1:A5\)/ }));
    expect(screen.getByText("Cộng các số")).toBeTruthy();
    expect(assistantService.turn).toHaveBeenCalledOnce();
  });

  it("opens meeting notes history in the shared history view", () => {
    localStorage.setItem("igen_erp_chatbot_mode:welcome-test:company", "work");
    const { container } = render(<ChatbotWidget storageScope="welcome-test" mode="standalone" />);
    const sidebar = container.querySelector(".assistant-sidebar")!;
    fireEvent.click(sidebar.querySelector<HTMLButtonElement>('button[aria-label="Ghi chép cuộc họp"]')!);
    expect(container.querySelector('section[aria-label="Ghi chép cuộc họp"] button[aria-label="Lịch sử"]')).toBeNull();
    fireEvent.click(sidebar.querySelector<HTMLButtonElement>('button[aria-label="Lịch sử trò chuyện"]')!);
    const meetingTab = Array.from(container.querySelectorAll('div[aria-label="Loại lịch sử"] button')).find(button => button.textContent === "Ghi chép");
    expect(meetingTab?.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("Chưa có lịch sử");
    expect(container.textContent).not.toContain("Tạo ghi chép mới");
  });
});

it("keeps a single optional template form while editing acceptance quantities and the chat draft", async () => {
  vi.mocked(assistantService.state).mockResolvedValue({
    mode: "work", busy: false,
    messages: [{ role: "user", content: "Lập nghiệm thu", createdAt: new Date().toISOString() }],
    lastReply: {
      status: "collecting", reply: "Nhập khối lượng nghiệm thu",
      action: { id: "acceptance-step", title: "Lập nghiệm thu", values: [] },
      referenceSelections: [{ key: "templateId", label: "Mẫu nghiệm thu", required: false, multiple: false,
        options: [{ value: "NT", label: "Mẫu NT" }] }],
      quotationAcceptanceForm: { contractNumber: "HD-01", lines: [{ lineIndex: 0, name: "Camera", unit: "cái", contractQuantity: 5 }] },
    },
  });
  const errors = vi.spyOn(console, "error");
  try {
    const { container } = render(<ChatbotWidget storageScope="acceptance-forms" mode="standalone" quotationOnly />);
    const quantity = await screen.findByRole("spinbutton", { name: "Khối lượng nghiệm thu cho Camera" });
    fireEvent.change(quantity, { target: { value: "3" } });
    const input = container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!;
    for (const draft of ["b", "bỏ", "bỏ qua"]) fireEvent.change(input, { target: { value: draft } });
    expect(screen.getAllByRole("form", { name: "Bổ sung thông tin" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Tiếp tục" })).toHaveLength(1);
    expect((quantity as HTMLInputElement).value).toBe("3");
    expect(errors.mock.calls.some(call => String(call[0]).includes("same key"))).toBe(false);
  } finally { errors.mockRestore(); }
});

it.each([
  "chọn xong rồi đó. mẫu thì chọn ngẫu nhiên đi",
  "đã chọn xong tạo đi. mẫu thì chọn ngẫu nhiên",
  "dùng mẫu BG-2026-00002-nhap(2)",
  "mau thi chon ngau nhien, xong roi day",
])("keeps checked products while choosing a template for %s", async phrase => {
  vi.mocked(assistantService.state).mockResolvedValue({
    mode: "work", busy: false,
    messages: [{ role: "user", content: "Tạo dự toán", createdAt: new Date().toISOString() }],
    lastReply: { status: "collecting", reply: "Chọn mẫu và sản phẩm", referenceSelections: [
      { key: "templateId", label: "Mẫu dự toán", required: true, multiple: false, options: [{ value: "T1", label: "BG-2026-00002-nhap (2).xlsx · BG 2026 00002 nhap (2)" }] },
      { key: "items", label: "Sản phẩm", required: true, multiple: true, quotationProducts: true, options: [{ value: "SP01", label: "Máy lọc" }] },
    ] },
  });
  const { container } = render(<ChatbotWidget storageScope="estimate-missing" mode="standalone" quotationOnly />);
  const product = await screen.findByRole("checkbox", { name: "Máy lọc" }) as HTMLInputElement;
  fireEvent.click(product);
  const input = container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!;
  fireEvent.change(input, { target: { value: "xong rồi đấy" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByText(/Bạn chọn thêm Mẫu dự toán/)).toBeTruthy();
  expect(product.checked).toBe(true);
  expect(assistantService.turn).not.toHaveBeenCalled();
  vi.mocked(assistantService.turn).mockResolvedValue({ status: "collecting", reply: "Đã nhận" });
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText(/Ghi chú.*Máy lọc/), { target: { value: "Tầng 2" } });
  fireEvent.change(input, { target: { value: "dùng mẫu không tồn tại" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByText(/Bạn chọn lại mẫu/)).toBeTruthy();
  expect(assistantService.turn).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: phrase } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(assistantService.turn).toHaveBeenCalledTimes(1));
  const payload = vi.mocked(assistantService.turn).mock.calls[0][0];
  expect(payload.referenceSelections).toEqual({ templateId: ["T1"], items: ["SP01"] });
  expect(payload.quotationProducts).toEqual([{ value: "SP01", quantity: 3, note: "Tầng 2" }]);
  expect(payload.decision).toBeUndefined();
  expect(payload.text).toBeUndefined();
});

it.each(["đủ rồi", "đã chọn xong", "xong rồi đấy", "Tôi đã chọn xong sản phẩm rồi nhé!", "minh tich xong roi nha", "chọn xong rồi, tiếp tục giúp mình"])("continues the estimate with product details on Enter for %s", async phrase => {
  vi.mocked(assistantService.state).mockResolvedValue({
    mode: "work", busy: false,
    messages: [{ role: "user", content: "Tạo dự toán", createdAt: new Date().toISOString() }],
    lastReply: { status: "collecting", reply: "Chọn sản phẩm", acceptsQuotationProducts: true,
      action: { id: "estimate", title: "Tạo dự toán", values: [] },
      referenceSelections: [
        { key: "items", label: "Sản phẩm dự toán", required: true, multiple: true, quotationProducts: true,
          options: [{ value: "SP01", label: "Máy lọc" }, { value: "SP02", label: "Vòi nước" }] },
      ] },
  });
  vi.mocked(assistantService.turn).mockResolvedValue({ status: "collecting", reply: "Chọn mẫu dự toán" });
  const { container } = render(<ChatbotWidget storageScope="estimate-continue" mode="standalone" quotationOnly />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Máy lọc" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Vòi nước" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Vòi nước" }));
  const quantity = screen.getByRole("spinbutton", { name: /Số lượng.*Máy lọc/ });
  fireEvent.change(quantity, { target: { value: "2.5" } });
  fireEvent.change(screen.getByLabelText(/Ghi chú.*Máy lọc/), { target: { value: "Giao sáng" } });
  const input = container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!;
  fireEvent.change(input, { target: { value: phrase } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(assistantService.turn).toHaveBeenCalledTimes(1));
  const payload = vi.mocked(assistantService.turn).mock.calls[0][0];
  expect(payload.referenceSelections).toEqual({ items: ["SP01"] });
  expect(payload.quotationProducts).toEqual([{ value: "SP01", quantity: 2.5, note: "Giao sáng" }]);
  expect(payload.decision).toBeUndefined();
  expect(payload.text).toBeUndefined();
});

it.each(["Đồng ý nhé!", "du san pham roi day tao di", "chọn xong rồi", "Đủ sản phẩm rồi đấy, tạo báo giá đi!"])("submits checked quotation products for %s", async phrase => {
  vi.mocked(assistantService.state).mockResolvedValue({
    mode: "work", busy: false,
    messages: [{ role: "user", content: "Lập báo giá", createdAt: new Date().toISOString() }],
    lastReply: { status: "collecting", reply: "Chọn sản phẩm", referenceSelections: [
      { key: "items", label: "Sản phẩm", required: true, multiple: true, options: [{ value: "SP01", label: "Máy lọc" }] },
    ] },
  });
  vi.mocked(assistantService.turn).mockResolvedValue({ status: "collecting", reply: "Bạn cần bao nhiêu?" });
  const { container } = render(<ChatbotWidget storageScope="chat-continue" mode="standalone" quotationOnly />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Máy lọc" }));
  const input = container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!;
  fireEvent.change(input, { target: { value: "chưa chọn xong" } });
  fireEvent.submit(input.form!);
  expect(assistantService.turn).not.toHaveBeenCalled();
  expect((screen.getByRole("checkbox", { name: "Máy lọc" }) as HTMLInputElement).checked).toBe(true);
  fireEvent.change(input, { target: { value: phrase } });
  fireEvent.submit(input.form!);
  await waitFor(() => expect(assistantService.turn).toHaveBeenCalledTimes(1));
  const payload = vi.mocked(assistantService.turn).mock.calls[0][0];
  expect(payload.referenceSelections).toEqual({ items: ["SP01"] });
  expect(payload.decision).toBeUndefined();
  expect(payload.text).toBeUndefined();
});

it.each([
  ["đã chọn xong", false], ["xong rồi đấy", false], ["đúng rồi", true], ["Mình xác nhận nhé!", true], ["dung roi", true],
  ["đủ rồi đấy tạo đi", true], ["du san pham roi day tao di", true], ["Chọn xong rồi, lập báo giá giúp mình nhé!", true],
  ["đủ rồi đấy, chưa tạo nhé", false], ["đủ rồi đấy tạo đi nhưng đổi số lượng", false], ["tạo báo giá được chưa?", false],
  ["dung tao", false],
  ["Cứ theo phương án đang hiện mà triển khai cho anh", false],
  ["đúng rồi?", false], ["đúng rồi nhưng đổi số lượng", false], ["dừng rồi", false],
])("routes quotation preview reply %s", async (phrase, confirms) => {
  vi.mocked(assistantService.state).mockResolvedValue({
    mode: "work", busy: false,
    messages: [{ role: "assistant", content: "Kiểm tra báo giá", createdAt: new Date().toISOString() }],
    lastReply: { status: "confirmation", reply: "Kiểm tra báo giá", action: { id: "preview-123", title: "Lập báo giá", values: [] } },
  });
  vi.mocked(assistantService.turn).mockResolvedValue({ status: "completed", reply: "Đã xử lý" });
  const { container } = render(<ChatbotWidget storageScope="quote-confirmation" mode="standalone" quotationOnly />);
  await screen.findByRole("button", { name: "Xác nhận thực hiện" });
  const input = container.querySelector<HTMLTextAreaElement>("#erp-chatbot-input")!;
  fireEvent.change(input, { target: { value: phrase } });
  fireEvent.submit(input.form!);
  await waitFor(() => expect(assistantService.turn).toHaveBeenCalledTimes(1));
  const payload = vi.mocked(assistantService.turn).mock.calls[0][0];
  expect(payload.decision).toEqual(confirms ? { id: "preview-123", confirmed: true } : undefined);
  expect(payload.text).toBe(confirms ? undefined : phrase);
  expect(payload.previewId).toBe(confirms ? undefined : "preview-123");
});

it("offers legal mode only to enabled readers and sends the selected mode", async () => {
  const scope = "legal-mode-test";
  localStorage.setItem("igen_erp_chatbot_mode:" + scope + ":company", "qa");
  vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "qa" });
  vi.mocked(assistantService.turn).mockResolvedValue({ status: "completed", reply: "Kết quả tra cứu" });
  const widget = () => <ChatbotWidget storageScope={scope} mode="standalone" />;
  const { container, rerender } = render(widget());
  const toggle = () => screen.queryByRole("button", { name: "Hỏi về pháp luật" });
  await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));
  expect(toggle()).toBeNull();
  legalAccess.enabled = true;
  rerender(widget());
  expect(toggle()).toBeNull();
  legalAccess.read = true;
  rerender(widget());
  fireEvent.click(toggle()!);
  expect(toggle()?.getAttribute("aria-pressed")).toBe("true");
  expect(toggle()?.classList.contains("assistant-legal-toggle")).toBe(true);
  expect(toggle()?.classList.contains("bg-primary")).toBe(true);
  expect(screen.getByText("Đang bật tra cứu kho pháp luật dùng chung.").id).toBe(toggle()?.getAttribute("aria-describedby"));
  expect(screen.queryByText(/văn bản riêng của doanh nghiệp/)).toBeNull();
  fireEvent.change(container.querySelector("#erp-chatbot-input")!, { target: { value: "Nghỉ cưới mấy hôm?" } });
  fireEvent.click(container.querySelector('button[type="submit"]')!);
  await screen.findByText("Kết quả tra cứu");
  expect(vi.mocked(assistantService.turn).mock.calls.at(-1)?.[0]).toMatchObject({ legalMode: true, mode: "qa" });
  fireEvent.click(toggle()!);
  expect(toggle()?.getAttribute("aria-pressed")).toBe("false");
  expect(screen.queryByText("Đang bật tra cứu kho pháp luật dùng chung.")).toBeNull();
});


it("shows one temporary chat update only after a slow legal lookup", async () => {
  legalAccess.enabled = legalAccess.read = true;
  localStorage.setItem("igen_erp_chatbot_mode:legal-progress:company", "qa");
  vi.mocked(assistantService.state).mockResolvedValue({ messages: [], lastReply: null, busy: false, mode: "qa" });
  vi.mocked(assistantService.legalProgress).mockResolvedValueOnce("searching").mockResolvedValue("verifying");
  let finish!: () => void;
  vi.mocked(assistantService.turn).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: "completed", reply: "Kết quả tra cứu" });
  }));
  const { container } = render(<ChatbotWidget storageScope="legal-progress" mode="standalone" />);
  await waitFor(() => expect((screen.getByRole("button", { name: "Đính kèm tệp" }) as HTMLButtonElement).disabled).toBe(false));
  const toggle = await screen.findByRole("button", { name: "Hỏi về pháp luật" });
  await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(toggle);
  vi.useFakeTimers();
  fireEvent.change(container.querySelector("#erp-chatbot-input")!, { target: { value: "Luật lao động mới nhất 2026" } });
  fireEvent.click(container.querySelector('button[type="submit"]')!);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(screen.getByText("Đang tra cứu pháp luật")).toBeTruthy();
  const notice = /Mình đang tra cứu các văn bản pháp luật/;
  await act(async () => { await vi.advanceTimersByTimeAsync(4999); });
  expect(screen.queryByText(notice)).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(screen.getByText(notice).closest('[role="status"]')).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
  expect(screen.queryByText(notice)).toBeNull();
  expect(screen.getAllByText(/Mình đang kiểm tra lại các nhận định/)).toHaveLength(1);
  expect(vi.mocked(assistantService.legalProgress).mock.calls[0][0]).toBe(vi.mocked(assistantService.turn).mock.calls[0][0].requestId);
  await act(async () => { finish(); await vi.advanceTimersByTimeAsync(1000); });
  expect(screen.getByText("Kết quả tra cứu")).toBeTruthy();
  expect(vi.mocked(assistantService.legalProgress).mock.calls[0][1].aborted).toBe(true);
  expect(screen.queryByText(notice)).toBeNull();
  expect(assistantService.turn).toHaveBeenCalledTimes(1);
});
