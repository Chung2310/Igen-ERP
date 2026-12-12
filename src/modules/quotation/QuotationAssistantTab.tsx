import { useAuth } from "../../context/AuthContext";
import { ChatbotWidget } from "../../components/common/ChatbotWidget";

export default function QuotationAssistantTab() {
  const { userProfile } = useAuth();
  if (!userProfile?.companyCode || !userProfile.uid) return null;

  return <div className="flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
    <ChatbotWidget
      mode="standalone"
      quotationOnly
      storageScope={userProfile.companyCode + ":" + userProfile.uid + ":quotation"}
    />
  </div>;
}
