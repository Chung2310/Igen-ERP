import { useEffect, useState } from "react";
import { BadgeCheck, CheckCircle2, ChevronLeft, ChevronRight, CreditCard, Info } from "lucide-react";
import { ErpModal } from "../../../../components/common/ErpModal";
import { cn } from "../../../student-management/lib/utils";
import { aiCreditService, type AiCreditBalance, type AiCreditBillingPeriod, type AiCreditPackage, type AiCreditPurchaseOrder } from "../../../../services/aiCreditService";

type BillingPeriod = "month" | "year";

const PACKAGES_PER_PAGE = 8;

const formatNumber = (value: number) => value.toLocaleString("vi-VN");
const formatCreditLabel = (value: number) => value < 500 ? formatNumber(value) : `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value / 1_000)}K`;
const formatVnd = (value: number) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 }).format(value);
const formatVietnamDate = (value: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export default function AiCreditPricingPage() {
  const [period, setPeriod] = useState<BillingPeriod>("month");
  const [page, setPage] = useState(0);
  const [selectedCredits, setSelectedCredits] = useState<number | null>(null);
  const [packages, setPackages] = useState<AiCreditPackage[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [balance, setBalance] = useState<AiCreditBalance | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentOrder, setPaymentOrder] = useState<AiCreditPurchaseOrder | null>(null);
  const [submittingCredits, setSubmittingCredits] = useState<number | null>(null);
  const [paymentError, setPaymentError] = useState("");
  const periodPackages = period === "year" ? packages.filter(item => item.yearCredits > 0) : packages;
  const pageCount = Math.ceil(periodPackages.length / PACKAGES_PER_PAGE);
  const visiblePackages = periodPackages.slice(page * PACKAGES_PER_PAGE, (page + 1) * PACKAGES_PER_PAGE);
  const selectedPackage = packages.find((item) => item.monthlyCredits === selectedCredits);
  const yearlyPricing = period === "year";

  useEffect(() => {
    let active = true;
    void aiCreditService.getPackages().then((value) => { if (active) setPackages(value); }).catch((error) => {
      if (active) setCatalogError(error instanceof Error ? error.message : "Không thể tải danh mục gói Credit.");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const refreshBalance = () => {
      void aiCreditService.getBalance().then((value) => { if (active) setBalance(value); }).catch(() => { if (active) setBalance(null); });
    };
    refreshBalance();
    const intervalId = window.setInterval(refreshBalance, 30_000);
    window.addEventListener("focus", refreshBalance);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshBalance);
    };
  }, []);

  useEffect(() => {
    if (!paymentOrder || paymentOrder.status !== "pending") return;
    let active = true;
    let pending = false;
    const checkPayment = async () => {
      if (pending) return;
      pending = true;
      try {
        const current = await aiCreditService.getOrder(paymentOrder.id);
        if (active) {
          setPaymentOrder((previous) => previous?.id === current.id ? { ...previous, ...current, qrUrl: previous.qrUrl } : previous);
          if (current.status === "paid") void aiCreditService.getBalance().then(setBalance).catch(() => undefined);
        }
      } catch {
        // Keep the QR visible; manual refresh and the next poll can recover.
      } finally {
        pending = false;
      }
    };
    const intervalId = window.setInterval(() => void checkPayment(), 4_000);
    void checkPayment();
    return () => { active = false; window.clearInterval(intervalId); };
  }, [paymentOrder?.id, paymentOrder?.status]);

  const startTopUp = async (credits: number) => {
    if (submittingCredits !== null) return;
    setPaymentOpen(true);
    if (paymentOrder?.status === "pending" && paymentOrder.monthlyCredits === credits && paymentOrder.billingPeriod === period) return;
    setPaymentOrder(null);
    setSelectedCredits(credits);
    setSubmittingCredits(credits);
    setPaymentError("");
    try {
      const billingPeriod: AiCreditBillingPeriod = yearlyPricing ? "year" : "month";
      setPaymentOrder(await aiCreditService.createOrder(credits, billingPeriod));
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : "Không thể tạo đơn nạp Credit.");
    } finally {
      setSubmittingCredits(null);
    }
  };

  return (
    <section className="space-y-5" aria-labelledby="ai_credit_pricing_title">
      <header className="space-y-2 text-center">
        <h2 id="ai_credit_pricing_title" className="text-balance text-2xl font-semibold text-primary">Báo giá gói Credit AI</h2>
        <p className="text-pretty text-sm text-on-surface-variant">Chọn gói Credit phù hợp với nhu cầu của doanh nghiệp bạn.</p>
      </header>

      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm" aria-busy={!balance}>
        <span className="font-medium text-on-surface">Số dư Credit AI:</span>
        <span className="font-semibold tabular-nums text-primary">{balance ? formatNumber(balance.credits) : "Đang tải…"}</span>
        {balance?.nextExpiryAt && <span className="text-on-surface-variant">Gói gần hết hạn: {formatVietnamDate(balance.nextExpiryAt)}</span>}
      </div>

      <div className="flex justify-center">
        <div className="inline-flex rounded-xl border border-outline-variant bg-surface-container-lowest p-1 shadow-sm" role="group" aria-label="Chọn chu kỳ gói Credit">
          <button
            type="button"
            aria-pressed={!yearlyPricing}
            onClick={() => setPeriod("month")}
            className={cn("min-h-10 rounded-lg px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary", !yearlyPricing ? "bg-primary text-on-primary" : "text-on-surface hover:bg-primary/5")}
          >
            Theo tháng
          </button>
          <button
            type="button"
            aria-pressed={yearlyPricing}
            onClick={() => setPeriod("year")}
            className={cn("min-h-10 rounded-lg px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary", yearlyPricing ? "bg-primary text-on-primary" : "text-on-surface hover:bg-primary/5")}
          >
            Theo năm
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3 sm:gap-4">
        <button
          type="button"
          aria-label="Xem các gói Credit trước"
          title="Xem các gói trước"
          disabled={page === 0}
          onClick={() => setPage((current) => Math.max(0, current - 1))}
          className="hidden size-10 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface-variant shadow-sm hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 sm:flex"
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>

        <div className="grid min-w-0 flex-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {visiblePackages.map((creditPackage) => {
            const credits = creditPackage.monthlyCredits;
            const periodCredits = yearlyPricing ? creditPackage.yearCredits : creditPackage.monthCredits;
            const price = yearlyPricing ? creditPackage.yearPriceVnd : creditPackage.monthPriceVnd;
            const users = credits / 100;
            const recommended = credits === 1_500;
            const selected = selectedCredits === credits;
            return (
              <article
                key={credits}
                className={cn(
                  "flex min-w-0 flex-col rounded-2xl border bg-surface-container-lowest p-4 shadow-sm sm:p-5",
                  recommended || selected ? "border-primary ring-1 ring-primary/20" : "border-outline-variant",
                )}
              >
                <div className="flex min-h-7 items-center justify-between gap-2">
                  <h3 className="text-balance text-xl font-semibold tabular-nums text-primary">{formatCreditLabel(periodCredits)} Credit</h3>
                  {recommended && <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary px-2 py-1 text-xs font-medium text-on-primary"><BadgeCheck className="size-3.5" aria-hidden="true" />Khuyên dùng</span>}
                </div>
                <p className="mt-2 text-pretty text-sm text-on-surface-variant">{credits === 10 ? "Gói dùng thử" : `Phù hợp cho ${formatNumber(users)} người dùng`}</p>

                <div className="mt-8 flex min-h-8 items-baseline gap-2">
                  <p className="text-xl font-semibold tabular-nums text-on-surface">{formatVnd(price)}</p>
                  <span className="text-sm text-on-surface-variant">VND/{yearlyPricing ? "năm" : "tháng"}</span>
                </div>

                <button
                  type="button"
                  aria-label={`Nạp gói ${formatCreditLabel(periodCredits)} Credit ${yearlyPricing ? "theo năm" : "theo tháng"}`}
                  aria-busy={submittingCredits === credits}
                  onClick={() => void startTopUp(credits)}
                  aria-haspopup="dialog"
                  aria-disabled={submittingCredits !== null}
                  className={cn(
                    "mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-primary px-4 py-2 text-sm font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-60",
                    recommended || selected ? "bg-primary text-on-primary hover:bg-primary/90" : "bg-surface hover:bg-primary/5",
                  )}
                >
                  <CreditCard className="size-4" aria-hidden="true" />{submittingCredits === credits ? "Đang tạo QR…" : "Nạp ngay"}
                </button>
              </article>
            );
          })}
        </div>

        <button
          type="button"
          aria-label="Xem các gói Credit tiếp theo"
          title="Xem các gói tiếp theo"
          disabled={page >= pageCount - 1}
          onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))}
          className="hidden size-10 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface-variant shadow-sm hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 sm:flex"
        >
          <ChevronRight className="size-5" aria-hidden="true" />
        </button>
      </div>

      {catalogError && <p role="alert" className="rounded-lg border border-error/30 bg-error-container p-3 text-pretty text-sm text-on-error-container">{catalogError}</p>}

      {!packages.length && !catalogError && <p role="status" className="text-center text-sm text-on-surface-variant">Đang tải danh sách gói Credit…</p>}

      {packages.length > 0 && <div className="flex items-center justify-between gap-3 sm:hidden">
        <button type="button" disabled={page === 0} onClick={() => setPage((current) => Math.max(0, current - 1))} className="min-h-10 rounded-lg border border-outline-variant px-3 text-sm text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40">Gói trước</button>
        <span className="text-sm tabular-nums text-on-surface-variant">Trang {page + 1}/{pageCount}</span>
        <button type="button" disabled={page >= pageCount - 1} onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))} className="min-h-10 rounded-lg border border-outline-variant px-3 text-sm text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40">Gói tiếp</button>
      </div>}

      {selectedPackage && <p className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-pretty text-sm text-on-surface-variant">Lượt AI trong gói hiện có được dùng trước; khi hết lượt, mỗi lần gọi AI thành công trừ 1 Credit đã nạp.</p>}

      <ErpModal native isOpen={paymentOpen} onClose={() => setPaymentOpen(false)} title="Quét QR để nạp Credit" maxWidth="max-w-2xl">
        {submittingCredits !== null && <p role="status" className="text-sm text-on-surface-variant">Đang tạo mã QR thanh toán…</p>}
      {paymentError && <p role="alert" className="rounded-lg border border-error/30 bg-error-container p-3 text-pretty text-sm text-on-error-container">{paymentError}</p>}

      {paymentOrder && <div className="grid items-start gap-5 sm:grid-cols-[1fr_auto]">
        <div className="space-y-3">
          <p className="text-sm text-on-surface-variant">Chuyển đúng số tiền và giữ nguyên nội dung chuyển khoản để SePay xác nhận tự động.</p>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
            <dt className="text-on-surface-variant">Mã thanh toán</dt><dd className="font-semibold tabular-nums text-on-surface">{paymentOrder.paymentCode}</dd>
            <dt className="text-on-surface-variant">Số tiền</dt><dd className="font-semibold tabular-nums text-on-surface">{formatVnd(paymentOrder.amountVnd)}đ</dd>
            <dt className="text-on-surface-variant">Credit nhận</dt><dd className="font-semibold tabular-nums text-on-surface">{formatNumber(paymentOrder.credits)}</dd>
            <dt className="text-on-surface-variant">Tài khoản nhận</dt><dd className="font-medium text-on-surface">{paymentOrder.accountName} · {paymentOrder.accountNumber}</dd>
            {paymentOrder.expiresAt && <><dt className="text-on-surface-variant">Hết hạn gói</dt><dd className="font-medium text-on-surface">{formatVietnamDate(paymentOrder.expiresAt)}</dd></>}
          </dl>
          <p role="status" aria-live="polite" className={cn("flex items-center gap-2 text-sm font-medium", paymentOrder.status === "paid" ? "text-primary" : "text-on-surface-variant")}>
            {paymentOrder.status === "paid" ? <><CheckCircle2 className="size-4" aria-hidden="true" />Thanh toán thành công. Credit đã được cộng vào tài khoản doanh nghiệp.</>
              : paymentOrder.status === "pending" ? "Đang chờ SePay xác nhận giao dịch…" : "Đơn nạp không còn hiệu lực."}
          </p>
        </div>
        {paymentOrder.status === "pending" && paymentOrder.qrUrl && <img className="mx-auto size-52 rounded-lg border border-outline-variant object-contain" src={paymentOrder.qrUrl} alt={`Mã QR thanh toán ${formatVnd(paymentOrder.amountVnd)} đồng`} />}
      </div>}
      </ErpModal>

      <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 p-4 text-pretty text-sm text-on-surface-variant">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="space-y-1">
          <p>Credit chưa sử dụng hết sẽ hết hạn vào cuối chu kỳ tháng hoặc năm.</p>
          {yearlyPricing
            ? <p>Giá năm iGen tính theo đơn giá tham chiếu 1.000đ/Credit; báo giá năm cần được xác nhận trước khi thanh toán.</p>
            : <p>Giá tháng tham khảo mức giá MISA OneAI và có thể thay đổi theo báo giá tại thời điểm mua.</p>}
        </div>
      </div>
    </section>
  );
}
