import { useEffect, useState } from "react";
import { ConfirmDialog } from "../../../../components/common/ConfirmDialog";
import { ErpRefreshButton } from "../../../../components/common/ErpRefreshButton";
import { getAccessToken } from "../../../../services/authService";
import { quoteTopUp, topUpTerm, topUpKinds, topUpLabels, type TopUpLedgerKind, type TopUpKind, type TopUpOffer, type TopUpSummary } from "../../../../shared/erpTopUp";

const fmt = (n: number) => n.toLocaleString("vi-VN");
const when = (iso: string) => new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });
const unit = (key: TopUpLedgerKind) => key === "storage" ? "GB" : "credit";
const descriptions = {
  assistant: "Dùng cho các tác vụ của Trợ lý AI.",
  credit: "Dùng chung cho các tác vụ AI, gồm cả Trợ lý AI.",
  storage: "Cộng vào dung lượng lưu trữ của doanh nghiệp.",
};
const statusLabels = { pending: "Chờ thanh toán", paid: "Đã thanh toán", failed: "Tạo đơn thất bại", cancelled: "Đã hủy" };
const message = (error: unknown) => error instanceof Error ? error.message : "Không thể tải dữ liệu.";
async function api(body?: unknown, signal?: AbortSignal) {
  const response = await fetch("/api/v1/erp-limits/top-ups", {
    method: body ? "POST" : "GET", signal, headers: { Authorization: "Bearer " + getAccessToken(), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Không thể xử lý yêu cầu.");
  return data;
}

function Purchase({ offers, ready, company }: { offers: TopUpOffer[]; ready: boolean; company: string }) {
  const [months, setMonths] = useState(1);
  const offer = offers.find(p => p.months === months) ?? offers[0];
  const [value, setValue] = useState(String(offers[0].minimum));
  const [requestId, setRequestId] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const quantity = Number(value);
  const quote = quoteTopUp(offer, quantity);
  const valid = !!quote;
  const amount = quote?.amount ?? 0;
  const kind = offer.kind;
  const label = topUpLabels[kind];
  async function submit() {
    if (!valid || busy || !ready) return;
    setBusy(true);
    setError("");
    try {
      const result = await api({ requestId, kind, quantity, months: offer.months, expectedAmount: amount });
      window.location.assign(result.checkoutUrl);
    } catch (e) { setError(message(e)); setBusy(false); }
  }
  return <div className="mt-auto space-y-3 pt-4">
    {kind !== "storage" && <label className="block font-medium">Kỳ nạp {label}
      <select className="mt-1 min-h-11 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-on-surface focus:border-primary focus:outline-none"
        value={months} onChange={event => {
          const term = Number(event.target.value);
          setMonths(term);
          setValue(String(offers.find(o => o.months === term)!.minimum));
          setRequestId("");
        }}>
        {offers.map(o => <option key={o.months} value={o.months}>{o.months === 1 ? "Gói tháng" : "Gói năm"} · {topUpTerm(o)}</option>)}
      </select>
    </label>}
    <p>{fmt(offer.unitPrice)} đ/{unit(kind)}{kind === "storage" && "/tháng · 50 GB giảm 10%, 100 GB giảm 15%"}</p>
    <label className="block font-medium">Số {unit(kind)} cần nạp
      <input type="number" required step={offer.step} min={offer.minimum} max={offer.maximum} value={value}
        aria-label={"Số " + unit(kind) + " cần nạp · " + label} aria-invalid={!valid} aria-describedby={"range-" + kind}
        className="mt-1 min-h-11 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 tabular-nums text-on-surface focus:border-primary focus:outline-none"
        onChange={e => { setValue(e.target.value); setRequestId(""); }} />
    </label>
    <p id={"range-" + kind} className="text-xs text-on-surface-variant">Từ {fmt(offer.minimum)} đến {fmt(offer.maximum)}, mỗi bước {fmt(offer.step)} {unit(kind)}.</p>
    {quote && quote.discount > 0 && <p>Đã giảm {quote.discount}% · {fmt(quote.unitPrice)} đ/GB</p>}
    <p aria-live="polite" className="text-lg font-semibold tabular-nums">{valid ? fmt(amount) + " đ" : "Số lượng chưa hợp lệ"}</p>
    <button type="button" disabled={!ready || !valid || busy} aria-label={"Nạp " + label + " qua PayOS"}
      className="min-h-11 w-full rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
      onClick={() => { if (!requestId) setRequestId(crypto.randomUUID()); setOpen(true); setError(""); }}>Nạp qua PayOS</button>
    <ConfirmDialog native appearance="erp" tone="warning" icon="question" title={"Nạp " + label} isOpen={open}
      description={company + " · " + fmt(quantity) + " " + unit(kind) + " · " + fmt(amount) + " đ. Hiệu lực " + topUpTerm(offer) + " từ khi thanh toán thành công." + (kind === "storage" ? "" : " Credit chưa dùng hết sẽ hết hạn và không hoàn lại.")}
      confirmLabel="Đến PayOS" isSubmitting={busy} error={error} onClose={() => setOpen(false)} onConfirm={submit} />
  </div>;
}

export function ErpTopUpPage({ company }: { company: string }) {
  const [data, setData] = useState<TopUpSummary>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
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
  const order = data?.orders.find(o => o.orderCode === returned);
  return <section className="space-y-5 text-sm text-on-surface" aria-labelledby="top-up-heading">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="top-up-heading" className="text-balance text-lg font-semibold">Nạp thêm ngoài gói</h2>
      <ErpRefreshButton onClick={() => setVersion(n => n + 1)}>Kiểm tra giao dịch</ErpRefreshButton>
    </div>
    {error && <p role="alert" className="text-error">{error}</p>}
    {!data && !error && <p role="status">Đang tải số dư và bảng giá…</p>}
    {data && <>
      {order && <p role="status">Đơn {order.orderCode} · {order.status === "pending" && cancelled ? "Bạn đã rời trang thanh toán. Đơn chưa được cộng quyền lợi." : statusLabels[order.status]}</p>}
      <p className="text-pretty text-on-surface-variant">{company} · Giá chưa bao gồm VAT. Quyền lợi mua thêm có thời hạn riêng và giữ nguyên gói ERP hiện tại.</p>
      {!data.ready && <p role="status">PayOS chưa sẵn sàng để nhận thanh toán.</p>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {topUpKinds.map(kind => {
          const offers = data.offers.filter(item => item.kind === kind);
          return <article key={kind} className="flex min-w-0 flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 shadow-sm sm:p-5">
            <h3 className="text-balance text-base font-semibold">{topUpLabels[kind]}</h3>
            <p className="my-2 text-xl font-semibold tabular-nums">Còn {fmt(data.balance[kind])} {unit(kind)}</p>
            <p className="text-pretty text-on-surface-variant">{descriptions[kind]}</p>
            {offers.length > 0 ? <Purchase offers={offers} ready={data.ready} company={company} /> :
              <p className="mt-auto pt-4 text-on-surface-variant">Chưa mở bán cho doanh nghiệp này.</p>}
          </article>;
        })}
        <article className="flex min-w-0 flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 shadow-sm sm:p-5">
          <h3 className="text-balance text-base font-semibold">{topUpLabels["video-gift"]}</h3>
          <p className="my-2 text-xl font-semibold tabular-nums">Còn {fmt(data.balance["video-gift"])} credit</p>
          <p className="text-pretty text-on-surface-variant">Credit tặng theo gói, chỉ dùng tạo video và hết hạn sau 60 ngày kể từ khi kích hoạt.</p>
          {data.videoGiftExpiresAt && <p className="mt-2 text-on-surface-variant">Lô sắp hết hạn: {when(data.videoGiftExpiresAt)}</p>}
        </article>
      </div>
      <h3 className="text-base font-semibold">Lịch sử nạp thêm</h3>
      {!data.orders.length && <p className="text-on-surface-variant">Chưa có đơn nạp thêm.</p>}
      <ul className="divide-y divide-outline-variant">
        {data.orders.map(o => <li key={o.orderCode} className="flex flex-wrap items-center justify-between gap-3 py-3 tabular-nums">
          <div><strong>{topUpLabels[o.kind]} · {fmt(o.quantity)} {unit(o.kind)}</strong>
            <p className="text-on-surface-variant">Đơn {o.orderCode} · {when(o.createdAt)} · {fmt(o.amount)} đ</p>
            {o.expiresAt && <p>{Date.parse(o.expiresAt) <= Date.now() ? "Đã hết hạn" : "Còn " + fmt(o.remaining) + " " + unit(o.kind) + " đến " + when(o.expiresAt)}</p>}
          </div>
          <div>{statusLabels[o.status]}{o.checkoutUrl && <a className="ml-3 font-semibold text-primary underline" href={o.checkoutUrl}>Thanh toán đơn {o.orderCode}</a>}</div>
        </li>)}
      </ul>
    </>}
  </section>;
}
