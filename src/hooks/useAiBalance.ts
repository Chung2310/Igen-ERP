import { useEffect, useState } from "react";
import { aiCreditService, type AiCreditBalance } from "../services/aiCreditService";
import { socketService } from "../services/socketService";

export function useAiBalance(userId?: string, companyCode?: string, interval = 60_000) {
  const [result, setResult] = useState<{ userId: string; companyCode: string; balance: AiCreditBalance | null }>();
  useEffect(() => {
    if (!userId || !companyCode) return;
    let active = true;
    let sequence = 0;
    const reload = async () => {
      const request = ++sequence;
      const balance = await aiCreditService.getBalance().catch(() => null);
      if (active && sequence === request) setResult({ userId, companyCode, balance });
    };
    const unsubscribe = socketService.on("ai-subscription:updated", event => {
      if (event?.companyCode?.toUpperCase() === companyCode.toUpperCase()) void reload();
    });
    void reload();
    const timer = window.setInterval(reload, interval);
    window.addEventListener("focus", reload);
    window.addEventListener("ai-wallet:paid", reload);
    return () => {
      active = false;
      unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener("focus", reload);
      window.removeEventListener("ai-wallet:paid", reload);
    };
  }, [userId, companyCode, interval]);
  return result && result.userId === userId && result.companyCode === companyCode ? result.balance : undefined;
}
