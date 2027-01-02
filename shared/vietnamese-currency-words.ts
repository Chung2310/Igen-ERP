export function words(value: number, currency: string) {
  if (currency !== "VND" || !Number.isSafeInteger(Math.round(value))) return "";
  const digit = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
  const readGroup = (value: number, full: boolean) => {
    const hundreds = Math.floor(value / 100);
    const tens = Math.floor(value / 10) % 10;
    const units = value % 10;
    const parts: string[] = [];
    if (hundreds || full) parts.push(`${digit[hundreds]} trăm`);
    if (tens > 1) parts.push(`${digit[tens]} mươi`);
    else if (tens === 1) parts.push("mười");
    else if (units && (hundreds || full)) parts.push("lẻ");
    if (units) parts.push(tens > 1 && units === 1 ? "mốt" : tens > 0 && units === 5 ? "lăm" : digit[units]);
    return parts.join(" ");
  };
  const rounded = Math.round(value);
  if (rounded === 0) return "Không đồng chẵn";
  const groups: number[] = [];
  for (let rest = rounded; rest > 0; rest = Math.floor(rest / 1000)) groups.unshift(rest % 1000);
  const units = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ"];
  const result = groups.map((group, index) => {
    if (!group) return "";
    const position = groups.length - index - 1;
    return `${readGroup(group, index > 0 && group < 100)} ${units[position] ?? ""}`.trim();
  }).filter(Boolean).join(" ");
  return `${result.charAt(0).toUpperCase()}${result.slice(1)} đồng chẵn`;
}
