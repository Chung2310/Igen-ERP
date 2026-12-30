import { useAiBalance } from "../../../../hooks/useAiBalance";
import { ErpLimitsPanel } from "../../../../components/ErpLimitsPanel";
import { useEffect, type SVGProps } from "react";
import { ErpTopUpPage } from "./ErpTopUpPage";
import { useAuth } from "../../../../context/AuthContext";
import AiCreditPricingPage from "./AiCreditPricingPage";
import { ModuleNavigation, ModuleNavigationButton } from "../../../../components/common/ModuleNavigation";
import { useSubTabRouter } from "../../../../hooks/useSubTabRouter";
import { AI_SUBSCRIPTION_SUB_TAB_ROUTES } from "../../../../router/subTabRoutes";
import "./ai-subscription.css";

const ICON_CUTOUT = "var(--color-surface-container-lowest)";

function CurrentPlanFilledIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <rect x="2.2" y="4.5" width="19.6" height="15" rx="3" />
      <path d="M2.2 9.4h19.6" fill="none" stroke={ICON_CUTOUT} strokeWidth="2.2" />
      <rect x="5.4" y="13.2" width="5.2" height="2.6" rx="1.1" fill={ICON_CUTOUT} />
      <circle cx="17.2" cy="14.5" r="1.4" fill={ICON_CUTOUT} />
    </svg>
  );
}

function TopUpFilledIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M11.1 2.5a2 2 0 0 1 1.8 0l7.1 3.7a1.8 1.8 0 0 1 1 1.6v4.6a5.4 5.4 0 0 0-8.6 6.4v2.1a1.8 1.8 0 0 1-1.3-.1l-7.1-3.7A1.8 1.8 0 0 1 3 15.5V7.8a1.8 1.8 0 0 1 1-1.6l7.1-3.7Z" />
      <path d="M4.2 7.4 12 11.4l7.8-4M12 11.4v8.6" fill="none" stroke={ICON_CUTOUT} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="17.5" cy="17.5" r="4.3" />
      <path d="M17.5 15.4v4.2M15.4 17.5h4.2" fill="none" stroke={ICON_CUTOUT} strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

function StorageFilledIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M6 20a5 5 0 0 1-1-9.9 7.5 7.5 0 0 1 14.6-.5A5.4 5.4 0 0 1 17.6 20Z" />
      <path d="M12 9v7M8.5 12.5h7" fill="none" stroke={ICON_CUTOUT} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export default function AiSubscriptionPage() {
  const { userProfile } = useAuth();
  return <CompanyAiSubscription key={`${userProfile?.uid}:${userProfile?.companyCode}`} />;
}

function CompanyAiSubscription() {
  const { userProfile } = useAuth();
  const [view, setView] = useSubTabRouter(AI_SUBSCRIPTION_SUB_TAB_ROUTES, "credits");

  const balance = useAiBalance(userProfile?.uid, userProfile?.companyCode, 30_000);
  const plan = balance?.companyPlan;
  const admin = userProfile?.role === "admin";
  const extras = admin && view !== "usage";
  useEffect(() => {
    if (admin && view !== "usage" && view !== "extras" && view !== "storage") setView("extras");
    if (!admin && view !== "credits") setView("credits");
  }, [view, setView, admin]);

  return (
    <div className="ai-subscription-page flex h-full min-h-0 flex-col bg-surface font-sans" id="company_ai_subscription_page">
      <ModuleNavigation label="Gói dịch vụ và nạp thêm" activeValue={extras ? view : admin ? "usage" : "credits"}>
        <ModuleNavigationButton
          active={!extras}
          icon={<CurrentPlanFilledIcon />}
          preferProvidedIcon
          aria-pressed={!extras}
          aria-controls="ai_subscription_credits"
          onClick={() => setView(admin ? "usage" : "credits")}
        >
          {admin ? "Gói đang dùng" : "Nạp Credit"}
        </ModuleNavigationButton>
        {admin && (
          <ModuleNavigationButton
            active={view === "extras"}
            icon={<TopUpFilledIcon />}
            preferProvidedIcon
            aria-pressed={view === "extras"}
            aria-controls="erp_topups"
            onClick={() => setView("extras")}
          >
            Gói Credit
          </ModuleNavigationButton>
        )}
        {admin && (
          <ModuleNavigationButton
            active={view === "storage"}
            icon={<StorageFilledIcon />}
            preferProvidedIcon
            aria-pressed={view === "storage"}
            aria-controls="erp_topups"
            onClick={() => setView("storage")}
          >
            Gói dung lượng
          </ModuleNavigationButton>
        )}
      </ModuleNavigation>
      <div className="min-h-0 flex-1 overflow-y-auto p-1 sm:p-1.5 lg:p-0">
        <div className="ai-subscription-panel ai-subscription-content min-h-full w-full space-y-5 p-4">
          {balance === null && <p role="alert" className="text-sm text-error">Không thể tải số dư và gói AI của doanh nghiệp.</p>}
          {plan && (
            <section aria-label="Gói AI riêng của doanh nghiệp" className="space-y-1 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 text-sm text-on-surface">
              <h2 className="wrap-anywhere text-balance text-base font-semibold">Gói AI riêng · {plan.planName}</h2>
              <p role="status" className="text-pretty font-medium tabular-nums">
                Còn {plan.remaining.toLocaleString("vi-VN")} trên {plan.aiLimit.toLocaleString("vi-VN")} lượt AI
                <span className="text-on-surface-variant"> · Hết hạn {new Date(plan.expiresAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" })}</span>
              </p>
              <p className="text-pretty text-on-surface-variant">Lượt AI dùng chung cho doanh nghiệp. Trợ lý AI và các tác vụ tính theo Credit dùng số dư riêng.</p>
            </section>
          )}
          {admin && <div id="erp_topups" hidden={!extras}>{extras && <ErpTopUpPage category={view === "storage" ? "storage" : "credit"} company={userProfile.companyName || userProfile.companyCode || "Doanh nghiệp"} />}</div>}
          <div id="ai_subscription_credits" hidden={extras} className="space-y-5">
            {!extras && admin && <ErpLimitsPanel key={userProfile.subscriptionVersion + "/" + userProfile.subscriptionExpiresAt} />}
            {!admin && <AiCreditPricingPage balance={balance} />}
          </div>
        </div>
      </div>
    </div>
  );
}
