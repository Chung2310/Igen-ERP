import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { IndustryPackage, Payment, Scale } from "../../shared/erpPricing";
import {
  publicErpPurchaseService,
  type PublicErpPurchasePayment,
  type PublicErpPurchaseStatus,
} from "../../services/publicErpPurchaseService";
import { ErpModal } from "../common/ErpModal";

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
  const [paymentOrder, setPaymentOrder] = useState<PublicErpPurchasePayment | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<PublicErpPurchaseStatus["status"] | null>(null);
  const transferHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!selection) return;
    setPaymentOrder(null);
    setPaymentStatus(null);
    setError("");
  }, [selection]);

  useEffect(() => {
    if (paymentOrder) transferHeadingRef.current?.focus();
  }, [paymentOrder]);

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
      setPaymentOrder(order);
      setPaymentStatus("pending_payment");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!selection) return null;
  const { quote, payment, scale } = selection;
  const planTotal = quote.due - quote.industryPackageDue;

  return (
    <ErpModal
      native
      title={`Đăng ký ${quote.name}`}
      titleClassName="text-xl"
      maxWidth="max-w-4xl"
      className="space-y-4"
      onClose={onClose}
      closeDisabled={Boolean(paymentOrder && paymentStatus !== "activated" && paymentStatus !== "payment_failed")}
    >
      <section className="space-y-4" aria-busy={busy}>
        <p className="text-pretty text-sm text-on-surface-variant">Kiểm tra tổng giá, nhập thông tin quản trị viên và chuyển khoản bằng QR.</p>
        {paymentOrder && paymentStatus !== "activated" && paymentStatus !== "payment_failed" && <p role="status" className="text-pretty text-sm text-on-surface-variant">Giữ popup này mở để theo dõi thanh toán và quá trình kích hoạt tài khoản admin.</p>}

      <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 text-sm">
        <h4 className="text-balance font-semibold text-on-surface">Tóm tắt đơn hàng</h4>
        <dl className="mt-3 grid gap-2 tabular-nums text-on-surface-variant sm:grid-cols-2">
          <div><dt className="inline">Gói dịch vụ: </dt><dd className="inline font-medium text-on-surface">{quote.name}</dd></div>
          <div><dt className="inline">Thời hạn: </dt><dd className="inline font-medium text-on-surface">{paymentLabel[payment]} · {quote.months} tháng</dd></div>
          <div><dt className="inline">Quy mô: </dt><dd className="inline font-medium text-on-surface">{scale.employees} nhân sự · {scale.operators} vận hành · {scale.sales} sales · {scale.branches} chi nhánh</dd></div>
          <div><dt className="inline">Gói ERP trước ưu đãi: </dt><dd className="inline tabular-nums font-medium text-on-surface">{number.format(planTotal + quote.discountAmount)} đ</dd></div>
          {quote.discountRate > 0 && <div><dt className="inline">Ưu đãi: </dt><dd className="inline tabular-nums">{number.format(quote.discountRate * 100)}% · −{number.format(quote.discountAmount)} đ</dd></div>}
          {quote.industryPackageDue > 0 && <div><dt className="inline">Gói ngành {quote.industryPackageName}: </dt><dd className="inline tabular-nums">{number.format(quote.industryPackageDue)} đ cả kỳ ({number.format(quote.industryPackageMonthly)} đ/tháng)</dd></div>}
        </dl>
        <p className="mt-3 border-t border-outline-variant pt-3 tabular-nums text-lg font-semibold text-on-surface">Tổng thanh toán: {number.format(quote.due)} đ</p>
        <p className="mt-1 text-xs text-on-surface-variant">Giá trước VAT. Thanh toán toàn bộ kỳ hạn; khoản đã thanh toán không hoàn lại khi hủy.</p>
      </div>

      {!paymentOrder ? (
        <form onSubmit={event => void submit(event)} className="mt-5 space-y-4">
          <h4 className="text-balance font-semibold text-on-surface">Thông tin doanh nghiệp và quản trị viên</h4>
          <div className="grid gap-4 sm:grid-cols-2">
            <label htmlFor="erp-order-company" className="block text-sm font-medium text-on-surface">Tên doanh nghiệp
              <input id="erp-order-company" autoComplete="organization" required minLength={2} maxLength={160} value={customer.companyName} onChange={event => setCustomer({ ...customer, companyName: event.target.value })} className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none" />
            </label>
            <label htmlFor="erp-order-contact" className="block text-sm font-medium text-on-surface">Tên quản trị viên
              <input id="erp-order-contact" autoComplete="name" required minLength={2} maxLength={120} value={customer.contactName} onChange={event => setCustomer({ ...customer, contactName: event.target.value })} className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none" />
            </label>
            <label htmlFor="erp-order-email" className="block text-sm font-medium text-on-surface">Email đăng nhập admin
              <input id="erp-order-email" type="email" autoComplete="email" required maxLength={254} value={customer.email} onChange={event => setCustomer({ ...customer, email: event.target.value })} className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none" />
            </label>
            <label htmlFor="erp-order-phone" className="block text-sm font-medium text-on-surface">Số điện thoại quản trị viên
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
          <button type="submit" disabled={busy} className="landing-rainbow-border inline-flex min-h-11 w-full items-center justify-center rounded-xl px-5 py-2.5 text-sm font-semibold text-on-primary shadow-sm disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? "Đang tạo mã QR…" : `Tạo mã QR chuyển khoản · ${number.format(quote.due)} đ`}
          </button>
        </form>
      ) : (
        <section className="mt-5 space-y-4" aria-labelledby="erp-transfer-title" aria-live="polite">
          <div>
            <h4 id="erp-transfer-title" ref={transferHeadingRef} tabIndex={-1} className="text-balance font-semibold text-on-surface focus:outline-none">Quét QR để chuyển khoản</h4>
            <p className="mt-1 text-pretty text-sm text-on-surface-variant">Dùng đúng số tiền và nội dung bên dưới để hệ thống đối soát đơn hàng.</p>
          </div>
          <div className="grid gap-5 rounded-2xl border border-outline-variant bg-surface p-4 sm:grid-cols-[auto_1fr] sm:items-center sm:p-5">
            <img src={paymentOrder.qrImage} alt={`Mã QR chuyển khoản ${number.format(paymentOrder.amountVnd)} đồng cho đơn ${paymentOrder.orderCode}`} className="mx-auto size-64 rounded-lg bg-white object-contain p-2" />
            <dl className="space-y-2 text-sm tabular-nums">
              <div><dt className="text-on-surface-variant">Mã ngân hàng (BIN)</dt><dd className="font-medium text-on-surface">{paymentOrder.bankBin}</dd></div>
              <div><dt className="text-on-surface-variant">Số tài khoản</dt><dd className="font-medium tabular-nums text-on-surface">{paymentOrder.accountNumber}</dd></div>
              <div><dt className="text-on-surface-variant">Chủ tài khoản</dt><dd className="font-medium text-on-surface">{paymentOrder.accountName}</dd></div>
              <div><dt className="text-on-surface-variant">Số tiền</dt><dd className="font-semibold tabular-nums text-on-surface">{number.format(paymentOrder.amountVnd)} đ</dd></div>
              <div><dt className="text-on-surface-variant">Nội dung chuyển khoản</dt><dd className="font-semibold text-on-surface">{paymentOrder.transferContent}</dd></div>
              <div><dt className="text-on-surface-variant">Mã đơn</dt><dd className="font-medium tabular-nums text-on-surface">#{paymentOrder.orderCode}</dd></div>
            </dl>
          </div>
          <div className="rounded-xl border border-outline-variant p-3 text-sm">
            <h5 className="font-semibold text-on-surface">Thông tin dùng để tạo tài khoản admin</h5>
            <p className="mt-1 text-pretty text-on-surface-variant">{customer.companyName} · {customer.contactName} · {customer.email} · {customer.phone}</p>
          </div>
          <a href={paymentOrder.checkoutUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center justify-center rounded-lg border border-outline-variant px-3 py-2 text-sm font-medium text-on-surface-variant hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Mở trang thanh toán PayOS (thẻ mới)
          </a>
          <ErpPurchaseReturnStatus payment={paymentOrder} onStatusChange={setPaymentStatus} />
        </section>
      )}
      </section>
    </ErpModal>
  );
}

