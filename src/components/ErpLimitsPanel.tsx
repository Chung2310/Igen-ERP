import { useEffect, useState, type FormEvent } from "react";
import { metrics, quotaLabels, threshold, type Contract, type Limits } from "../shared/erpLimits";
import { exceededCapacity, type CapacityUsage, industryModules } from "../shared/erpLimits";
import { MODULE_LABELS } from "../config/modules";
import { industryPackages, type PlanCode, scaleFields } from "../shared/erpPricing";
import { getAccessToken } from "../services/authService";
import { servicePlanAdminService as admin } from "../services/servicePlanAdminService";
import { ErpRefreshButton } from "./common/ErpRefreshButton";

const inputClass = "mt-1 min-h-11 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-primary focus:outline-none";
const buttonClass = "min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50";
const date = (iso: string) => new Date(iso).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 9 });
const units = (key: string) => key === "storage" ? 1e9 : 1;
const message = (e: unknown) => e instanceof Error ? e.message : "Không thể cập nhật gói.";
type UsageCount = { used: number; limit: number | null };
type Summary = {
  counts?: { warehouses: number; social: number };
  planHistory?: Array<{ at: string; event: string; name: string; actor: string; reason: string }>;
  adminUsage?: { warehouses: UsageCount; social: UsageCount; assistant: number; credit: number };
  next?: { plan: string; startsAt: string; expiresAt: string };
  contract?: Contract; plan?: string; startsAt?: string; expiresAt?: string; status?: string;
  extraStorage?: number; used: Limits; reserved?: Partial<Limits>; resetsAt?: string;
  videoCredit?: { used: number; limit: number; reserved: number };
  history?: Array<{ createdAt: string; actorId: string; auditEvent: { reason: string }; result: { before?: Contract; after: Contract } }>;
};
type Preview = { amount: number; expiresAt: string; quotedAt: number; limits: Limits };

export function readLimits(data: FormData): Limits {
  return Object.fromEntries(metrics.map(k => [k, Math.round(Number(data.get(k)) * units(k))])) as Limits;
}
export function LimitFields({ limits, monitor }: { limits?: Limits; monitor?: string[] }) {
  return <fieldset>
    <legend className="text-sm font-semibold">Hạn mức sử dụng</legend>
    <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {metrics.map(key => <div key={key}>
        <label className="sa-ai-label">{quotaLabels[key]}
          <input className="sa-ai-input" name={key} type="number" required step={key === "storage" ? "any" : 1}
            min={["employees", "operators", "branches"].includes(key) ? 1 : 0}
            defaultValue={limits ? limits[key] / units(key) : undefined} />
        </label>
        {monitor && !["chat", "creative"].includes(key) && <label className="mt-1 flex items-center gap-2 text-xs">
          <input type="checkbox" name="monitor" value={key} defaultChecked={monitor.includes(key)} />
          Chỉ theo dõi {quotaLabels[key].toLowerCase()}
        </label>}
      </div>)}
    </div>
  </fieldset>;
}

