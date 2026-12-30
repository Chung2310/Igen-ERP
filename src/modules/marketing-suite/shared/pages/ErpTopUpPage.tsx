import { cn } from "../../../student-management/lib/utils";
import { socketService } from "../../../../services/socketService";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../../../components/common/ConfirmDialog";
import { ErpRefreshButton } from "../../../../components/common/ErpRefreshButton";
import { StyledSelect } from "../../../../components/common/StyledSelect";
import { getAccessToken } from "../../../../services/authService";
import { quoteTopUp, topUpTerm, topUpKinds, topUpLabels, type TopUpLedgerKind, type TopUpKind, type TopUpOffer, type TopUpSummary } from "../../../../shared/erpTopUp";

const fmt = (n: number | undefined | null) => Number(n ?? 0).toLocaleString("vi-VN");
const when = (iso: string) => new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });
const unit = (key: TopUpLedgerKind) => key === "storage" ? "GB" : "credit";
const descriptions: Record<TopUpLedgerKind, string> = {
  assistant: "Dùng cho các tác vụ của Trợ lý AI",
  credit: "Dùng chung cho các tác vụ AI, gồm cả Trợ lý AI",
  storage: "Cộng vào dung lượng lưu trữ của doanh nghiệp",
  "video-gift": "Tặng theo gói, chỉ dùng tạo video (hạn 60 ngày)",
};
const formatHeroQuantity = (kind: TopUpKind, qty: number) => {
  if (!Number.isFinite(qty) || qty <= 0) return topUpLabels[kind];
  if (kind === "storage") return `${fmt(qty)} GB`;
  const formatted = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(qty / 1000);
  return `${formatted}K Credit`;
};
const presetsForOffer = (offer: TopUpOffer) => {
  const candidates = offer.kind === "storage"
    ? [10, 50, 100]
    : [1, 2, 5, 10].map(mult => offer.minimum * mult);
  return candidates.filter(n => n >= offer.minimum && n <= offer.maximum && n % offer.step === 0);
};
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

