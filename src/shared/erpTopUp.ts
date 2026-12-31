export const topUpLabels = {
  assistant: "Credit Trợ lý AI",
  credit: "Credit AI",
  storage: "Dung lượng lưu trữ",
  "video-gift": "Quà tặng video",
} as const;
export type TopUpKind = "assistant" | "credit" | "storage";
export type TopUpLedgerKind = TopUpKind | "video-gift";
export const topUpKinds: TopUpKind[] = ["assistant", "credit", "storage"];
export type TopUpOffer = {
  kind: TopUpKind;
  unitPrice: number;
  months: number;
  minimum: number;
  maximum: number;
  step: number;
};

// iGen_ERP_Bang_gia_va_Mo_hinh_tai_chinh_v11, “So sánh gói”, rows 79, 83, 102–105.
export const topUpCatalog: TopUpOffer[] = topUpKinds.filter(kind => kind !== "assistant").flatMap<TopUpOffer>(kind => kind === "storage"
  ? [{ kind, unitPrice: 15000, months: 1, minimum: 1, maximum: 100, step: 1 }]
  : [1, 12].map(months => ({ kind, unitPrice: 1000, months, minimum: 500 * months, maximum: 6000 * months, step: 500 * months })));

export function quoteTopUp(offer: TopUpOffer, quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity < offer.minimum || quantity > offer.maximum || quantity % offer.step) return null;
  const discount = offer.kind !== "storage" ? 0 : quantity === 100 ? 15 : quantity === 50 ? 10 : 0;
  const unitPrice = offer.unitPrice * (100 - discount) / 100;
  return { unitPrice, amount: unitPrice * quantity, discount };
}
export function topUpTerm(offer: TopUpOffer) {
  return offer.kind === "storage" ? "1 tháng" : offer.months === 12 ? "365 ngày" : "30 ngày";
}
export type TopUpReceipt = {
  orderCode: number;
  kind: TopUpLedgerKind;
  quantity: number;
  amount: number;
  status: "pending" | "paid" | "granted" | "failed" | "cancelled";
  createdAt: string;
  expiresAt?: string;
  remaining: number;
  checkoutUrl?: string;
};
export type TopUpSummary = {
  offers: TopUpOffer[];
  ready: boolean;
  balance: Record<TopUpLedgerKind, number>;
  videoGiftExpiresAt?: string | null;
  orders: TopUpReceipt[];
};
