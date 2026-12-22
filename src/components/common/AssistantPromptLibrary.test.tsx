// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantPromptLibrary } from "./AssistantPromptLibrary";

vi.mock("../../services/assistantService", () => ({ assistantService: {
  promptTemplates: async () => ({ favoriteIds: [], templates: [
    { id: "social", category: "Marketing", title: "Lập kế hoạch nội dung mạng xã hội", description: "", prompt: "Lập kế hoạch", owner: "igen" },
    { id: "competitor", category: "Kinh doanh", title: "Phân tích đối thủ cạnh tranh", description: "", prompt: "Phân tích", owner: "igen" },
    { id: "intro", category: "Marketing", title: "Viết bài giới thiệu sản phẩm", description: "", prompt: "Hãy viết bài giới thiệu sản phẩm", owner: "igen" },
  ] }),
  setPromptTemplateFavorite: async (_id: string, favorite: boolean) => ({ favorite }),
  createPromptTemplate: async (input: object) => ({ ...input, id: "new", owner: "user" }),
} }));

afterEach(() => cleanup());

describe("AssistantPromptLibrary", () => {
  it("filters sample prompts by category and search", async () => {
    render(<AssistantPromptLibrary open onClose={vi.fn()} onUsePrompt={vi.fn()} />);

    await screen.findByRole("button", { name: "Dùng mẫu: Phân tích đối thủ cạnh tranh" });
    fireEvent.click(screen.getByRole("button", { name: "Marketing" }));
    expect(screen.getByRole("button", { name: "Dùng mẫu: Lập kế hoạch nội dung mạng xã hội" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Dùng mẫu: Phân tích đối thủ cạnh tranh" })).toBeNull();

    fireEvent.change(screen.getByRole("searchbox", { name: "Tìm kiếm mẫu câu lệnh" }), { target: { value: "mạng xã hội" } });
    expect(screen.getByRole("button", { name: "Dùng mẫu: Lập kế hoạch nội dung mạng xã hội" })).not.toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Tìm kiếm mẫu câu lệnh" }), { target: { value: "không có kết quả" } });
    expect(screen.getByText("Không tìm thấy mẫu phù hợp")).not.toBeNull();
  });

  it("lets the user favorite, inspect, and insert a prompt", async () => {
    const onUsePrompt = vi.fn();
    const onClose = vi.fn();
    render(<AssistantPromptLibrary open onClose={onClose} onUsePrompt={onUsePrompt} />);

    fireEvent.click(await screen.findByRole("button", { name: "Thêm yêu thích Viết bài giới thiệu sản phẩm" }));
    fireEvent.click(screen.getByRole("button", { name: /Yêu thích/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Xem chi tiết Viết bài giới thiệu sản phẩm" }));
    expect(screen.getAllByText("Nội dung mẫu").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Dùng câu lệnh này" }));

    expect(onUsePrompt).toHaveBeenCalledWith(expect.stringContaining("Hãy viết bài giới thiệu"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("creates a personal sample and animates the drawer closed", async () => {
    const onUsePrompt = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return <AssistantPromptLibrary open={open} onClose={() => setOpen(false)} onUsePrompt={onUsePrompt} />;
    }

    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Tạo mẫu câu lệnh" }));
    fireEvent.change(screen.getByLabelText(/Tên mẫu/), { target: { value: "Mẫu thử" } });
    fireEvent.change(screen.getByLabelText(/Nội dung câu lệnh/), { target: { value: "Tóm tắt [tài liệu] thành 5 ý." } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu mẫu" }));
    await screen.findByRole("button", { name: "Dùng mẫu: Mẫu thử" });
    expect(screen.getByRole("button", { name: "Dùng mẫu: Mẫu thử" })).not.toBeNull();

    const dialog = screen.getByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Đóng thư viện câu lệnh mẫu" }));
    await waitFor(() => expect(dialog.classList.contains("translate-x-full")).toBe(true));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 500 });
  });
});
