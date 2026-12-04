import { useEffect, useRef, useState, type FormEvent } from "react";
import type { IndustryPackage, Payment, Scale } from "../../shared/erpPricing";
import { publicErpPurchaseService, type PublicErpPurchaseStatus } from "../../services/publicErpPurchaseService";

const number = new Intl.NumberFormat("vi-VN");
const paymentLabel: Record<Payment, string> = {
  month: "1 tháng", year: "1 năm", "two-years": "2 năm", "three-years": "3 năm",
};

type Quote = {
  code: "basic" | "advanced" | "complete";
  name: string;
  months: number;
  due: number;
  discountRate: number;
  discountAmount: number;
  industryPackageName: string;
  industryPackageMonthly: number;
  industryPackageDue: number;
};

export type CheckoutSelection = { quote: Quote; payment: Payment; scale: Scale; industryPackage: IndustryPackage };

const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Không thể tạo yêu cầu thanh toán.";

export function ErpPricingCheckout({ selection, onClose }: { selection: CheckoutSelection | null; onClose: () => void }) {
  const [customer, setCustomer] = useState({ companyName: "", contactName: "", email: "", phone: "", taxCode: "" });
  const [acceptsNoRefund, setAcceptsNoRefund] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (selection) headingRef.current?.focus();
  }, [selection]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection || busy) return;
    setBusy(true);
    setError("");
    try {
      const order = await publicErpPurchaseService.create({
        planCode: selection.quote.code,
        payment: selection.payment,
        scale: selection.scale,
        industryPackage: selection.industryPackage,
        customer,
        acceptsNoRefund: true,
      });
      window.location.assign(order.checkoutUrl);
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  if (!selection) return null;
  const { quote, payment } = selection;

  return (
    <section className="scroll-mt-20 rounded-3xl border border-outline-variant bg-surface-container-lowest p-5 shadow-sm sm:p-7" aria-labelledby="erp-checkout-title" aria-busy={busy}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="erp-checkout-title" ref={headingRef} tabIndex={-1} className="scroll-mt-20 text-balance text-xl font-semibold text-on-surface focus:outline-none">
            Đăng ký {quote.name}
          </h3>
          <p className="mt-1 text-pretty text-sm text-on-surface-variant">Thanh toán trực tiếp qua PayOS, sau đó nhân viên xác minh và kích hoạt gói.</p>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg border border-outline-variant px-3 py-2 text-sm font-medium text-on-surface-variant hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
          Đóng
        </button>
      </div>

      <div className="mt-5 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 text-sm">
        <p className="font-semibold text-on-surface">{quote.name} · {paymentLabel[payment]} · {quote.months} tháng</p>
        {quote.discountRate > 0 && <p className="mt-1 text-on-surface-variant">Ưu đãi {number.format(quote.discountRate * 100)}% · tiết kiệm {number.format(quote.discountAmount)} đ</p>}
        {quote.industryPackageDue > 0 && <p className="mt-1 text-on-surface-variant">Gói ngành {quote.industryPackageName}: {number.format(quote.industryPackageMonthly)} đ/tháng · {number.format(quote.industryPackageDue)} đ cả kỳ</p>}
        <p className="mt-2 tabular-nums text-lg font-semibold text-on-surface">PayOS thu {number.format(quote.due)} đ</p>
        <p className="mt-1 text-xs text-on-surface-variant">Tổng trước VAT theo bảng giá. Đơn đã thanh toán không hoàn tiền khi hủy.</p>
      </div>

      <form onSubmit={event => void submit(event)} className="mt-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label htmlFor="erp-order-company" className="block text-sm font-medium text-on-surface">Tên doanh nghiệp
            <input id="erp-order-company" autoComplete="organization" required minLength={2} maxLength={160} value={customer.companyName} onChange={event => setCustomer({ ...customer, companyName: event.target.value })} className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none" />
          </label>
          <label htmlFor="erp-order-contact" className="block text-sm font-medium text-on-surface">Người liên hệ
            <input id="erp-order-contact" autoComplete="name" required minLength={2} maxLength={120} value={customer.contactName} onChange={event => setCustomer({ ...customer, contactName: event.target.value })} className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none" />
          </label>
          <label htmlFor="erp-order-email" className="block text-sm font-medium text-on-surface">Email
            <input id="erp-order-email" type="email" autoComplete="email" required maxLength={254} value={customer.email} onChange={event => setCustomer({ ...customer, email: event.target.value })} className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none" />
          </label>
          <label htmlFor="erp-order-phone" className="block text-sm font-medium text-on-surface">Số điện thoại
            <input id="erp-order-phone" type="tel" autoComplete="tel" inputMode="tel" required minLength={8} maxLength={30} value={customer.phone} onChange={event => setCustomer({ ...customer, phone: event.target.value })} className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none" />
          </label>
          <label htmlFor="erp-order-tax-code" className="block text-sm font-medium text-on-surface sm:col-span-2">Mã số thuế (không bắt buộc)
            <input id="erp-order-tax-code" autoComplete="off" maxLength={30} value={customer.taxCode} onChange={event => setCustomer({ ...customer, taxCode: event.target.value })} className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none" />
          </label>
        </div>

        <label className="flex items-start gap-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-sm text-on-surface">
          <input type="checkbox" required checked={acceptsNoRefund} onChange={event => setAcceptsNoRefund(event.target.checked)} className="mt-0.5 size-4 accent-primary" />
          <span>Tôi đồng ý thanh toán toàn bộ kỳ hạn đã chọn. Khoản đã thanh toán không được hoàn lại khi hủy.</span>
        </label>

        {error && <p role="alert" className="rounded-lg border border-error bg-error-container px-3 py-2 text-sm text-on-error-container">{error}</p>}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <button type="submit" disabled={busy || !acceptsNoRefund} className="landing-rainbow-border inline-flex min-h-11 flex-1 items-center justify-center rounded-xl px-5 py-2.5 text-sm font-semibold text-on-primary shadow-sm disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? "Đang tạo thanh toán…" : `Thanh toán ${number.format(quote.due)} đ qua PayOS`}
          </button>
          <p className="pr-14 text-pretty text-xs text-on-surface-variant sm:pr-0">Sau khi PayOS xác nhận, nhân viên sẽ liên hệ kích hoạt thủ công.</p>
        </div>
      </form>
    </section>
  );
}