async function request(body?: unknown) {
  const response = await fetch("/api/v1/erp-limits" + (body ? "/change" : ""), {
    method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + getAccessToken(), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Không thể tải gói dịch vụ.");
  return data;
}

export function ErpLimitsPanel({ company, onUsage }: { company?: string; onUsage?: (value?: CapacityUsage) => void }) {
  const [data, setData] = useState<Summary>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [preview, setPreview] = useState<Preview>();
  const [target, setTarget] = useState("");
  const [kind, setKind] = useState("expand");
  const renew = kind === "renew";
  const replace = kind === "next";
  const contract = data?.contract;
  const pricing = contract?.pricing;
  useEffect(() => {
    let active = true;
    setData(undefined);
    onUsage?.(undefined);
    setTarget("");
    setError("");
    setPreview(undefined);
    void (company ? admin.usage(company) : request()).then(value => {
      if (!active) return;
      setData(value);
      if (value.counts) onUsage?.({ ...value.counts, used: value.used, extraStorage: value.extraStorage ?? 0 });
    }).catch(e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, [company, refresh, onUsage]);
  const over = replace && preview && data?.counts && pricing
    ? exceededCapacity({ used: data.used, ...data.counts, extraStorage: 0 }, preview.limits, (target || pricing.plan) as PlanCode) : [];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !data) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setNotice("");
    setError("");
    try {
      if (company) {
        await admin.setLimits(company, { limits: readLimits(form), reason: form.get("reason"), monitor: form.getAll("monitor"),
          revision: contract?.revision ?? null, startsAt: data.startsAt });
        setNotice("Đã cập nhật hạn mức.");
        setRefresh(n => n + 1);
      } else if (pricing) {
        const seats = renew ? pricing.seats : Object.fromEntries(scaleFields.map(f => [f.key, Number(form.get(f.key))]));
        const result = await request({ ...(pricing.version === 5 ? { included: form.getAll("included") } : {}), revision: contract?.revision, seats, plan: renew ? pricing.plan : form.get("plan"),
          kind, ...(preview ? { confirmedAmount: preview.amount, quotedAt: preview.quotedAt, phone: form.get("phone") } : {}) });
        if (preview) window.location.assign(result.checkoutUrl);
        else setPreview(result);
      }
    } catch (e) { setError(message(e)); setPreview(undefined); }
    finally { setBusy(false); }
  }

  return <section aria-label="Gói dịch vụ và hạn mức" className="space-y-4 text-sm text-on-surface">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-balance text-lg font-semibold">Gói dịch vụ và hạn mức</h3>
      <ErpRefreshButton disabled={busy} onClick={() => setRefresh(n => n + 1)}>Kiểm tra mức dùng</ErpRefreshButton>
    </div>
    {!data && !error && <p role="status">Đang tải hạn mức…</p>}
    {data && <>
      {data.status === "cancelled" ? <p>Đã thu hồi gói {data.plan}. Hạn mức bên dưới thuộc gói cũ.</p> :
        <p>{data.plan || "Chưa có gói dịch vụ"}{data.expiresAt && " · Hạn dùng " + date(data.expiresAt)}{data.resetsAt && " · Làm mới credit " + date(data.resetsAt)}</p>}
      {data.videoCredit && <p className="text-pretty text-on-surface-variant tabular-nums">
        Video dùng {number.format(data.videoCredit.used)} / {number.format(data.videoCredit.limit)} credit từ ví sáng tạo trong kỳ (tối đa 20%).
      </p>}
      {!contract && <p className="text-on-surface-variant">Chưa xác định hạn mức. Hệ thống đang ghi nhận mức sử dụng.</p>}
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map(k => {
          const used = data.used[k];
          const extra = k === "storage" ? data.extraStorage ?? 0 : 0;
          const limit = contract ? contract.limits[k] + extra : undefined;
          const warning = limit === undefined ? 0 : threshold(used, limit);
          const held = data.reserved?.[k] || 0;
          return <div key={k} className="border-b border-outline-variant pb-3">
            <dt className="text-on-surface-variant">{quotaLabels[k]}</dt>
            <dd className="mt-1 tabular-nums">
              <strong>{number.format(used / units(k))}{limit !== undefined && " / " + number.format(limit / units(k))}</strong>
              {limit !== undefined && <span className="block text-xs">Còn {number.format(Math.max(0, limit - used) / units(k))}</span>}
              {extra > 0 && <span className="block">Gồm {number.format(extra / units(k))} GB ngoài gói</span>}
              {held > 0 && <span className="block">Đang giữ {number.format(held)}</span>}
              {contract?.monitor.includes(k) && <span className="block">Chỉ theo dõi</span>}
              {warning > 0 && <span className="block font-medium">{warning === 100 ? "Đã hết hạn mức" : "Đã dùng từ " + warning + "%"}</span>}
            </dd>
          </div>;
        })}
      </dl>
      {company && data.adminUsage && <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {([
          ["Kho hoạt động (khi có phân hệ Kho)", data.adminUsage.warehouses],
          ["Facebook, TikTok và Zalo OA", data.adminUsage.social],
        ] as const).map(([label, usage]) => <div key={label} className="border-b border-outline-variant pb-3">
          <dt className="text-on-surface-variant">{label}</dt>
          <dd className="mt-1 tabular-nums">
            <strong>{number.format(usage.used)} / {usage.limit === null ? "Không giới hạn" : number.format(usage.limit)}</strong>
            {usage.limit !== null && usage.used > usage.limit && <span className="block text-error">Vượt hạn mức, chưa thể thêm mới</span>}
          </dd>
        </div>)}
        {([
          ["Credit Trợ lý AI nạp thêm", data.adminUsage.assistant],
          ["Credit AI chung nạp thêm", data.adminUsage.credit],
        ] as const).map(([label, balance]) => <div key={label} className="border-b border-outline-variant pb-3">
          <dt className="text-on-surface-variant">{label}</dt>
          <dd className="mt-1 tabular-nums"><strong>Còn {number.format(balance)}</strong></dd>
        </div>)}
      </dl>}
      {company && data.status === "active" && <details>
        <summary className="cursor-pointer py-2 font-semibold">Điều chỉnh hạn mức và chế độ kiểm soát</summary>
        <form onSubmit={submit} className="space-y-3">
          <LimitFields limits={contract?.limits} monitor={contract?.monitor ?? metrics} />
          <label className="sa-ai-label">Lý do điều chỉnh<input name="reason" required minLength={3} maxLength={500} className="sa-ai-input" /></label>
          <button className="sa-ai-button sa-ai-button-primary" disabled={busy}>Lưu hạn mức</button>
        </form>
      </details>}
      {data.planHistory && <details>
        <summary className="cursor-pointer py-2 font-semibold">Lịch sử gói cước</summary>
        {!data.planHistory.length ? <p>Chưa có thay đổi gói cước.</p> :
          <ol className="divide-y divide-outline-variant">
            {data.planHistory.map((item, index) => <li key={item.at + index} className="space-y-1 py-3 text-sm">
              <strong>{[item.event, item.name].filter(Boolean).join(" · ")}</strong>
              <div className="text-on-surface-variant">
                {new Date(item.at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · {item.actor}
              </div>
              {item.reason && <p className="break-words">{item.reason}</p>}
            </li>)}
          </ol>}
      </details>}
      {data.history?.length ? <details>
        <summary className="cursor-pointer py-2 font-semibold">Lịch sử điều chỉnh</summary>
        {data.history.map(item => <p key={item.createdAt} className="py-1 text-pretty">{date(item.createdAt)} · {item.auditEvent.reason} · {item.actorId}
          <span className="block">{metrics.filter(k => item.result.before?.limits[k] !== item.result.after.limits[k]).map(k =>
            quotaLabels[k] + " " + (item.result.before ? item.result.before.limits[k] / units(k) : "—") + " → " + item.result.after.limits[k] / units(k)).join(", ")}</span>
        </p>)}
      </details> : null}
      {data.next && <p role="status">Đã thanh toán gói {data.next.plan} từ {date(data.next.startsAt)} đến {date(data.next.expiresAt)}.</p>}
      {!company && !data.next && pricing && data.status === "active" && <details>
        <summary className="cursor-pointer py-2 font-semibold">Mua thêm, nâng cấp hoặc gia hạn</summary>
        <form onSubmit={submit} className="space-y-3" onChange={event => {
          if (!(event.target instanceof HTMLInputElement && event.target.name === "phone")) setPreview(undefined);
        }}>
          <label className="block">Nhu cầu<select className={inputClass} value={kind} onChange={e => { setKind(e.target.value); setTarget(""); }} disabled={busy}>
            <option value="expand">Mua thêm hoặc nâng cấp trong kỳ</option><option value="renew">Gia hạn như kỳ trước</option>
            <option value="next">Đổi gói hoặc giảm quy mô từ kỳ sau</option>
          </select></label>
          {replace && <p className="text-pretty">Gói mới bắt đầu khi kỳ hiện tại kết thúc. Hạn mức điều chỉnh riêng chỉ áp dụng cho kỳ hiện tại. Sau khi thanh toán, bạn cần chờ đến kỳ mới để tiếp tục đổi gói.</p>}
          {!renew && <fieldset key={kind} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" disabled={busy}>
            <legend className="mb-2 font-medium">Quy mô mới sau khi mua</legend>
            <label>Gói dịch vụ<select className={inputClass} name="plan" defaultValue={pricing.plan} onChange={e => setTarget(e.target.value)}>
              {["basic","advanced","complete"].map((p,i,all) => (replace || i >= all.indexOf(pricing.plan)) &&
                <option key={p} value={p}>{["Cơ bản","Nâng cao","Toàn diện"][i]}</option>)}
            </select></label>
            {pricing.version === 5 && (replace || target && target !== pricing.plan) && ((target || pricing.plan) === "complete" ?
              <label>Ngành trọn gói<select name="included" className={inputClass} required defaultValue="">
                <option disabled value="">Chọn ngành</option>
                {industryPackages.filter(p => p.code !== "none" && p.code !== pricing.industry)
                  .map(p => <option key={p.code} value={p.code}>{p.name}</option>)}
              </select></label> :
              Array.from({ length: (target || pricing.plan) === "basic" ? 1 : 2 }, (_, i) => <label key={i}>Module tự chọn {i+1}<select name="included" className={inputClass} required defaultValue={pricing.included[i] || ""}>
                <option disabled value="">Chọn module</option>
                {Object.entries(industryModules).filter(([name]) => name !== pricing.industry).flatMap(([, arr]) => [...arr])
                  .map(key => <option key={key} value={key}>{MODULE_LABELS[key]}</option>)}
              </select></label>))}
            {pricing.version === 11 && (replace || target && target !== pricing.plan) && <p className="text-on-surface-variant">Gói ngành và module đã chọn sẽ được giữ khi đổi gói.</p>}
            {scaleFields.map(f => <label key={f.key}>{f.label}<input className={inputClass} type="number" required name={f.key}
              defaultValue={pricing.seats[f.key]} min={replace ? f.min : pricing.seats[f.key]} max={f.max} /></label>)}
          </fieldset>}
          {preview && <>
            <p role="status" className="font-semibold tabular-nums">Tổng thanh toán {number.format(preview.amount)} đ · Hạn dùng {date(preview.expiresAt)}</p>
            <p>{metrics.map(k => quotaLabels[k] + " " + number.format(preview.limits[k] / units(k))).join(" · ")}</p>
            {over.length > 0 && <p role="alert">Vượt hạn mức kỳ sau · {over.join(" · ")}. Dữ liệu hiện có được giữ lại. Chỉ có thể tăng thêm khi còn hạn mức. Dung lượng nạp thêm được tính theo hạn dùng thực tế.</p>}
            <label className="block">Số điện thoại thanh toán<input required name="phone" type="tel" minLength={8} maxLength={30} className={inputClass} /></label>
          </>}
          <button disabled={busy} className={buttonClass}>{busy ? "Đang xử lý…" : preview ? "Xác nhận và đến PayOS" : "Xem báo giá"}</button>
        </form>
      </details>}
    </>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="text-pretty text-error">{error}</p>}
  </section>;
}
