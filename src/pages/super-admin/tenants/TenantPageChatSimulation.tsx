import React from "react";
import { PageChatSimulator, type PageChatSimulationRequest } from "../../../modules/marketing-suite/knowledge/components/knowledge/PageChatSimulator";
import { superAdminTenantIntegrationService } from "../../../services/superAdminTenantIntegrationService";

export function TenantPageChatSimulation({ code }: { code: string }) {
  const [toolbarContainer, setToolbarContainer] = React.useState<HTMLDivElement | null>(null);

  const reply = React.useCallback((input: PageChatSimulationRequest) => {
    if (input.mode === "erp") {
      if (!input.pageId?.trim()) throw new Error("Nhập mã Page trong phần Cài đặt chat để chạy flow đã lưu.");
      return superAdminTenantIntegrationService.simulatePageChatReal(code, {
        message: input.message,
        pageId: input.pageId.trim(),
        conversationKey: input.conversationKey,
        turnId: input.turnId,
      });
    }
    return superAdminTenantIntegrationService.simulatePageChat(code, {
      message: input.message,
      history: input.history.map(({ role, text }) => ({ role, text })),
      documentText: input.documentText,
      rule: input.rule,
      pageId: input.pageId?.trim() || undefined,
    });
  }, [code]);

  return <section className="flex h-[min(72vh,48rem)] min-h-[26rem] min-w-0 flex-col rounded-xl border border-outline-variant bg-surface-container-lowest" aria-label={`Mô phỏng chat Page của doanh nghiệp ${code}`}>
    <div ref={setToolbarContainer} className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-outline-variant px-4 py-2.5" />
    <PageChatSimulator toolbarContainer={toolbarContainer} storageScope={`super-admin-${code}`} onReply={reply} />
  </section>;
}
