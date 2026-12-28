import { useState } from "react";
import { useAuth } from "../../../../context/AuthContext";
import { ErpModal } from "../../../../components/common/ErpModal";
import { requestOpenCrmConversation, type ExtendedLeadCard } from "../services/crmService";
import { LeadContractReconciliation } from "../components/crm/LeadContractReconciliation";

export default function TelecomReconciliationPage() {
  const { userProfile } = useAuth();
  const historyKey = userProfile?.companyCode && userProfile.uid
    ? "igen:contract-checks:v1:" + JSON.stringify([userProfile.companyCode, userProfile.uid]) : undefined;
  const [selectedLead, setSelectedLead] = useState<ExtendedLeadCard | null>(null);
  const values = selectedLead ? [
    ["Điện thoại", selectedLead.phone],
    ["Email", selectedLead.email],
    ["Doanh nghiệp", selectedLead.company],
    ["Nhu cầu sản phẩm", selectedLead.productOfChoice],
    ["Trạng thái", selectedLead.status],
    ["Mã thuê bao", selectedLead.telecomSubscriberCode],
    ["Giá trị", selectedLead.value != null ? `${Number(selectedLead.value).toLocaleString("vi-VN")} ₫` : undefined],
    ["Ngày tạo", selectedLead.createdAt ? new Date(selectedLead.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : undefined],
  ] as const : [];
  const answers = Object.entries(selectedLead?.answers || {}).filter(([, value]) => Boolean(value?.trim()));

  return <>
    <LeadContractReconciliation presentation="page" historyKey={historyKey} onOpenLead={setSelectedLead}
      onOpenSource={photo => requestOpenCrmConversation({ platform: photo.platform, pageId: photo.pageId, conversationId: photo.conversationId })} />
    {selectedLead && <ErpModal native title={`Thông tin Lead · ${selectedLead.customerName}`} maxWidth="max-w-3xl" className="space-y-4" onClose={() => setSelectedLead(null)}>
      <dl className="grid gap-x-6 gap-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-4 sm:grid-cols-2">
        {values.filter(([, value]) => value != null && value !== "").map(([label, value]) => <div key={label} className="min-w-0">
          <dt className="text-xs font-medium text-on-surface-variant">{label}</dt>
          <dd className="mt-0.5 break-words text-sm text-on-surface">{value}</dd>
        </div>)}
        {answers.map(([key, value]) => <div key={key} className="min-w-0">
          <dt className="text-xs font-medium text-on-surface-variant">{selectedLead.intakeFields?.find(field => field.key === key)?.label || key}</dt>
          <dd className="mt-0.5 break-words text-sm text-on-surface">{value}</dd>
        </div>)}
      </dl>
    </ErpModal>}
  </>;
}
