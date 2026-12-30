import { CompanyModel } from "../../../../model/company.model";

type DepositConfig = { enabled?: boolean; depositEnabled?: boolean; depositPercent?: number };

export function messengerDepositPercent(config?: DepositConfig | null) {
  if (!config?.enabled || !config.depositEnabled) return 0;
  const percent = Number(config.depositPercent ?? 30);
  return Number.isInteger(percent) && percent >= 1 && percent <= 100 ? percent : 0;
}

// The model gets public policy only. Credentials, account details and notification
// settings stay in the transaction services.
export async function readMessengerDepositGuidance(companyCode: string) {
  const company = await CompanyModel.findOne({ code: companyCode.trim().toUpperCase() })
    .select("sepayConfig.enabled sepayConfig.depositEnabled sepayConfig.depositPercent").lean();
  const percent = messengerDepositPercent(company?.sepayConfig);
  if (!company?.sepayConfig) return "";
  return [
    percent ? "Mức cọc mặc định cho đơn Messenger là " + percent + "%, tùy chính sách miễn cọc của đơn."
      : "Doanh nghiệp chưa bật yêu cầu cọc tự động cho đơn Messenger.",
    "Chỉ giải thích chính sách khi khách hỏi. Ưu tiên kết quả giao dịch cụ thể từ hệ thống. Không tự yêu cầu chuyển tiền, tạo mã QR hay xác nhận đã nhận tiền.",
  ].join(" ");
}

export function summaryHasTotal(summary: string, amount: number) {
  const totals = [...summary.matchAll(/(?:tổng(?: cộng| tiền| đơn hàng| giá trị đơn hàng)?|thành tiền)\s*(?:là)?\s*[:=]?\s*(\d{1,3}(?:[., ]\d{3})+|\d+)\s*(k|nghìn|ngàn|đồng|đ|vnd|₫)?(?![\p{L}\d]|[.,]\d)/giu)];
  if (totals.length !== 1) return false;
  const [, value, unit] = totals[0];
  return Number(value.replace(/[., ]/g, "")) * (/^(k|nghìn|ngàn)$/iu.test(unit) ? 1000 : 1) === amount;
}
