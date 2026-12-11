const digits = ["khong", "mot", "hai", "ba", "bon", "nam", "sau", "bay", "tam", "chin"];

export function quotationBudget(text: string) {
  const source = text.normalize("NFC");
  const folded = source.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d").toLowerCase();
  const match = folded.match(/\b(?:ngan sach(?:\s+(?:toi da|du kien|khoang|len|xuong|con|thanh))?|toi da|khong qua|chi phi co the bo ra)\s*(?:la\s+|:\s*)?((?:\d+(?:[.,]\d+)*|(?:mot|hai|ba|bon|nam|sau|bay|tam|chin|muoi)(?:\s+(?:muoi|mot|hai|ba|tu|bon|lam|nam|sau|bay|tam|chin))*)\s*(?:trieu|ty|nghin|ngan|tr|k|dong|vnd)(?:\s+ruoi)?(?:\s+dong)?)\b/);
  if (!match || match.index === undefined) return;
  const amount = readVietnameseAmount(match[1]);
  if (amount && amount > 0) return { amount, phrase: source.slice(match.index, match.index + match[0].length) };
}

/** Reads a quantity or VND amount after the caller has identified the field. */
export function readVietnameseAmount(raw: string): number | undefined {
  const text = raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/đ/g, "d")
    .trim().replace(/\s*(?:dong|vnd|₫|d)$/, "").trim();
  const match = text.match(/^(.+?)(?:\s*(ty|trieu|tr|nghin|ngan|k))?(\s+ruoi)?$/);
  if (!match) return;
  const [, value, unit, half] = match;
  let base: number;
  if (/^\d{1,3}(?:\.\d{3})+$/.test(value)) base = Number(value.replace(/\./g, ""));
  else if (/^\d+(?:[.,]\d+)?$/.test(value)) base = Number(value.replace(",", "."));
  else {
    const [before, after, ...extra] = value.split(/\bmuoi\b/);
    if (extra.length) return;
    const digit = (word: string) => digits.indexOf(word.replace(/^lam$/, "nam").replace(/^tu$/, "bon"));
    if (after === undefined) base = digit(before.trim());
    else {
      const tens = before.trim() ? digit(before.trim()) : 1;
      const ones = after.trim() ? digit(after.trim()) : 0;
      if (tens < 1 || ones < 0) return;
      base = tens * 10 + ones;
    }
  }
  if (base < 0) return;
  const scale = unit === "ty" ? 1e9 : unit === "trieu" || unit === "tr" ? 1e6 : unit ? 1e3 : 1;
  const amount = (base + (half ? 0.5 : 0)) * scale;
  return Number.isSafeInteger(amount) ? amount : undefined;
}
