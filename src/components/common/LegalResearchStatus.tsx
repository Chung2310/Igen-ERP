import { useEffect, useState } from "react";
import { assistantService } from "../../services/assistantService";
import { legalStages, type LegalStage } from "../../shared/legal-stage";

type Props = { requestId: string; branchId: string; onReveal: () => void };

export function LegalResearchStatus({ requestId, branchId, onReveal }: Props) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    const poll = async () => {
      let stage: LegalStage | undefined;
      try {
        stage = await assistantService.legalProgress(requestId, signal, branchId);
      } catch {
        // Status is optional. Never retry the underlying question from this component.
      }
      if (signal.aborted) return;
      if (stage && Object.hasOwn(legalStages, stage)) setMessage(legalStages[stage]);
      timer = window.setTimeout(poll, 3000);
    };
    timer = window.setTimeout(() => {
      setMessage("Mình đang tra cứu các văn bản pháp luật liên quan đến câu hỏi của bạn. Mình sẽ gửi kết quả ngay tại đây.");
      void poll();
    }, 5000);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [requestId, branchId]);
  useEffect(() => {
    if (message) onReveal();
  }, [message, onReveal]);

  return (
    <div role="status" aria-atomic="true" className="assistant-thinking-status flex items-center gap-2 py-1 text-sm text-on-surface-variant">
      <span className="assistant-thinking-dots shrink-0" aria-hidden="true"><span /><span /><span /></span>
      {message ? <p className="text-pretty">{message}</p> : <span className="sr-only">Đang tra cứu pháp luật</span>}
    </div>
  );
}
