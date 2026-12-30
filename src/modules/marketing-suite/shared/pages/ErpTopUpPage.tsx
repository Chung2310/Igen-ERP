import { cn } from "../../../student-management/lib/utils";
import { socketService } from "../../../../services/socketService";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../../../components/common/ConfirmDialog";
import { ErpRefreshButton } from "../../../../components/common/ErpRefreshButton";
import { getAccessToken } from "../../../../services/authService";
import { quoteTopUp, topUpTerm, topUpLabels, type TopUpLedgerKind, type TopUpOffer, type TopUpSummary } from "../../../../shared/erpTopUp";

const fmt = (n: number | undefined | null) => Number(n ?? 0).toLocaleString("vi-VN");
const when = (iso: string) => new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });
const unit = (key: TopUpLedgerKind) => key === "storage" ? "GB" : "credit";
const statusLabels = { granted: "Được cấp bởi Superadmin", pending: "Chờ thanh toán", paid: "Đã thanh toán", failed: "Tạo đơn thất bại", cancelled: "Đã hủy" };
const statusBadgeClass = {
  granted: "bg-primary/10 text-primary",
  pending: "bg-surface-container text-on-surface-variant",
  paid: "bg-primary/10 text-primary",
  failed: "bg-error-container text-on-error-container",
  cancelled: "bg-surface-container text-on-surface-variant",
};
const message = (error: unknown) => error instanceof Error ? error.message : "Không thể tải dữ liệu.";