function PurchaseCard({
  kind,
  offers,
  ready,
  company,
  preferredMonths,
}: {
  kind: TopUpKind;
  offers: TopUpOffer[];
  ready: boolean;
  company: string;
  preferredMonths: 1 | 12;
}) {
  const [months, setMonths] = useState<number>(preferredMonths);
  const offer = offers.find(p => p.months === months) ?? offers[0];
  const [value, setValue] = useState(String(offer.minimum));
  const [requestId, setRequestId] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (kind === "storage") return;
    const matched = offers.find(o => o.months === preferredMonths);
    if (matched) {
      setMonths(matched.months);
      setValue(String(matched.minimum));
      setRequestId("");
    }
    // Only sync when the top-level Theo tháng / Theo năm toggle changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preferredMonths]);

  const quantity = Number(value);
  const quote = quoteTopUp(offer, quantity);
  const valid = !!quote;
  const amount = quote?.amount ?? 0;
  const label = topUpLabels[kind];
  const presets = presetsForOffer(offer);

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
    <article className="flex min-w-0 flex-col rounded-2xl border border-primary/20 bg-primary/[0.03] p-5 transition-colors hover:border-primary/60 sm:p-6">
      <div className="space-y-1.5">
        <p className="text-sm leading-relaxed text-on-surface-variant">
          <span className="text-base font-semibold text-on-surface">{label}</span>{" "}
          <span>({descriptions[kind]})</span>
        </p>
        <h3 className="text-balance !text-3xl !leading-tight font-bold tabular-nums text-primary">
          {valid ? formatHeroQuantity(kind, quantity) : label}
        </h3>
        {kind === "storage" && (
          <p className="text-pretty text-xs text-on-surface-variant">
            50 GB giảm 10%, 100 GB giảm 15%.
          </p>
        )}
      </div>

      <div className="mt-4 space-y-3">
        {presets.length > 0 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Chọn nhanh số ${unit(kind)} cho ${label}`}>
            {presets.map(preset => {
              const active = quantity === preset;
              return (
                <button
                  key={preset}
                  aria-pressed={active}
                  type="button"
                  onClick={() => { setValue(String(preset)); setRequestId(""); }}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-medium tabular-nums transition-colors ${active
                    ? "border-primary bg-primary text-on-primary"
                    : "border-outline-variant bg-surface-container-lowest text-on-surface hover:border-primary/50"
                    }`}
                >
                  {fmt(preset)} {unit(kind)}
                </button>
              );
            })}
          </div>
        )}

        <div className={`grid gap-3 ${kind !== "storage" ? "sm:grid-cols-2" : ""}`}>
          {kind !== "storage" && (
            <div className="block text-xs font-medium text-on-surface-variant">
              <span className="mb-1 block">Kỳ nạp {label}</span>
              <StyledSelect
                ariaLabel={`Kỳ nạp ${label}`}
                value={String(months)}
                options={offers.map(o => ({
                  value: String(o.months),
                  label: `${o.months === 1 ? "Gói tháng" : "Gói năm"} · ${topUpTerm(o)}`,
                }))}
                onChange={nextValue => {
                  const term = Number(nextValue);
                  setMonths(term);
                  setValue(String(offers.find(o => o.months === term)!.minimum));
                  setRequestId("");
                }}
                className="min-h-10 rounded-xl py-2"
              />
            </div>
          )}

          <label className="block text-xs font-medium text-on-surface-variant">
            Số {unit(kind)} cần nạp
            <input
              type="number"
              required
              step={offer.step}
              min={offer.minimum}
              max={offer.maximum}
              value={value}
              aria-label={"Số " + unit(kind) + " cần nạp · " + label}
              aria-invalid={!valid}
              aria-describedby={"range-" + kind}
              className="mt-1 min-h-10 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm tabular-nums text-on-surface focus:border-primary focus:outline-none"
              onChange={e => { setValue(e.target.value); setRequestId(""); }}
            />
          </label>
        </div>

        <p id={"range-" + kind} className="text-xs text-on-surface-variant tabular-nums">
          Từ {fmt(offer.minimum)} đến {fmt(offer.maximum)}, mỗi bước {fmt(offer.step)} {unit(kind)}.
        </p>

        {quote && quote.discount > 0 && (
          <span className="inline-flex rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary tabular-nums">
            Đã giảm {quote.discount}% · {fmt(quote.unitPrice)} đ/GB
          </span>
        )}
      </div>

      <div className="mt-auto pt-5">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <p aria-live="polite" className="text-2xl font-bold tabular-nums text-on-surface">
            {valid ? fmt(amount) + " đ" : "Số lượng chưa hợp lệ"}
          </p>
          {valid && (
            <span className="text-xs text-on-surface-variant">
              {topUpTerm(offer)}
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={!ready || !valid || busy}
          aria-label={"Nạp " + label + " qua PayOS"}
          className="min-h-11 w-full cursor-pointer rounded-full border border-primary bg-surface-container-lowest px-4 text-sm font-semibold text-primary transition-colors hover:bg-primary hover:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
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
      </div>
    </article>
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
  const purchasableKinds = data
    ? topUpKinds.filter(kind => balanceKinds.includes(kind) && data.offers.some(item => item.kind === kind))
    : [];
  const hasAnnualCreditOffer = !storage && Boolean(data?.offers.some(item => item.kind !== "storage" && item.months === 12));

  return (
    <section className={cn("mx-auto space-y-6 text-sm text-on-surface", storage ? "max-w-xl" : "max-w-5xl")} aria-labelledby="top-up-heading">
      <header className="relative flex flex-col items-center gap-2 text-center">
        <div className={cn(!storage && "lg:absolute lg:top-0 lg:right-0")}>
          <ErpRefreshButton onClick={() => setVersion(n => n + 1)}>Kiểm tra giao dịch</ErpRefreshButton>
        </div>
        <h2 id="top-up-heading" className="text-balance !text-3xl !leading-tight font-bold text-primary">
          {storage ? "Gói dung lượng" : "Gói Credit"}
        </h2>
        <p className="max-w-xl text-pretty text-sm text-on-surface-variant">
          {company} · Giá chưa bao gồm VAT. Quyền lợi mua thêm có thời hạn riêng và giữ nguyên gói ERP hiện tại.
        </p>

        {hasAnnualCreditOffer && (
          <div
            className="mt-2 inline-flex rounded-xl border border-outline-variant bg-surface-container-lowest p-1 shadow-xs"
            role="group"
            aria-label="Chọn chu kỳ nạp Credit"
          >
            <button
              type="button"
              aria-pressed={preferredMonths === 1}
              onClick={() => setPreferredMonths(1)}
              className={`min-h-9 cursor-pointer rounded-lg px-4 text-sm font-semibold transition-colors ${preferredMonths === 1 ? "bg-primary text-on-primary" : "text-on-surface hover:bg-primary/5"
                }`}
            >
              Theo tháng
            </button>
            <button
              type="button"
              aria-pressed={preferredMonths === 12}
              onClick={() => setPreferredMonths(12)}
              className={`min-h-9 cursor-pointer rounded-lg px-4 text-sm font-semibold transition-colors ${preferredMonths === 12 ? "bg-primary text-on-primary" : "text-on-surface hover:bg-primary/5"
                }`}
            >
              Theo năm
            </button>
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

          {/* Dải số dư gọn gàng, đều chiều cao */}
          <dl className={cn("grid gap-3", !storage && "sm:grid-cols-3")}>
            {balanceKinds.map(kind => (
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

          {purchasableKinds.length === 0 ? (
            <p role="status" className="text-pretty text-center text-on-surface-variant">
              Hiện chưa có gói {storage ? "dung lượng" : "Credit"} để nạp. Hãy chọn “Kiểm tra giao dịch” để tải lại.
            </p>
          ) : (
            <div className={cn("grid gap-5", purchasableKinds.length === 2 ? "lg:grid-cols-2" : "mx-auto max-w-xl")}>
              {purchasableKinds.map(kind => (
                <PurchaseCard
                  key={kind}
                  kind={kind}
                  offers={data.offers.filter(item => item.kind === kind)}
                  ready={data.ready}
                  company={company}
                  preferredMonths={preferredMonths}
                />
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
            <h3 className="text-base font-semibold text-on-surface">Lịch sử nạp thêm</h3>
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
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusBadgeClass[o.status]}`}>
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
        </>
      )}
    </section>
  );
}
