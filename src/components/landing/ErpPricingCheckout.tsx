import { InitialPasswordForm } from "../common/InitialPasswordForm";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { industryModulePrices, industryPackages } from "../../shared/erpPricing";
import type { IndustryPricingSelection, Payment, Scale } from "../../shared/erpPricing";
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
  primaryIncludedModuleCodes: string[];
};

export type CheckoutSelection = { quote: Quote; payment: Payment; scale: Scale } & IndustryPricingSelection;

const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Không thể tạo yêu cầu thanh toán.";
const fieldClass = "mt-1.5 min-h-11 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface transition-colors focus:border-primary focus:outline-none";

type CustomerDetails = { companyName: string; contactName: string; email: string; phone: string; taxCode: string };

function CheckoutProgress({ hasOrder, activated }: { hasOrder: boolean; activated: boolean }) {
  const steps = ["Thông tin đăng ký", "Chuyển khoản"];
  return (
    <ol aria-label="Tiến trình đăng ký" className="grid grid-cols-2 gap-2">
      {steps.map((label, index) => {
        const complete = index === 0 ? hasOrder : activated;
        const current = index === 0 ? !hasOrder : hasOrder && !activated;
        return (
          <li key={label} aria-current={current ? "step" : undefined}
            className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium ${
              current ? "border-primary bg-primary/5 text-primary" : complete ? "border-primary/40 bg-surface-container-lowest text-on-surface" : "border-outline-variant bg-surface-container-lowest text-on-surface-variant"
            }`}>
            <span aria-hidden="true" className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums ${
              current || complete ? "border-primary text-primary" : "border-outline text-on-surface-variant"
            }`}>{complete ? "✓" : index + 1}</span>
            <span>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function CheckoutOrderSummary({ quote, payment, scale, totalDue }: { quote: Quote; payment: Payment; scale: Scale; totalDue: number }) {
  const planTotal = quote.due - quote.industryPackageDue;
  return (
    <section aria-labelledby="erp-checkout-summary-title" className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 text-sm sm:p-5">
      <h4 id="erp-checkout-summary-title" className="text-balance font-semibold text-on-surface">Tóm tắt đơn hàng</h4>
      <dl className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2">
        <div><dt className="text-on-surface-variant">Gói dịch vụ</dt><dd className="mt-0.5 font-medium text-on-surface">{quote.name}</dd></div>
        <div><dt className="text-on-surface-variant">Thời hạn</dt><dd className="mt-0.5 font-medium text-on-surface">{paymentLabel[payment]} · {quote.months} tháng</dd></div>
        <div className="sm:col-span-2"><dt className="text-on-surface-variant">Quy mô</dt><dd className="mt-0.5 font-medium text-on-surface">{scale.employees} nhân sự · {scale.operators} vận hành · {scale.sales} sales · {scale.branches} chi nhánh</dd></div>
        <div><dt className="text-on-surface-variant">Gói ERP trước ưu đãi</dt><dd className="mt-0.5 tabular-nums font-medium text-on-surface">{number.format(planTotal + quote.discountAmount)} đ</dd></div>
        {quote.discountRate > 0 && <div><dt className="text-on-surface-variant">Ưu đãi</dt><dd className="mt-0.5 tabular-nums text-on-surface">{number.format(quote.discountRate * 100)}% · −{number.format(quote.discountAmount)} đ</dd></div>}
        {quote.industryPackageDue > 0 && <div className="sm:col-span-2"><dt className="text-on-surface-variant">Gói ngành {quote.industryPackageName}</dt><dd className="mt-0.5 tabular-nums text-on-surface">{number.format(quote.industryPackageDue)} đ cả kỳ · {number.format(quote.industryPackageMonthly)} đ/tháng</dd></div>}
      </dl>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant pt-3">
        <span className="font-medium text-on-surface">Tổng thanh toán</span>
        <strong className="tabular-nums text-lg text-on-surface">{number.format(totalDue)} đ</strong>
      </div>
      <p className="mt-1 text-xs text-on-surface-variant">Giá trước VAT. Thanh toán toàn bộ kỳ hạn; khoản đã thanh toán không hoàn lại khi hủy.</p>
    </section>
  );
}

function CustomerDetailsSummary({ customer }: { customer: CustomerDetails }) {
  const rows = [
    ["Doanh nghiệp", customer.companyName],
    ["Quản trị viên", customer.contactName],
    ["Email admin", customer.email],
    ["Điện thoại", customer.phone],
    ["Mã số thuế", customer.taxCode.trim() || "Không cung cấp"],
  ];
  return (
    <section aria-labelledby="erp-customer-summary-title" className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
      <h5 id="erp-customer-summary-title" className="text-balance text-sm font-semibold text-on-surface">Thông tin đăng ký</h5>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-on-surface-variant">{label}</dt>
            <dd className="mt-0.5 break-words font-medium text-on-surface">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function ErpPricingCheckout({ selection, onClose }: { selection: CheckoutSelection | null; onClose: () => void }) {
  const [customer, setCustomer] = useState<CustomerDetails>({ companyName: "", contactName: "", email: "", phone: "", taxCode: "" });
  const [acceptsNoRefund, setAcceptsNoRefund] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [paymentOrder, setPaymentOrder] = useState<PublicErpPurchasePayment | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<PublicErpPurchaseStatus["status"] | null>(null);
  const [accountSetupEmailStatus, setAccountSetupEmailStatus] = useState<PublicErpPurchaseStatus["accountSetupEmailStatus"]>("not_required");
  const [accountPasswordSet, setAccountPasswordSet] = useState(false);
  const setupHeadingRef = useRef<HTMLHeadingElement>(null);
  const setupActive = Boolean(paymentOrder?.setupToken && paymentStatus === "activated");
  useEffect(() => {
    if (setupActive) setupHeadingRef.current?.focus();
  }, [setupActive, accountPasswordSet]);
  const transferHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!selection) return;
    setPaymentOrder(null);
    setPaymentStatus(null);
    setAccountSetupEmailStatus("not_required");
    setAccountPasswordSet(false);
    setError("");
    setAcceptsNoRefund(false);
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
        secondIndustryPackage: selection.secondIndustryPackage,
        completeIndustryPackage: selection.completeIndustryPackage,
        extraModules: selection.extraModules,
        customer,
        acceptsNoRefund: true,
      });
      setPaymentOrder(order);
      setPaymentStatus("pending_payment");
      setAccountSetupEmailStatus("not_required");
      setAccountPasswordSet(false);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!selection) return null;
  const { quote, payment, scale } = selection;

  if (setupActive && paymentOrder?.setupToken) {
    const { orderCode, setupToken, customer: buyer } = paymentOrder;
    async function savePassword(password: string) {
      setBusy(true);
      try {
        await publicErpPurchaseService.setInitialPassword(orderCode, setupToken!, password);
        setAccountPasswordSet(true);
      } finally { setBusy(false); }
    }
    return (
      <ErpModal native title={accountPasswordSet ? "Tài khoản đã sẵn sàng" : "Đặt mật khẩu quản trị viên"}
        onClose={onClose} closeDisabled={busy} className="space-y-4">
        <h3 ref={setupHeadingRef} tabIndex={-1} className="text-balance font-semibold text-primary focus:outline-none">
          {accountPasswordSet ? "Đã lưu mật khẩu" : "Thanh toán thành công"}
        </h3>
        <p className="break-words text-pretty text-sm text-on-surface">
          {accountPasswordSet ? "Đăng nhập bằng email " : "Tạo mật khẩu cho tài khoản "}
          <strong>{buyer.email}</strong>{accountPasswordSet ? " và mật khẩu vừa đặt." : ". Bạn không cần mở email."}
        </p>
        {accountPasswordSet ? (
          <a href="/dang-nhap" className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Đến trang đăng nhập
          </a>
        ) : (
          <>
            <p className="text-pretty text-sm text-on-surface-variant">Hãy lưu mật khẩu trước khi đóng cửa sổ. Bạn có 30 phút kể từ khi tài khoản được kích hoạt.</p>
            <InitialPasswordForm onSave={savePassword} />
          </>
        )}
      </ErpModal>
    );
  }

  return (
    <ErpModal
      native
      title={`Đăng ký ${quote.name}`}
      titleClassName="text-xl"
      maxWidth="max-w-4xl"
      className="space-y-4"
      onClose={onClose}
      closeDisabled={Boolean(paymentOrder && (
        (paymentStatus !== "activated" && paymentStatus !== "payment_failed") ||
        (paymentStatus === "activated" && !accountPasswordSet && ["pending", "failed"].includes(accountSetupEmailStatus))
      ))}
    >
      <section className="space-y-4" aria-busy={busy}>
        <CheckoutProgress hasOrder={Boolean(paymentOrder)} activated={paymentStatus === "activated"} />
        {paymentOrder && paymentStatus !== "activated" && paymentStatus !== "payment_failed" && <p role="status" className="rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-3 text-pretty text-sm text-on-surface-variant">Giữ cửa sổ này mở để đặt mật khẩu ngay sau khi thanh toán thành công.</p>}
        {paymentOrder && paymentStatus === "activated" && !accountPasswordSet && accountSetupEmailStatus === "pending" && <p role="status" className="rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-3 text-pretty text-sm text-on-surface-variant">Đang gửi liên kết thiết lập mật khẩu. Popup sẽ mở lại sau khi email được xử lý.</p>}
        {paymentOrder && paymentStatus === "activated" && !accountPasswordSet && accountSetupEmailStatus === "failed" && <p role="alert" className="rounded-xl border border-error bg-error-container px-3.5 py-3 text-pretty text-sm text-on-error-container">Chưa gửi được email thiết lập mật khẩu. Hãy gửi lại liên kết bên dưới để tiếp tục.</p>}
        <CheckoutOrderSummary quote={quote} payment={payment} scale={scale} totalDue={paymentOrder?.amountVnd ?? quote.due} />

      {!paymentOrder ? (
        <form onSubmit={event => void submit(event)} className="space-y-4">
          <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 text-sm sm:p-5" aria-labelledby="erp-checkout-industry-title">
            <h4 id="erp-checkout-industry-title" className="font-semibold text-on-surface">Module ngành trong gói</h4>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-on-surface-variant">
              {selection.quote.primaryIncludedModuleCodes.map(code => {
                const module = industryModulePrices.find(item => item.code === code);
                return module ? <li key={code}>{module.name}</li> : null;
              })}
              {selection.secondIndustryPackage !== "none" && <li>{industryPackages.find(pkg => pkg.code === selection.secondIndustryPackage)?.name} (đủ gói)</li>}
              {selection.extraModules.map(code => {
                const module = industryModulePrices.find(item => item.code === code);
                return module ? <li key={code}>{module.name}</li> : null;
              })}
              {selection.industryPackage === "none" && selection.secondIndustryPackage === "none" && selection.extraModules.length === 0 && <li>Chưa chọn module ngành</li>}
            </ul>
          </section>
          <fieldset className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
            <legend className="px-1 text-sm font-semibold text-on-surface">Thông tin doanh nghiệp và quản trị viên</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <label htmlFor="erp-order-company" className="block text-sm font-medium text-on-surface">Tên doanh nghiệp
                <input id="erp-order-company" autoComplete="organization" required minLength={2} maxLength={160} value={customer.companyName} onChange={event => setCustomer({ ...customer, companyName: event.target.value })} className={fieldClass} />
              </label>
              <label htmlFor="erp-order-contact" className="block text-sm font-medium text-on-surface">Tên quản trị viên
                <input id="erp-order-contact" autoComplete="name" required minLength={2} maxLength={120} value={customer.contactName} onChange={event => setCustomer({ ...customer, contactName: event.target.value })} className={fieldClass} />
              </label>
              <label htmlFor="erp-order-email" className="block text-sm font-medium text-on-surface">Email đăng nhập admin
                <input id="erp-order-email" type="email" autoComplete="email" required maxLength={254} value={customer.email} onChange={event => setCustomer({ ...customer, email: event.target.value })} className={fieldClass} />
              </label>
              <label htmlFor="erp-order-phone" className="block text-sm font-medium text-on-surface">Số điện thoại quản trị viên
                <input id="erp-order-phone" type="tel" autoComplete="tel" inputMode="tel" required minLength={8} maxLength={30} value={customer.phone} onChange={event => setCustomer({ ...customer, phone: event.target.value })} className={fieldClass} />
              </label>
              <label htmlFor="erp-order-tax-code" className="block text-sm font-medium text-on-surface sm:col-span-2">Mã số thuế (không bắt buộc)
                <input id="erp-order-tax-code" autoComplete="off" maxLength={30} value={customer.taxCode} onChange={event => setCustomer({ ...customer, taxCode: event.target.value })} className={fieldClass} />
              </label>
            </div>
          </fieldset>

          <label className="flex items-start gap-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-sm text-on-surface">
            <input type="checkbox" required checked={acceptsNoRefund} onChange={event => setAcceptsNoRefund(event.target.checked)} className="mt-0.5 size-4 accent-primary" />
            <span>Tôi đồng ý thanh toán toàn bộ kỳ hạn đã chọn. Khoản đã thanh toán không được hoàn lại khi hủy.</span>
          </label>

          {error && <p role="alert" className="rounded-lg border border-error bg-error-container px-3 py-2 text-sm text-on-error-container">{error}</p>}
          <button type="submit" disabled={busy} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? "Đang tạo mã QR…" : `Tạo mã QR chuyển khoản · ${number.format(quote.due)} đ`}
          </button>
        </form>
      ) : (
        <section className="space-y-4" aria-labelledby="erp-transfer-title" aria-live="polite">
          <div>
            <h4 id="erp-transfer-title" ref={transferHeadingRef} tabIndex={-1} className="text-balance font-semibold text-on-surface focus:outline-none">Quét QR để chuyển khoản</h4>
            <p className="mt-1 text-pretty text-sm text-on-surface-variant">Dùng đúng số tiền và nội dung bên dưới để hệ thống đối soát đơn hàng.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-[minmax(15rem,0.9fr)_minmax(0,1.1fr)]">
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
              <img src={paymentOrder.qrImage} alt={`Mã QR chuyển khoản ${number.format(paymentOrder.amountVnd)} đồng cho đơn ${paymentOrder.orderCode}`} className="size-64 max-w-full rounded-lg bg-white object-contain p-2" />
              <p className="text-center text-sm font-medium text-on-surface">Quét mã để thanh toán đơn #{paymentOrder.orderCode}</p>
            </div>
            <dl className="grid content-start gap-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 text-sm sm:p-5">
              <div className="border-b border-outline-variant pb-2"><dt className="text-on-surface-variant">Ngân hàng</dt><dd className="mt-0.5 font-medium tabular-nums text-on-surface">{paymentOrder.bankBin}</dd></div>
              <div className="border-b border-outline-variant pb-2"><dt className="text-on-surface-variant">Số tài khoản</dt><dd className="mt-0.5 font-medium tabular-nums text-on-surface">{paymentOrder.accountNumber}</dd></div>
              <div className="border-b border-outline-variant pb-2"><dt className="text-on-surface-variant">Chủ tài khoản</dt><dd className="mt-0.5 font-medium text-on-surface">{paymentOrder.accountName}</dd></div>
              <div className="border-b border-outline-variant pb-2"><dt className="text-on-surface-variant">Số tiền chuyển</dt><dd className="mt-0.5 font-semibold tabular-nums text-on-surface">{number.format(paymentOrder.amountVnd)} đ</dd></div>
              <div><dt className="text-on-surface-variant">Nội dung chuyển khoản</dt><dd className="mt-0.5 break-words font-semibold text-on-surface">{paymentOrder.transferContent}</dd></div>
            </dl>
          </div>
          <CustomerDetailsSummary customer={paymentOrder.customer} />
          {paymentOrder.checkoutUrl && <a href={paymentOrder.checkoutUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center justify-center rounded-lg border border-outline-variant px-3 py-2 text-sm font-medium text-on-surface-variant hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            Mở trang thanh toán PayOS (thẻ mới)
          </a>}
          <ErpPurchaseReturnStatus payment={paymentOrder} onStatusChange={status => {
            setPaymentStatus(status.status);
            setAccountSetupEmailStatus(status.accountSetupEmailStatus);
            setAccountPasswordSet(status.accountPasswordSet);
          }} />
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
  onStatusChange?: (status: PublicErpPurchaseStatus) => void;
}) {
  const [status, setStatus] = useState<PublicErpPurchaseStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendingSetupEmail, setResendingSetupEmail] = useState(false);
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
      onStatusChange?.(nextStatus);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [onStatusChange, orderCode, token]);

  useEffect(() => {
    if (!status) void refresh();
    if (status?.status === "payment_failed") return;
    if (status?.status === "activated" && (status.accountPasswordSet || ["not_required", "sent", "failed"].includes(status.accountSetupEmailStatus))) return;
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh, status?.status, status?.accountPasswordSet, status?.accountSetupEmailStatus]);

  async function resendSetupEmail() {
    if (resendingSetupEmail) return;
    setResendingSetupEmail(true);
    setError("");
    try {
      const result = await publicErpPurchaseService.resendAccountSetupEmail(orderCode, token);
      setStatus(current => current ? {
        ...current,
        accountSetupEmailStatus: result.accountPasswordSet ? "not_required" : result.sent ? "sent" : "failed",
        accountSetupEmailAttemptedAt: new Date().toISOString(),
        accountPasswordSet: result.accountPasswordSet,
      } : current);
      if (status) onStatusChange?.({
        ...status,
        accountSetupEmailStatus: result.accountPasswordSet ? "not_required" : result.sent ? "sent" : "failed",
        accountSetupEmailAttemptedAt: new Date().toISOString(),
        accountPasswordSet: result.accountPasswordSet,
      });
    } catch (cause) {
      setError(errorMessage(cause));
      void refresh();
    } finally {
      setResendingSetupEmail(false);
    }
  }

  const canRetryPendingSetupEmail = status?.accountSetupEmailStatus === "pending" &&
    (!status.accountSetupEmailAttemptedAt || Date.now() - Date.parse(status.accountSetupEmailAttemptedAt) >= 2 * 60 * 1000);

  return (
    <section className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5" aria-labelledby="erp-order-status-title" aria-live="polite">
      <h4 id="erp-order-status-title" className="text-balance font-semibold tabular-nums text-on-surface">Trạng thái đơn mua gói #{orderCode}</h4>
      {cancelled && <p className="mt-1 text-sm text-on-surface-variant">Bạn đã quay lại từ trang thanh toán. Đơn vẫn có thể đang chờ xác nhận.</p>}
      {status?.status === "paid_pending_activation" && status.provisioningIssue && <p role="status" className="mt-1 text-pretty text-sm text-on-surface-variant">Đã nhận thanh toán {number.format(status.amountVnd)} đ. {status.provisioningIssue}</p>}
      {status?.status === "paid_pending_activation" && !status.provisioningIssue && <p role="status" className="mt-1 text-pretty text-sm text-on-surface-variant">Đã nhận thanh toán {number.format(status.amountVnd)} đ. Đang tạo doanh nghiệp và tài khoản admin, sau đó gửi liên kết đặt mật khẩu qua email.</p>}
      {status?.status === "activated" && status.accountPasswordSet && <p role="status" className="mt-1 text-pretty text-sm font-medium text-primary">Thành công! Doanh nghiệp {status.activatedCompanyCode} đã được tạo, gói {status.planName} đã kích hoạt và admin đã thiết lập mật khẩu.</p>}
      {status?.status === "activated" && !status.accountPasswordSet && status.accountSetupEmailStatus === "sent" && <p role="status" className="mt-1 text-pretty text-sm font-medium text-primary">Doanh nghiệp {status.activatedCompanyCode} và gói {status.planName} đã sẵn sàng. Liên kết đặt mật khẩu đã được gửi tới email đăng ký.</p>}
      {status?.status === "activated" && !status.accountPasswordSet && status.accountSetupEmailStatus === "pending" && <p role="status" className="mt-1 text-pretty text-sm text-on-surface-variant">Doanh nghiệp {status.activatedCompanyCode} đã được tạo. Đang gửi liên kết đặt mật khẩu tới email đăng ký…</p>}
      {status?.status === "activated" && !status.accountPasswordSet && status.accountSetupEmailStatus === "failed" && <p role="alert" className="mt-1 text-pretty text-sm text-error">Doanh nghiệp đã được tạo nhưng chưa gửi được liên kết đặt mật khẩu. Hãy thử gửi lại email.</p>}
      {status?.status === "payment_failed" && <p className="mt-1 text-sm text-error">Chưa ghi nhận thanh toán thành công. Vui lòng thử lại hoặc liên hệ tư vấn.</p>}
      {status?.status === "pending_payment" && <p className="mt-1 text-sm text-on-surface-variant">Đơn đang chờ xác nhận chuyển khoản. Trạng thái sẽ tự cập nhật sau khi ngân hàng báo có.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
      {!status && !error && <p role="status" className="mt-1 text-sm text-on-surface-variant">Đang kiểm tra trạng thái thanh toán…</p>}
      {status?.status === "activated" && !status.accountPasswordSet && (status.accountSetupEmailStatus !== "pending" || canRetryPendingSetupEmail) && <button type="button" onClick={() => void resendSetupEmail()} disabled={resendingSetupEmail} className="mt-3 min-h-10 rounded-lg border border-outline-variant px-3 py-2 text-sm font-medium text-on-surface hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60">{resendingSetupEmail ? "Đang gửi email…" : "Gửi lại liên kết đặt mật khẩu"}</button>}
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
  onStatusChange?: (status: PublicErpPurchaseStatus) => void;
} = {}) {
  const params = new URLSearchParams(window.location.search);
  const orderCode = payment ? String(payment.orderCode) : params.get("serviceOrder") || "";
  const token = payment?.token || params.get("token") || "";
  const cancelled = !payment && params.get("paymentCancelled") === "1";
  if (!orderCode || !token) return null;
  return <PurchaseOrderStatus key={`${orderCode}:${token}`} orderCode={orderCode} token={token} cancelled={cancelled} onStatusChange={onStatusChange} />;
}
