import { useMemo } from "react";
import { useAuth } from "../../context/AuthContext";
import { useBranch } from "../../context/BranchContext";
import { PartnersPage } from "../student-management/pages/Partners/PartnersPage";
import { PartnerScope } from "../student-management/pages/Partners/partnerScope";
import { apiFetch } from "../student-management/lib/api";

export default function LegalPartnerPage() {
  const { userProfile, hasPermission } = useAuth();
  const { activeBranchId } = useBranch();
  const scope = useMemo(() => ({
    legal: true,
    request: ((endpoint, options) => {
      const headers = new Headers(options?.headers);
      if (activeBranchId) headers.set("x-branch-id", activeBranchId);
      return apiFetch(endpoint.replace(/^\/partners/, "/legal-partners"), { ...options, headers });
    }) as typeof apiFetch,
  }), [activeBranchId]);
  const canManage = userProfile?.role === "admin" || userProfile?.role === "superadmin" || hasPermission("legal-partner:manage");
  return (
    <PartnerScope.Provider value={scope}>
      <div className="h-full overflow-y-auto bg-surface p-3 sm:p-6">
        <PartnersPage key={activeBranchId} canManagePartners={canManage} />
      </div>
    </PartnerScope.Provider>
  );
}
