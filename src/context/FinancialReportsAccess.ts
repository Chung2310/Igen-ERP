import { createContext, useContext } from "react";

export const FinancialReportsAccess = createContext(false);
export const useFinancialReportsAccess = () => useContext(FinancialReportsAccess);
