import { useState } from "react";
import { ErpModal } from "../../../../../components/common/ErpModal";
import type { ExtendedLeadCard } from "../../services/crmService";
import ZaloZbsTab from "./ZaloZbsTab";

export default function ZaloLeadSendDialog({ leadIds, leads, oaId, onClose }: {
  leadIds: string[]; leads?: ExtendedLeadCard[]; oaId?: string; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return <ErpModal native title="Gửi mẫu Zalo cho Lead đã chọn" maxWidth="max-w-6xl" closeDisabled={busy} onClose={onClose}>
    <ZaloZbsTab mode="lead-send" canManage initialLeadIds={[...new Set(leadIds)]} initialLeads={leads}
      initialOaId={oaId} onBusyChange={setBusy} onBackToLeads={onClose} />
  </ErpModal>;
}