async function api(body?: unknown, signal?: AbortSignal) {
  const response = await fetch("/api/v1/erp-limits/top-ups", {
    method: body ? "POST" : "GET",
    signal,
    headers: { Authorization: "Bearer " + getAccessToken(), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Không thể xử lý yêu cầu.");
  return data;
}

type PurchaseProps = { offer: TopUpOffer; ready: boolean; company: string };

function PurchaseButton({ offer, ready, company, quantity }: PurchaseProps & { quantity: number }) {
  const { kind } = offer;
  const label = topUpLabels[kind];
  const quote = quoteTopUp(offer, quantity);
  const valid = !!quote;
  const amount = quote?.amount ?? 0;
  const [requestId, setRequestId] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (!valid || busy || !ready) return;
    setBusy(true);
    setError("");
    try {
      const result = await api({ requestId, kind, quantity, months: offer.months, expectedAmount: amount });
      window.location.assign(result.checkoutUrl);
    } catch (e) { setError(message(e)); setBusy(false); }
  }

  return (
    <>
      <button
        type="button"
        disabled={!ready || !valid || busy}
        aria-haspopup="dialog"
        aria-label={kind === "storage" ? `Nạp dung lượng · ${quantity} GB` : `Nạp Credit · ${quantity / 1000}K Credit theo ${offer.months === 12 ? "năm" : "tháng"}`}
        className="min-h-12 w-full @7xl:min-h-14 @7xl:text-base cursor-pointer rounded-full border border-primary bg-surface-container-lowest px-4 text-sm font-semibold text-primary transition-colors hover:bg-primary hover:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
        onClick={() => { if (!requestId) setRequestId(crypto.randomUUID()); setOpen(true); setError(""); }}
      >
        {kind === "storage" ? "Nạp dung lượng" : "Nạp Credit"}
      </button>

      <ConfirmDialog
        native
        appearance="erp"
        tone="primary"
        icon="question"
        title={"Nạp " + label}
        isOpen={open}
        description={company + " · " + fmt(quantity) + " " + unit(kind) + " · " + fmt(amount) + " đ. Hiệu lực " + topUpTerm(offer) + " từ khi thanh toán thành công." + (kind === "storage" ? "" : " Credit chưa dùng hết sẽ hết hạn và không hoàn lại.")}
        confirmLabel={kind === "storage" ? "Nạp dung lượng" : "Nạp Credit"}
        isSubmitting={busy}
        error={error}
        onClose={() => setOpen(false)}
        onConfirm={submit}
      />
    </>
  );
}

const storagePackagesGB = [10, 20, 50, 100];
const monthlyCreditsPerUser = 100;

function TopUpPackages({ offer, ready, company }: PurchaseProps) {
  const storage = offer.kind === "storage";
  const period = offer.months === 12 ? "năm" : "tháng";
  const quantities = storage
    ? storagePackagesGB
    : Array.from({ length: Math.floor((offer.maximum - offer.minimum) / offer.step) + 1 }, (_, i) => offer.minimum + i * offer.step);

  return (
    <div className="@container">
      <div className="grid gap-4 @lg:grid-cols-2 @5xl:grid-cols-4">
        {quantities.map(quantity => {
          const quote = quoteTopUp(offer, quantity);
          if (!quote) return null;
          return (
            <article
              key={quantity}
              className="flex min-w-0 flex-col rounded-3xl border border-primary/20 bg-primary/[0.03] p-5 shadow-sm hover:border-primary focus-within:border-primary @7xl:p-6"
            >
              <h3 className="text-balance !text-3xl !leading-tight font-semibold tabular-nums text-primary">
                {storage ? `${quantity} GB` : `${quantity / 1000}K Credit`}
              </h3>
              <p className="mt-3 text-pretty text-sm tabular-nums text-on-surface-variant @7xl:text-base">
                {storage
                  ? <>{fmt(quote.unitPrice)} đ/GB{quote.discount > 0 && <strong className="text-primary"> · Giảm {quote.discount}%</strong>}</>
                  : `Phù hợp cho ${fmt(quantity / offer.months / monthlyCreditsPerUser)} người dùng`}
              </p>
              <div className="mt-auto mb-5 flex flex-wrap items-baseline gap-x-2 pt-12 tabular-nums">
                <strong className="text-xl font-semibold text-on-surface @7xl:text-2xl">{fmt(quote.amount)}</strong>
                <span className="text-sm text-on-surface-variant">VND/{period}</span>
              </div>
              <PurchaseButton offer={offer} ready={ready} company={company} quantity={quantity} />
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function ErpTopUpPage({ company, category }: { company: string; category: "credit" | "storage" }) {
  const [data, setData] = useState<TopUpSummary>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [preferredMonths, setPreferredMonths] = useState<1 | 12>(1);
  useEffect(() => socketService.on("ai-subscription:updated", () => setVersion(n => n + 1)), []);
  const params = new URLSearchParams(window.location.search);
  const returned = Number(params.get("topUpOrder"));
  const cancelled = params.get("cancelled") === "1";

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let attempts = 0;
    setError("");
    async function load() {
      try {
        const summary: TopUpSummary = await api(undefined, controller.signal);
        if (controller.signal.aborted) return;
        setData(summary);
        if (!cancelled && summary.orders.some(o => o.orderCode === returned && o.status === "pending") && attempts++ < 20)
          timer = window.setTimeout(load, 3000);
      } catch (e) { if (!controller.signal.aborted) setError(message(e)); }
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [version, returned, cancelled]);

  const storage = category === "storage";
  const balanceKinds: TopUpLedgerKind[] = storage ? ["storage"] : ["assistant", "credit", "video-gift"];
  const orders = data?.orders.filter(o => balanceKinds.includes(o.kind)) ?? [];
  const order = orders.find(o => o.orderCode === returned);
  const offer = data?.offers.find(item => item.kind === category && item.months === (storage ? 1 : preferredMonths));

  return (
    <section className="mx-auto max-w-7xl space-y-6 text-sm text-on-surface" aria-labelledby="top-up-heading">
      <header className="flex flex-col items-center gap-3 text-center">
        <h2 id="top-up-heading" className="text-balance !text-3xl !leading-tight font-bold text-primary">
          {storage ? "Gói dung lượng" : "Báo giá gói Credit iGen"}
        </h2>
        <p className="text-pretty text-base text-on-surface">
          {storage ? company + " · Giá chưa bao gồm VAT. Quyền lợi mua thêm có thời hạn riêng và giữ nguyên gói ERP hiện tại."
            : "Chọn một gói Credit phù hợp với nhu cầu doanh nghiệp của bạn"}
        </p>
        {!storage && (
          <div className="mt-2 inline-flex rounded-xl border border-outline-variant bg-surface-container-lowest p-1 shadow-sm" role="group" aria-label="Chọn chu kỳ nạp Credit">
            {([1, 12] as const).map(months => (
              <button
                key={months}
                type="button"
                aria-pressed={preferredMonths === months}
                onClick={() => setPreferredMonths(months)}
                className={cn("min-h-10 cursor-pointer rounded-lg px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  preferredMonths === months ? "bg-primary text-on-primary" : "text-on-surface hover:bg-primary/5")}
              >
                {months === 1 ? "Theo tháng" : "Theo năm"}
              </button>
            ))}
          </div>
        )}
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-error/30 bg-error-container px-4 py-3 text-sm text-on-error-container">
          {error}
        </p>
      )}
      {!data && !error && (
        <p role="status" className="rounded-2xl border border-outline-variant bg-surface px-5 py-6 text-center text-on-surface-variant">
          Đang tải số dư và bảng giá…
        </p>
      )}

      {data && (
        <>
          {order && (
            <p role="status" className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm text-on-surface">
              Đơn {order.orderCode} · {order.status === "pending" && cancelled ? "Bạn đã rời trang thanh toán. Đơn chưa được cộng quyền lợi." : statusLabels[order.status]}
            </p>
          )}
          {!data.ready && (
            <p role="status" className="rounded-xl border border-outline-variant bg-surface px-4 py-3 text-sm text-on-surface-variant">
              PayOS chưa sẵn sàng để nhận thanh toán.
            </p>
          )}

          {offer && (
            <TopUpPackages key={category + offer.months} offer={offer} ready={data.ready} company={company} />
          )}
          {!storage && (
            <p className="text-center text-pretty text-sm text-on-surface-variant">
              Credit dùng chung cho Trợ lý AI và các tác vụ AI khác. Giá chưa bao gồm VAT.
            </p>
          )}
          <dl className={cn("grid gap-3", !storage && (data.balance.assistant > 0 ? "sm:grid-cols-3" : "sm:grid-cols-2"))}>
            {balanceKinds.filter(kind => kind !== "assistant" || data.balance.assistant > 0).map(kind => (
              <div
                key={kind}
                className="rounded-2xl border border-outline-variant/80 bg-surface px-4 py-3.5"
              >
                <dt className="text-xs font-medium text-on-surface-variant">{topUpLabels[kind]}</dt>
                <dd className="mt-1.5 flex items-baseline gap-1.5 tabular-nums">
                  <strong className="text-xl font-semibold text-on-surface">{fmt(data.balance[kind])}</strong>
                  <span className="text-xs text-on-surface-variant">{unit(kind)} còn lại</span>
                </dd>
                {kind === "video-gift" && data.videoGiftExpiresAt && (
                  <p className="mt-1 text-[11px] text-on-surface-variant tabular-nums">
                    Hết hạn: {when(data.videoGiftExpiresAt)}
                  </p>
                )}
              </div>
            ))}
          </dl>

          {!offer && (
            <p role="status" className="text-pretty text-center text-on-surface-variant">
              Hiện chưa có gói {storage ? "dung lượng" : "Credit"} để nạp. Hãy chọn “Kiểm tra giao dịch” để tải lại.
            </p>
          )}
        </>
      )}

      <div className="flex justify-center">
        <ErpRefreshButton onClick={() => setVersion(n => n + 1)}>Kiểm tra giao dịch</ErpRefreshButton>
      </div>
      {data && (
        <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
          <h3 className="text-balance text-base font-semibold text-on-surface">Lịch sử nạp thêm</h3>
          {!orders.length ? (
            <p className="mt-2.5 text-sm text-on-surface-variant">Chưa có đơn nạp thêm.</p>
          ) : (
            <ul className="mt-3 divide-y divide-outline-variant/70">
              {orders.map(o => (
                <li key={o.orderCode} className="flex flex-wrap items-center justify-between gap-3 py-3.5 tabular-nums">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-on-surface">
                      {topUpLabels[o.kind]} · {fmt(o.quantity)} {unit(o.kind)}
                    </p>
                    <p className="text-xs text-on-surface-variant">
                      {o.status === "granted" ? "Mã cấp" : "Đơn"} {o.orderCode} · {when(o.createdAt)}{o.status !== "granted" && " · " + fmt(o.amount) + " đ"}
                    </p>
                    {o.expiresAt && (
                      <p className="text-xs text-on-surface-variant">
                        {Date.parse(o.expiresAt) <= Date.now()
                          ? "Đã hết hạn"
                          : "Còn " + fmt(o.remaining) + " " + unit(o.kind) + " đến " + when(o.expiresAt)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={cn("inline-flex rounded-full px-2.5 py-1 text-xs font-medium", statusBadgeClass[o.status])}>
                      {statusLabels[o.status]}
                    </span>
                    {o.checkoutUrl && (
                      <a className="text-xs font-semibold text-primary no-underline transition-opacity hover:opacity-80" href={o.checkoutUrl}>
                        Thanh toán đơn {o.orderCode}
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
