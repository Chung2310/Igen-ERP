import { createContext, useContext } from "react";

export const CustomFieldPlan = createContext(true);
export function useCustomFieldAccess() {
  return useContext(CustomFieldPlan);
}