export function ErpPurchaseReturnStatus() {
  const params = new URLSearchParams(window.location.search);
  const orderCode = params.get("serviceOrder") || "";
  const token = params.get("token") || "";
  const cancelled = params.get("paymentCancelled") === "1";
  const [status, setStatus] = useState<PublicErpPurchaseStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function refresh() {
    if (!orderCode || !token || busy) return;
    setBusy(true);
    setError("");
    try { setStatus(await publicErpPurchaseService.status(orderCode, token)); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  useEffect(() => { if (orderCode && token) void refresh(); }, [orderCode, token]);
  if (!orderCode || !token) return null;

  return (
    <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5" aria-labelledby="erp-order-status-title" aria-live="polite">
      <h3 id="erp-order-status-title" className="text-balance font-semibold text-on-surface">Trạng thái đơn mua gói #{orderCode}</h3>
      {cancelled && <p className="mt-1 text-sm text-on-surface-variant">Bạn đã quay lại từ trang thanh toán. Đơn vẫn có thể đang chờ PayOS xác nhận.</p>}
      {status?.status === "paid_pending_activation" && <p className="mt-1 text-sm text-on-surface-variant">Đã nhận thanh toán {number.format(status.amountVnd)} đ cho gói {status.planName}. Nhân viên sẽ liên hệ để xác minh và kích hoạt.</p>}
      {status?.status === "activated" && <p className="mt-1 text-sm text-on-surface-variant">Đơn đã được kích hoạt. Nhân viên sẽ liên hệ với bạn nếu cần bổ sung thông tin.</p>}
      {status?.status === "payment_failed" && <p className="mt-1 text-sm text-on-surface-variant">PayOS chưa ghi nhận thanh toán thành công. Bạn có thể tạo lại đơn hoặc chọn tư vấn.</p>}
      {status?.status === "pending_payment" && <p className="mt-1 text-sm text-on-surface-variant">Đơn đang chờ PayOS xác nhận. Vui lòng kiểm tra lại sau ít phút.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
      {!status && !error && <p role="status" className="mt-1 text-sm text-on-surface-variant">Đang kiểm tra trạng thái thanh toán…</p>}
      <button type="button" onClick={() => void refresh()} disabled={busy} className="mt-3 min-h-10 rounded-lg border border-outline-variant px-3 py-2 text-sm font-medium text-on-surface-variant hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60">
        {busy ? "Đang kiểm tra…" : "Kiểm tra trạng thái"}
      </button>
    </section>
  );
}
