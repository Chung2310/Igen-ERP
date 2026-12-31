import { createContext, useContext } from "react";
import { apiFetch } from "../../lib/api";
import { useEntityLabel } from "../../hooks/useEntityLabel";
import { ENTITY_LABEL_PRESETS } from "../../config/entityLabels";

export const PartnerScope = createContext({ legal: false, request: apiFetch });

export function usePartnerLabels() {
  const { legal } = useContext(PartnerScope);
  const labels = useEntityLabel(!legal);
  return legal ? { ...ENTITY_LABEL_PRESETS.customer, preset: "customer" as const } : labels;
}
