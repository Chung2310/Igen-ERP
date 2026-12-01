// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { assistantService } from "../../services/assistantService";
import { AssistantAnswerFeedback } from "./AssistantAnswerFeedback";

vi.mock("../../services/assistantService", () => ({ assistantService: { submitAnswerFeedback: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("submits 5 stars and shows a positive thank-you popup on Like", async () => {
  vi.mocked(assistantService.submitAnswerFeedback).mockResolvedValue({ rating: 5, comment: "Rõ ràng", submittedAt: "2026-11-28T04:00:00.000Z" });
  render(<AssistantAnswerFeedback conversationId="conversation-1" answerAt="2026-11-28T04:00:00.000Z" branchId="branch-1" />);

  fireEvent.click(screen.getByRole("button", { name: "Thích câu trả lời (5 sao)" }));
  expect(screen.getByRole("dialog", { name: "Đánh giá câu trả lời" })).toBeTruthy();
  expect(screen.queryByText("Gửi đánh giá câu trả lời")).toBeNull();
  expect(screen.queryByText(/Bạn đã chọn/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Hủy" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Lý do đánh giá (bắt buộc)"), { target: { value: "Rõ ràng" } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi đánh giá" }));

  await waitFor(() => expect(assistantService.submitAnswerFeedback).toHaveBeenCalledWith(
    "conversation-1", "2026-11-28T04:00:00.000Z", 5, "Rõ ràng", "branch-1",
  ));
  expect(await screen.findByRole("dialog", { name: "Cảm ơn đánh giá tích cực" })).toBeTruthy();
  expect(screen.getByText("Cảm ơn bạn đã đánh giá tích cực. Phản hồi của bạn giúp chúng tôi tiếp tục cải thiện trợ lý ERP.")).toBeTruthy();
  expect(screen.getByRole("status")).toHaveProperty("textContent", "Đã thích (5/5 sao).");
});

it("submits 1 star and shows a review-and-improve message on Dislike", async () => {
  vi.mocked(assistantService.submitAnswerFeedback).mockResolvedValue({ rating: 1, comment: "Thiếu thông tin", submittedAt: "2026-11-28T04:00:00.000Z" });
  render(<AssistantAnswerFeedback conversationId="conversation-1" answerAt="2026-11-28T04:00:00.000Z" branchId="branch-1" />);

  fireEvent.click(screen.getByRole("button", { name: "Không thích câu trả lời (1 sao)" }));
  expect(screen.queryByText(/Bạn đã chọn/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Lý do đánh giá (bắt buộc)"), { target: { value: "Thiếu thông tin" } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi đánh giá" }));

  await waitFor(() => expect(assistantService.submitAnswerFeedback).toHaveBeenCalledWith(
    "conversation-1", "2026-11-28T04:00:00.000Z", 1, "Thiếu thông tin", "branch-1",
  ));
  expect(await screen.findByRole("dialog", { name: "Cảm ơn góp ý" })).toBeTruthy();
  expect(screen.getByText("Cảm ơn bạn đã góp ý. Chúng tôi sẽ kiểm tra đánh giá và xử lý để cải thiện câu trả lời.")).toBeTruthy();
  expect(screen.getByRole("status")).toHaveProperty("textContent", "Đã góp ý (1/5 sao).");
});

it("shows a save error next to the feedback control", async () => {
  vi.mocked(assistantService.submitAnswerFeedback).mockRejectedValue(new Error("Không thể lưu đánh giá."));
  render(<AssistantAnswerFeedback conversationId="conversation-1" answerAt="2026-11-28T04:00:00.000Z" branchId="" />);

  fireEvent.click(screen.getByRole("button", { name: "Không thích câu trả lời (1 sao)" }));
  fireEvent.change(screen.getByLabelText("Lý do đánh giá (bắt buộc)"), { target: { value: "Chưa đúng" } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi đánh giá" }));

  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Không thể lưu đánh giá.");
});
