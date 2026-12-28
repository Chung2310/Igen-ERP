// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AssistantStudio } from "./AssistantStudio";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("AssistantStudio", () => {
  it("hides restricted shortcuts, favorites and direct selections when the plan changes", () => {
    const favorites = ["chart", "mindmap", "slide"];
    const view = render(<AssistantStudio canUseVisualTools favoriteToolIds={favorites} />);
    for (const label of [/Tạo biểu đồ/, /Tạo Mindmap/, /Tạo slide/]) {
      expect(screen.getAllByRole("button", { name: label }).length).toBeGreaterThan(0);
    }
    view.rerender(<AssistantStudio favoriteToolIds={favorites} initialToolRequest={{ toolId: "mindmap", requestId: 1 }} />);
    expect(screen.queryByRole("button", { name: /Tạo biểu đồ|Tạo Mindmap|Tạo slide/ })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /nội dung tạo mindmap/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Tạo infographic/ })).toBeTruthy();
  });

  it("keeps embedded media tools in the campaign and respects marketing access", () => {
    window.history.replaceState(null, "", "/marketing?sub=tao-chien-dich");
    const view = render(<AssistantStudio campaignMedia />);
    expect(screen.getByRole("button", { name: /Tạo video người dẫn AI/ }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByText("Âm thanh")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Tạo infographic/ }));
    expect(screen.getByRole("form", { name: "Thiết lập tạo infographic" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "AI Studio" }));
    expect(window.location.search).toBe("?sub=tao-chien-dich");
    view.rerender(<AssistantStudio campaignMedia canUseMarketingTools />);
    expect(screen.getByRole("button", { name: /Tạo video người dẫn AI/ }).hasAttribute("disabled")).toBe(false);
  });

  it("only offers tools that produce the selected campaign medium", () => {
    const view = render(<AssistantStudio campaignMedia campaignKind="image" />);
    expect(screen.getByText("Tạo infographic")).toBeTruthy();
    expect(screen.queryByText("Tạo video")).toBeNull();
    view.rerender(<AssistantStudio campaignMedia campaignKind="video" />);
    expect(screen.getByText("Tạo video")).toBeTruthy();
    expect(screen.queryByText("Tạo infographic")).toBeNull();
  });

  it("opens the shared iGenCut editor inside AI Studio and returns to Video", async () => {
    window.history.replaceState(null, "", "/chien-dich-noi-dung?sub=ai-studio");
    render(<AssistantStudio />);

    fireEvent.click(screen.getByRole("button", { name: "Video" }));
    fireEvent.click(screen.getByRole("button", { name: /Dựng video với iGenCut/ }));

    expect(await screen.findByRole("region", { name: "Thiết lập video iGenCut" }, { timeout: 10000 })).toBeTruthy();
    expect(window.location.search).toBe("?sub=ai-studio&tool=igencut");
    expect(screen.queryByText(/Bài nhận video|chiến dịch/i)).toBeNull();
    expect(screen.queryByText("Lịch sử dựng video")).toBeNull();
    const history = screen.getByRole("button", { name: "Lịch sử" });
    history.focus();
    fireEvent.click(history);
    const dialog = await screen.findByRole("dialog", { name: "Lịch sử dựng video" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(history));
    fireEvent.click(screen.getByRole("button", { name: "Dựng video" }));
    expect(await screen.findByText(/vui lòng chọn video nguồn/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "AI Studio" }));
    await waitFor(() => expect(window.location.search).toBe("?sub=ai-studio"));
    expect(screen.getByRole("button", { name: /Dựng video với iGenCut/ })).toBeTruthy();
  }, 15000);

  it("returns to the AI Studio tool list when browser back is pressed inside a tool", async () => {
    window.history.replaceState(null, "", "/marketing?sub=ai-studio");
    render(<AssistantStudio />);

    fireEvent.click(screen.getByRole("button", { name: /infographic/i }));
    expect(new URLSearchParams(window.location.search).get("sub")).toBe("ai-studio");
    expect(new URLSearchParams(window.location.search).get("tool")).toBe("infographic");
    expect(screen.getByRole("form", { name: /infographic/i })).toBeTruthy();

    window.history.back();

    await waitFor(() => {
      expect(new URLSearchParams(window.location.search).get("tool")).toBeNull();
      expect(screen.queryByRole("form", { name: /infographic/i })).toBeNull();
    });
    expect(screen.getByRole("button", { name: /infographic/i })).toBeTruthy();
  });

  it("opens the infographic workspace from the image tools", () => {
    render(<AssistantStudio />);
    fireEvent.click(screen.getByRole("button", { name: /Tạo infographic/ }));
    expect(screen.getByRole("form", { name: "Thiết lập tạo infographic" })).toBeTruthy();
    expect(screen.getByRole("img", { name: /Minh họa infographic với quy trình/ })).toBeTruthy();
  });

  it("filters tools and keeps every upcoming tool locked", () => {
    render(<AssistantStudio canUseVisualTools />);
    const studioTitle = screen.getByRole("heading", { name: "Chào mừng đến với iGen AI Studio" });
    expect(studioTitle.parentElement?.className).toContain("text-left");
    expect(studioTitle.className).toContain("text-4xl!");
    expect(studioTitle.className).toContain("flex-wrap");
    expect(studioTitle.querySelector("svg")).not.toBeNull();
    expect(screen.queryByText("Khám phá iGen AI Studio")).toBeNull();
    expect(screen.getByRole("button", { name: /YouTube/ }).querySelector('img[src="/ai-studio-youtube-summary-v6.webp"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: /Tạo slide/ }).querySelector('img[src="/ai-studio-slides-v6.webp"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: /Tạo Mindmap/ }).querySelector('img[src="/ai-studio-mindmap-v6.webp"]')).not.toBeNull();
    expect(screen.queryByRole("button", { name: /Soạn nội dung/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Video$/ }));
    const videoTool = screen.getByRole("button", { name: /Tạo video chuyên nghiệp bằng AI/ });
    const youtubeTool = screen.getByRole("button", { name: /Lấy những ý chính từ một video/ });
    expect(screen.queryByRole("button", { name: /Tạo video từ nội dung/ })).toBeNull();
    const gatedVideoTools = [
      screen.getByRole("button", { name: /Tạo video người dẫn AI/ }),
      screen.getByRole("button", { name: /Tạo chuyển động từ hình ảnh/ }),
      screen.getByRole("button", { name: /Cắt video dài thành video ngắn/ }),
    ];
    for (const tool of gatedVideoTools) {
      expect(tool).toHaveProperty("disabled", true);
      expect(within(tool).getByText("Cần quyền Marketing")).toBeTruthy();
    }
    expect(videoTool).toHaveProperty("disabled", false);
    expect(youtubeTool).toHaveProperty("disabled", true);
    expect(within(youtubeTool).getAllByText("Sắp ra mắt").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Tạo hình ảnh/ })).toBeNull();

    fireEvent.click(videoTool);
    expect(screen.getByRole("form", { name: "Thiết lập tạo video" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Tạo video chuyên nghiệp bằng AI theo ý tưởng, phong cách riêng" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "AI Studio" }));

    fireEvent.click(screen.getByRole("button", { name: "Âm thanh" }));
    const voiceGenerationTool = screen.getByRole("button", { name: /Tạo giọng đọc/ });
    expect(voiceGenerationTool).toHaveProperty("disabled", true);
    expect(within(voiceGenerationTool).getByText("Cần quyền Marketing")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Tất cả" }));
    fireEvent.click(screen.getByRole("button", { name: /Tạo slide/ }));
    expect(screen.getByRole("heading", { level: 1, name: /Tóm tắt tài liệu/ })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Chủ đề và nội dung" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "AI Studio" }));
    fireEvent.click(screen.getByRole("button", { name: /Tạo Mindmap/ }));
    expect(screen.getByRole("heading", { name: "Tạo mindmap" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Chủ đề và nội dung tạo mindmap" })).toBeTruthy();
  });

  it("enables the migrated video and voice tools with Marketing access", () => {
    render(<AssistantStudio canUseMarketingTools />);
    fireEvent.click(screen.getByRole("button", { name: "Video" }));
    expect(screen.queryByRole("button", { name: /Tạo video từ nội dung/ })).toBeNull();
    for (const name of [
      /Tạo video người dẫn AI/,
      /Tạo chuyển động từ hình ảnh/,
      /Cắt video dài thành video ngắn/,
    ]) {
      expect(screen.getByRole("button", { name })).toHaveProperty("disabled", false);
    }
    fireEvent.click(screen.getByRole("button", { name: "Âm thanh" }));
    expect(screen.getByRole("button", { name: /Tạo giọng đọc/ })).toHaveProperty("disabled", false);
  });
});
