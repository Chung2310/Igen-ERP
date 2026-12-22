import { ErpLimitsPanel } from "../../../../components/ErpLimitsPanel";
import { useEffect } from "react";
import { ErpTopUpPage } from "./ErpTopUpPage";
import { CreditCard, PackagePlus } from "lucide-react";
import { useAuth } from "../../../../context/AuthContext";
import AiCreditPricingPage from "./AiCreditPricingPage";
import { ModuleNavigation, ModuleNavigationButton } from "../../../../components/common/ModuleNavigation";
import { useSubTabRouter } from "../../../../hooks/useSubTabRouter";
import { AI_SUBSCRIPTION_SUB_TAB_ROUTES } from "../../../../router/subTabRoutes";
import "./ai-subscription.css";

export default function AiSubscriptionPage() {
  const { userProfile } = useAuth();
  return <CompanyAiSubscription key={`${userProfile?.uid}:${userProfile?.companyCode}`} />;
}

function CompanyAiSubscription() {
  const { userProfile } = useAuth();
  const [view, setView] = useSubTabRouter(AI_SUBSCRIPTION_SUB_TAB_ROUTES, "credits");

  const admin = userProfile?.role === "admin";
  const extras = admin && view !== "usage";
  useEffect(() => {
    if (admin && view !== "usage" && view !== "extras") setView("extras");
    if (!admin && view !== "credits") setView("credits");
  }, [view, setView, admin]);

  return (
    <div className="ai-subscription-page flex h-full min-h-0 flex-col bg-surface font-sans" id="company_ai_subscription_page">
      <ModuleNavigation label="Gói dịch vụ và nạp thêm" activeValue={extras ? "extras" : admin ? "usage" : "credits"}>
        <ModuleNavigationButton
          active={!extras}
          icon={<CreditCard />}
          aria-pressed={!extras}
          aria-controls="ai_subscription_credits"
          onClick={() => setView(admin ? "usage" : "credits")}
        >
          {admin ? "Gói đang dùng" : "Nạp Credit"}
        </ModuleNavigationButton>
        {admin && <ModuleNavigationButton active={extras} icon={<PackagePlus />} aria-pressed={extras}
          aria-controls="erp_topups" onClick={() => setView("extras")}>Nạp thêm ngoài gói</ModuleNavigationButton>}
      </ModuleNavigation>
      <div className="min-h-0 flex-1 overflow-y-auto p-1 sm:p-1.5 lg:p-0">
        <div className="ai-subscription-panel ai-subscription-content min-h-full w-full space-y-5 p-4">
          {admin && <div id="erp_topups" hidden={!extras}>{extras && <ErpTopUpPage company={userProfile.companyName || userProfile.companyCode || "Doanh nghiệp"} />}</div>}
          <div id="ai_subscription_credits" hidden={extras} className="space-y-5">
            {!extras && admin && <ErpLimitsPanel key={userProfile.subscriptionVersion + "/" + userProfile.subscriptionExpiresAt} />}
            {!admin && <AiCreditPricingPage />}
          </div>
        </div>
      </div>
    </div>
  );
}
