import React, { useEffect, useId, useState } from "react";
import { ChevronDown, Loader2, RefreshCw, Sparkles } from "lucide-react";
import type { LeadChatSummary } from "../../../../../../shared/marketing-suite/lead-chat-summary";
import { crmService } from "../../services/crmService";

interface LeadChatSummaryBoxProps {
  leadId: string;
  initialSummary?: LeadChatSummary;
  hasConversation: boolean;
  onSummaryUpdated?: (summary: LeadChatSummary) => void;
}

function formatVietnamTime(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export const LeadChatSummaryBox: React.FC<LeadChatSummaryBoxProps> = ({
  leadId,
  initialSummary,
  hasConversation,
  onSummaryUpdated,
}) => {
  const [summary, setSummary] = useState<LeadChatSummary | undefined>(initialSummary);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const contentId = useId();

  useEffect(() => {
    setSummary(initialSummary);
    setError("");
  }, [leadId, initialSummary]);

  useEffect(() => {
    setExpanded(false);
  }, [leadId]);

  async function handleGenerate(force: boolean) {
    if (loading || !hasConversation) return;
    setExpanded(true);
    setLoading(true);
    setError("");
    try {
      const result = await crmService.summarizeLeadChat(leadId, force);
      setSummary(result.summary);
      onSummaryUpdated?.(result.summary);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể tóm tắt cuộc hội thoại.");
    } finally {
      setLoading(false);
    }
  }

  const updatedLabel = formatVietnamTime(summary?.updatedAt);

  return (
    <section
      aria-label="Tóm tắt cuộc hội thoại"
      className="rounded-xl border border-outline-variant bg-surface-container-low/70 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={contentId}
            onClick={() => setExpanded((current) => !current)}
            className="flex min-h-7 w-full cursor-pointer items-center gap-1.5 rounded-lg text-left focus-visible:outline-1 focus-visible:outline-primary"
          >
            <Sparkles aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
            <span className="truncate text-xs font-semibold text-on-surface">Tóm tắt cuộc hội thoại</span>
            <ChevronDown
              aria-hidden="true"
              className={`size-4 shrink-0 text-on-surface-variant transition-transform duration-150 ${expanded ? "rotate-180" : ""}`}
            />
          </button>
        </h4>
        {hasConversation && (
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGenerate(Boolean(summary))}
            className="inline-flex min-h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-1 focus-visible:outline-primary"
          >
            {loading ? (
              <Loader2 aria-hidden="true" className="size-3 animate-spin" />
            ) : (
              <RefreshCw aria-hidden="true" className="size-3 text-primary" />
            )}
            <span>{loading ? "Đang tóm tắt…" : summary ? "Cập nhật" : "Tạo tóm tắt"}</span>
          </button>
        )}
      </div>

      {expanded && (
        <div id={contentId} className="mt-2.5 space-y-2.5">
          {error && (
            <p role="alert" className="rounded-lg border border-error/30 bg-error-container px-2.5 py-1.5 text-xs text-on-error-container text-pretty">
              {error}
            </p>
          )}

          {summary?.shortSummary ? (
            <div aria-live="polite" className="space-y-2.5 text-xs leading-relaxed text-on-surface">
              <p className="rounded-lg border border-outline-variant/70 bg-surface-container-lowest p-2.5 text-pretty">
                {summary.shortSummary}
              </p>

              {summary.needs.length > 0 && (
                <div className="space-y-1">
                  <p className="font-medium text-on-surface-variant">Nhu cầu quan tâm</p>
                  <ul className="list-disc space-y-0.5 pl-4 text-on-surface">
                    {summary.needs.map((item, idx) => (
                      <li key={`need-${idx}`} className="text-pretty">{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {summary.botAdvised.length > 0 && (
                <div className="space-y-1">
                  <p className="font-medium text-on-surface-variant">Bot AI đã tư vấn & thu thập</p>
                  <ul className="list-disc space-y-0.5 pl-4 text-on-surface">
                    {summary.botAdvised.map((item, idx) => (
                      <li key={`bot-${idx}`} className="text-pretty">{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {summary.staffNotes.length > 0 && (
                <div className="space-y-1">
                  <p className="font-medium text-on-surface-variant">Nhân viên đã trao đổi</p>
                  <ul className="list-disc space-y-0.5 pl-4 text-on-surface">
                    {summary.staffNotes.map((item, idx) => (
                      <li key={`staff-${idx}`} className="text-pretty">{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {summary.objections.length > 0 && (
                <div className="space-y-1">
                  <p className="font-medium text-on-surface-variant">Điểm khách còn lăn tăn</p>
                  <ul className="list-disc space-y-0.5 pl-4 text-on-surface">
                    {summary.objections.map((item, idx) => (
                      <li key={`obj-${idx}`} className="text-pretty">{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {summary.nextAction && (
                <div className="rounded-lg border border-primary/25 bg-primary/8 px-2.5 py-2 text-pretty">
                  <span className="font-semibold text-primary">Gợi ý tiếp theo: </span>
                  <span className="text-on-surface">{summary.nextAction}</span>
                </div>
              )}

              {(updatedLabel || summary.messageCount > 0) && (
                <p className="text-[11px] tabular-nums text-on-surface-variant">
                  {[
                    updatedLabel ? `Cập nhật lúc ${updatedLabel}` : "",
                    summary.messageCount > 0 ? `${summary.messageCount} tin nhắn` : "",
                  ].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-on-surface-variant text-pretty">
              {hasConversation
                ? "Chưa có bản tóm tắt. Bấm Tạo tóm tắt để AI tổng hợp nhanh nội dung đã trao đổi với khách hàng."
                : "Lead này chưa liên kết với cuộc hội thoại nào."}
            </p>
          )}
        </div>
      )}
    </section>
  );
};
