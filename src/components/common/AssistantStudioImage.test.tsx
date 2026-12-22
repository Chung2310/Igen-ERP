// @vitest-environment jsdom
import { StudioPostContext } from "./StudioPostContext";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AssistantStudioImage } from "./AssistantStudioImage";
import { requestStudioImages } from "./assistantStudioImageApi";

vi.mock("./assistantStudioImageApi", async importOriginal => ({
  ...(await importOriginal<typeof import("./assistantStudioImageApi")>()),
  requestStudioImages: vi.fn(),
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("AssistantStudioImage", () => {
  it("sends ratio, count and prompt to the backend and shows the branded model", async () => {
    vi.mocked(requestStudioImages).mockResolvedValue({ images: [{ url: "data:image/png;base64,YQ==" }], model: "iGenAI", aspectRatio: "16:9" });
    render(<AssistantStudioImage onBack={() => {}} />);
    expect(screen.getByText("iGenAI")).toBeTruthy();
    expect(screen.getByLabelText("Mô hình iGenAI").querySelector("img")?.getAttribute("src")).toBe("/igenai.png");
    expect(screen.queryByRole("button", { name: "Mô hình" })).toBeNull();
    expect(screen.queryByRole("button", { name: /chuẩn hóa/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tỷ lệ khung hình" }));
    fireEvent.click(screen.getByRole("option", { name: "16:9 · Ngang rộng" }));
    fireEvent.click(screen.getByRole("button", { name: "Số lượng hình ảnh" }));
    fireEvent.click(screen.getByRole("option", { name: "2 ảnh" }));
    fireEvent.change(screen.getByLabelText("Mô tả hình ảnh"), { target: { value: "Một khu vườn dưới nắng sớm" } });
    fireEvent.submit(screen.getByRole("form", { name: "Thiết lập tạo hình ảnh" }));
    await waitFor(() => expect(requestStudioImages).toHaveBeenCalledWith({ prompt: "Một khu vườn dưới nắng sớm", aspectRatio: "16:9", count: 2, tier: "nano-banana-21-1k" }));
    expect(screen.getByText("1 ảnh · iGenAI · 16:9")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Ảnh AI đã tạo 1" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tải ảnh" })).toBeTruthy();
  });

  it("shows a backend error beside the generate action", async () => {
    vi.mocked(requestStudioImages).mockRejectedValue(new Error("Có sự cố từ hệ thống, vui lòng tải lại sau!"));
    render(<AssistantStudioImage onBack={() => {}} />);
    fireEvent.change(screen.getByLabelText("Mô tả hình ảnh"), { target: { value: "Một bông hoa màu vàng" } });
    fireEvent.submit(screen.getByRole("form", { name: "Thiết lập tạo hình ảnh" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Có sự cố từ hệ thống, vui lòng tải lại sau!");
  });

  it("shows guidance and the illustration before generation", () => {
    render(<AssistantStudioImage onBack={() => {}} />);
    expect(screen.getByRole("img", { name: "Minh họa bãi biển, bình hoa và đồ uống được tạo bằng AI" }).getAttribute("src")).toBe("/ai-studio-image-hero.png");
    expect(screen.getByText("Mô tả ý tưởng và chọn khung hình để bắt đầu.")).toBeTruthy();
    expect(screen.queryByText("Gợi ý phong cách")).toBeNull();
  });

  it("lets the user choose the Pro 2K tier and shows its estimated total", async () => {
    vi.mocked(requestStudioImages).mockResolvedValue({ images: [{ url: "data:image/png;base64,YQ==" }], model: "iGenAI", aspectRatio: "1:1", tier: "nano-banana-pro-2k" });
    render(<AssistantStudioImage onBack={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Chất lượng hình ảnh" }));
    fireEvent.click(screen.getByRole("option", { name: "Nano Banana Pro · 2K · 5 Credit/ảnh" }));
    fireEvent.click(screen.getByRole("button", { name: "Số lượng hình ảnh" }));
    fireEvent.click(screen.getByRole("option", { name: "3 ảnh" }));
    expect(screen.getByText("Dự kiến trừ 15 Credit cho 3 ảnh.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Mô tả hình ảnh"), { target: { value: "Một căn nhà bên hồ" } });
    fireEvent.submit(screen.getByRole("form", { name: "Thiết lập tạo hình ảnh" }));
    await waitFor(() => expect(requestStudioImages).toHaveBeenCalledWith({ prompt: "Một căn nhà bên hồ", aspectRatio: "1:1", count: 3, tier: "nano-banana-pro-2k" }));
  });

  it("shows the shape and orientation of aspect ratios in the menu and selected value", () => {
    render(<AssistantStudioImage onBack={() => {}} />);
    const trigger = screen.getByRole("button", { name: "Tỷ lệ khung hình" });
    fireEvent.click(trigger);
    const portrait = screen.getByRole("option", { name: "9:16 · Dọc rộng" });
    const frame = portrait.querySelector("svg rect");
    expect(frame).toBeTruthy();
    expect(Number(frame?.getAttribute("height"))).toBeGreaterThan(Number(frame?.getAttribute("width")));
    fireEvent.click(portrait);
    expect(trigger.textContent).toContain("9:16 · Dọc rộng");
    expect(trigger.querySelector("svg rect")).toBeTruthy();
  });

  it("shows the sample style library and applies prompt and ratio on selection", () => {
    render(<AssistantStudioImage onBack={() => {}} />);
    expect(screen.getByRole("heading", { name: "Thư viện mẫu" })).toBeTruthy();
    const styleLabels = ["Poster", "Điện ảnh", "Quảng cáo", "Cổ trang", "Anime", "Ảnh thẻ", "Hoạt hình", "Banner"];
    const styleLibrary = within(screen.getByRole("region", { name: "Thư viện mẫu" }));
    const styleButtons = styleLibrary.getAllByRole("button").filter(button => button.hasAttribute("data-style-card"));
    for (const label of styleLabels) {
      expect(styleButtons.some(button => button.getAttribute("aria-label")?.includes(label))).toBe(true);
    }
    const posterButton = styleButtons.find(button => button.getAttribute("aria-label") === "Poster");
    expect(posterButton).toBeTruthy();
    fireEvent.click(posterButton!);
    const textarea = screen.getByLabelText("Mô tả hình ảnh") as HTMLTextAreaElement;
    expect(textarea.value).toContain("phong cách Poster");
    const ratioTrigger = screen.getByRole("button", { name: "Tỷ lệ khung hình" });
    expect(ratioTrigger.textContent).toContain("1:1 · Vuông");
  });
});

it("returns the selected Studio image to the campaign", async () => {
  const select = vi.fn();
  const url = "data:image/png;base64,YQ==";
  vi.mocked(requestStudioImages).mockResolvedValue({ images: [{ url }], model: "iGenAI", aspectRatio: "1:1" });
  render(<StudioPostContext.Provider value={{ select, prompt: "Ảnh cho bài viết", vertical: false }}>
    <AssistantStudioImage onBack={() => {}} />
  </StudioPostContext.Provider>);
  expect(screen.queryByLabelText("Mô tả hình ảnh")).toBeNull();
  fireEvent.submit(screen.getByRole("form", { name: "Thiết lập tạo hình ảnh" }));
  fireEvent.click(await screen.findByRole("button", { name: "Dùng ảnh 1 cho bài viết" }));
  expect(select).toHaveBeenCalledWith({ kind: "image", url });
});
