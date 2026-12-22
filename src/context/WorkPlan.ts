import { createContext, useContext } from "react";

export const WorkPlan = createContext(false);
export const useWorkPlan = () => useContext(WorkPlan);