function PurchaseOrderStatus({ orderCode, token, cancelled, onStatusChange }: {
  orderCode: string;
  token: string;
  cancelled: boolean;
  onStatusChange?: (status: PublicErpPurchaseStatus["status"]) => void;
}) {
  const [status, setStatus] = useState<PublicErpPurchaseStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!orderCode || !token || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      const nextStatus = await publicErpPurchaseService.status(orderCode, token);
      setStatus(nextStatus);
      onStatusChange?.(nextStatus.status);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [onStatusChange, orderCode, token]);

  useEffect(() => {
    if (!status) void refresh();
    if (status?.status === "activated" || status?.status === "payment_failed") return;
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh, status?.status]);

  return (
    <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5" aria-labelledby="erp-order-status-title" aria-live="polite">
      <h4 id="erp-order-status-title" className="text-balance font-semibold tabular-nums text-on-surface">Trạng thái đơn mua gói #{orderCode}</h4>
      {cancelled && <p className="mt-1 text-sm text-on-surface-variant">Bạn đã quay lại từ trang thanh toán. Đơn vẫn có thể đang chờ xác nhận.</p>}
      {status?.status === "paid_pending_activation" && <p className="mt-1 text-pretty text-sm text-on-surface-variant">Đã nhận thanh toán {number.format(status.amountVnd)} đ. Thông tin doanh nghiệp và admin đang được xử lý; thông báo thành công sẽ hiện sau khi tài khoản và gói dịch vụ được kích hoạt.</p>}
      {status?.status === "activated" && <p role="status" className="mt-1 text-pretty text-sm font-medium text-primary">Thành công! Thanh toán đã được xác nhận, tài khoản admin đã được tạo và gói {status.planName} đã kích hoạt.</p>}
      {status?.status === "payment_failed" && <p className="mt-1 text-sm text-error">Chưa ghi nhận thanh toán thành công. Vui lòng thử lại hoặc liên hệ tư vấn.</p>}
      {status?.status === "pending_payment" && <p className="mt-1 text-sm text-on-surface-variant">Đơn đang chờ xác nhận chuyển khoản. Trạng thái sẽ tự cập nhật sau khi ngân hàng báo có.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
      {!status && !error && <p role="status" className="mt-1 text-sm text-on-surface-variant">Đang kiểm tra trạng thái thanh toán…</p>}
      <button type="button" onClick={() => void refresh()} disabled={busy} className="mt-3 min-h-10 rounded-lg border border-outline-variant px-3 py-2 text-sm font-medium text-on-surface-variant hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60">
        {busy ? "Đang kiểm tra…" : "Kiểm tra trạng thái"}
      </button>
    </section>
  );
}

export function ErpPurchaseReturnStatus({
  payment,
  onStatusChange,
}: {
  payment?: Pick<PublicErpPurchasePayment, "orderCode" | "token">;
  onStatusChange?: (status: PublicErpPurchaseStatus["status"]) => void;
} = {}) {
  const params = new URLSearchParams(window.location.search);
  const orderCode = payment ? String(payment.orderCode) : params.get("serviceOrder") || "";
  const token = payment?.token || params.get("token") || "";
  const cancelled = !payment && params.get("paymentCancelled") === "1";
  if (!orderCode || !token) return null;
  return <PurchaseOrderStatus key={`${orderCode}:${token}`} orderCode={orderCode} token={token} cancelled={cancelled} onStatusChange={onStatusChange} />;
}
