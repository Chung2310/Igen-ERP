import React from "react";
import { CheckCircle2, ThumbsDown, ThumbsUp } from "lucide-react";
import { assistantService } from "../../services/assistantService";
import { cn } from "../../modules/student-management/lib/utils";
import type { AssistantChatMessage } from "../../shared/assistant-document";
import { ErpModal } from "../../modules/student-management/components/Erp/ErpUI";

const focusClass = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container-lowest";

export function AssistantAnswerFeedback({
  conversationId,
  answerAt,
  branchId,
  initialFeedback,
}: {
  conversationId: string;
  answerAt: string;
  branchId: string;
  initialFeedback?: AssistantChatMessage["feedback"];
}) {
  const inputId = React.useId();
  const commentId = `${inputId}-comment`;
  const commentHelpId = `${inputId}-comment-help`;
  const errorId = `${inputId}-error`;
  const [thankYouOpen, setThankYouOpen] = React.useState(false);
  const [rating, setRating] = React.useState(initialFeedback?.rating || 0);
  const [comment, setComment] = React.useState(initialFeedback?.comment || "");
  const [savedRating, setSavedRating] = React.useState(initialFeedback?.rating || 0);
  const [savedComment, setSavedComment] = React.useState(initialFeedback?.comment || "");
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const thankYouTitle = savedRating >= 4 ? "Cảm ơn đánh giá tích cực" : "Cảm ơn góp ý";
  const thankYouMessage = savedRating >= 4
    ? "Cảm ơn bạn đã đánh giá tích cực. Phản hồi của bạn giúp chúng tôi tiếp tục cải thiện trợ lý ERP."
    : "Cảm ơn bạn đã góp ý. Chúng tôi sẽ kiểm tra đánh giá và xử lý để cải thiện câu trả lời.";

  const chooseRating = (value: number) => {
    setRating(value);
    setComment(savedComment);
    setError("");
    setDialogOpen(true);
  };

  const closeDialog = () => {
    if (saving) return;
    setRating(savedRating);
    setComment(savedComment);
    setError("");
    setDialogOpen(false);
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!rating || saving) return;
    if (!comment.trim()) {
      setError("Vui lòng ghi lý do đánh giá.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await assistantService.submitAnswerFeedback(conversationId, answerAt, rating, comment.trim(), branchId);
      setSavedRating(rating);
      setSavedComment(comment.trim());
      setComment(comment.trim());
      setDialogOpen(false);
      setThankYouOpen(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu đánh giá. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  };

  const isLiked = rating >= 4;
  const isDisliked = rating > 0 && rating <= 3;

  return <div role="group" aria-label="Đánh giá câu trả lời" className="flex flex-wrap items-center gap-1 text-xs text-on-surface-variant">
    <button
      type="button"
      aria-label="Thích câu trả lời (5 sao)"
      title="Thích"
      aria-pressed={isLiked}
      disabled={saving}
      onClick={() => chooseRating(5)}
      className={cn(
        "grid size-8 place-items-center rounded-md bg-transparent hover:bg-surface-container-low disabled:cursor-wait disabled:opacity-50",
        isLiked ? "text-primary" : "text-on-surface-variant/70 hover:text-on-surface",
        focusClass,
      )}
    >
      <ThumbsUp aria-hidden="true" className={cn("size-4", isLiked && "fill-primary/15 text-primary")} />
    </button>
    <button
      type="button"
      aria-label="Không thích câu trả lời (1 sao)"
      title="Không thích"
      aria-pressed={isDisliked}
      disabled={saving}
      onClick={() => chooseRating(1)}
      className={cn(
        "grid size-8 place-items-center rounded-md bg-transparent hover:bg-surface-container-low disabled:cursor-wait disabled:opacity-50",
        isDisliked ? "text-error" : "text-on-surface-variant/70 hover:text-on-surface",
        focusClass,
      )}
    >
      <ThumbsDown aria-hidden="true" className={cn("size-4", isDisliked && "fill-error/15 text-error")} />
    </button>
    {savedRating > 0 && <>
      <span role="status" className="ml-1 text-on-surface-variant">
        {savedRating >= 4 ? "Đã thích (5/5 sao)." : "Đã góp ý (1/5 sao)."}
      </span>
      <button type="button" onClick={() => chooseRating(savedRating)} className={cn("rounded px-1 py-1 text-primary underline underline-offset-2", focusClass)}>Sửa đánh giá</button>
    </>}
    <ErpModal isOpen={dialogOpen} native ariaLabel="Đánh giá câu trả lời" onClose={closeDialog} closeDisabled={saving} maxWidth="max-w-md">
      <form onSubmit={event => void save(event)} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor={commentId} className="block text-base font-medium text-on-surface">Lý do đánh giá <span className="text-error">(bắt buộc)</span></label>
          <textarea
            id={commentId}
            value={comment}
            onChange={event => setComment(event.target.value)}
            maxLength={1000}
            rows={4}
            required
            aria-describedby={`${commentHelpId}${error ? ` ${errorId}` : ""}`}
            aria-invalid={Boolean(error)}
            disabled={saving}
            placeholder="Cho biết lý do bạn thích hoặc chưa hài lòng với câu trả lời này"
            className="w-full resize-y rounded-md border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none disabled:opacity-60"
          />
          <p id={commentHelpId} className="text-sm text-on-surface-variant">Tối đa 1.000 ký tự.</p>
          {error && <p id={errorId} role="alert" className="text-pretty text-sm text-error">{error}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-outline-variant pt-3">
          <button type="submit" disabled={saving} className={cn("min-h-9 rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-on-primary hover:bg-primary/90 disabled:cursor-wait disabled:opacity-60", focusClass)}>{saving ? "Đang gửi…" : "Gửi đánh giá"}</button>
        </div>
      </form>
    </ErpModal>
    <ErpModal isOpen={thankYouOpen} native title={thankYouTitle} onClose={() => setThankYouOpen(false)} maxWidth="max-w-md">
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
          <p className="text-pretty text-sm leading-6 text-on-surface">{thankYouMessage}</p>
        </div>
        <div className="flex justify-end border-t border-outline-variant pt-3">
          <button type="button" onClick={() => setThankYouOpen(false)} className={cn("min-h-9 rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-on-primary hover:bg-primary/90", focusClass)}>Đóng</button>
        </div>
      </div>
    </ErpModal>
  </div>;
}
