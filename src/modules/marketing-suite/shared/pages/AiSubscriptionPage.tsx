import { useEffect } from "react";
import { CreditCard } from "lucide-react";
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
  const [view, setView] = useSubTabRouter(AI_SUBSCRIPTION_SUB_TAB_ROUTES, "credits");

  useEffect(() => {
    if (view !== "credits") setView("credits");
  }, [view, setView]);

  return (
    <div className="ai-subscription-page flex h-full min-h-0 flex-col bg-surface font-sans" id="company_ai_subscription_page">
      <ModuleNavigation label="Nạp Credit AI" activeValue="credits">
        <ModuleNavigationButton
          active
          icon={<CreditCard />}
          aria-pressed={true}
          aria-controls="ai_subscription_credits"
          onClick={() => setView("credits")}
        >
          Nạp Credit
        </ModuleNavigationButton>
      </ModuleNavigation>
      <div className="min-h-0 flex-1 overflow-y-auto p-1 sm:p-1.5 lg:p-0">
        <div className="ai-subscription-panel ai-subscription-content min-h-full w-full space-y-5 p-4">
          <div id="ai_subscription_credits">
            <AiCreditPricingPage />
          </div>
        </div>
      </div>
    </div>
  );
}
