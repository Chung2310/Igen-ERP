import { useEffect, useState, type FormEvent } from "react";
import { metrics, quotaLabels, threshold, type Contract, type Limits } from "../shared/erpLimits";
import { exceededCapacity, type CapacityUsage, industryModules } from "../shared/erpLimits";
import { MODULE_LABELS } from "../config/modules";
import { industryPackages, type PlanCode, scaleFields } from "../shared/erpPricing";
import { getAccessToken } from "../services/authService";
import { servicePlanAdminService as admin } from "../services/servicePlanAdminService";
import { ErpRefreshButton } from "./common/ErpRefreshButton";
import { StyledSelect } from "./common/StyledSelect";

const inputClass = "mt-1.5 min-h-10 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-primary focus:outline-none";
const buttonClass = "min-h-11 cursor-pointer rounded-full bg-primary px-5 text-sm font-semibold text-on-primary transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const date = (iso: string) => new Date(iso).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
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
  return (
    <fieldset>
      <legend className="text-sm font-semibold">Hạn mức sử dụng</legend>
      <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map(key => (
          <div key={key}>
            <label className="sa-ai-label">
              {quotaLabels[key]}
              <input
                className="sa-ai-input"
                name={key}
                type="number"
                required
                step={key === "storage" ? "any" : 1}
                min={["employees", "operators", "branches"].includes(key) ? 1 : 0}
                defaultValue={limits ? limits[key] / units(key) : undefined}
              />
            </label>
            {monitor && !["chat", "creative"].includes(key) && (
              <label className="mt-1 flex items-center gap-2 text-xs">
                <input type="checkbox" name="monitor" value={key} defaultChecked={monitor.includes(key)} />
                Chỉ theo dõi {quotaLabels[key].toLowerCase()}
              </label>
            )}
          </div>
        ))}
      </div>
    </fieldset>
  );
}

async function request(body?: unknown) {
  const response = await fetch("/api/v1/erp-limits" + (body ? "/change" : ""), {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + getAccessToken(), "Content-Type": "application/json" },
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
    ? exceededCapacity({ used: data.used, ...data.counts, extraStorage: 0 }, preview.limits, (target || pricing.plan) as PlanCode)
    : [];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !data) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setNotice("");
    setError("");
    try {
      if (company) {
        await admin.setLimits(company, {
          limits: readLimits(form),
          reason: form.get("reason"),
          monitor: form.getAll("monitor"),
          revision: contract?.revision ?? null,
          startsAt: data.startsAt,
        });
        setNotice("Đã cập nhật hạn mức.");
        setRefresh(n => n + 1);
      } else if (pricing) {
        const seats = renew ? pricing.seats : Object.fromEntries(scaleFields.map(f => [f.key, Number(form.get(f.key))]));
        const result = await request({
          ...(pricing.version === 5 ? { included: form.getAll("included") } : {}),
          revision: contract?.revision,
          seats,
          plan: renew ? pricing.plan : form.get("plan"),
          kind,
          ...(preview ? { confirmedAmount: preview.amount, quotedAt: preview.quotedAt, phone: form.get("phone") } : {}),
        });
        if (preview) window.location.assign(result.checkoutUrl);
        else setPreview(result);
      }
    } catch (e) { setError(message(e)); setPreview(undefined); }
    finally { setBusy(false); }
  }

  return (
    <section aria-label="Gói dịch vụ và hạn mức" className="mx-auto max-w-6xl space-y-6 text-sm text-on-surface">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-balance !text-2xl !leading-8 font-semibold text-primary">Gói dịch vụ và hạn mức</h3>
        <ErpRefreshButton disabled={busy} onClick={() => setRefresh(n => n + 1)}>Kiểm tra mức dùng</ErpRefreshButton>
      </div>

      {!data && !error && (
        <p role="status" className="rounded-2xl border border-outline-variant bg-surface-container-lowest px-5 py-6 text-center text-on-surface-variant">
          Đang tải hạn mức…
        </p>
      )}

      {data && (
        <>
          <div className="rounded-2xl border border-primary/25 bg-primary/5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <p className="text-xl font-semibold text-primary">
                    {data.plan || "Chưa có gói dịch vụ"}
                  </p>
                  {data.status && (
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        data.status === "active"
                          ? "bg-excel-export text-white"
                          : "bg-error-container text-on-error-container"
                      }`}
                    >
                      {data.status === "cancelled" ? "Đã thu hồi" : data.status === "active" ? "Đang hoạt động" : data.status}
                    </span>
                  )}
                </div>
                {data.status === "cancelled" ? (
                  <p className="text-sm text-on-surface-variant">
                    Đã thu hồi gói {data.plan}. Hạn mức bên dưới thuộc gói cũ.
                  </p>
                ) : (
                  (data.expiresAt || data.resetsAt) && (
                    <p className="text-sm text-on-surface-variant tabular-nums">
                      {[data.expiresAt && "Hạn dùng " + date(data.expiresAt), data.resetsAt && "Làm mới credit " + date(data.resetsAt)].filter(Boolean).join(" · ")}
                    </p>
                  )
                )}
              </div>
            </div>

            {!contract && (
              <p className="mt-2 text-xs text-on-surface-variant">
                Chưa xác định hạn mức. Hệ thống đang ghi nhận mức sử dụng.
              </p>
            )}
          </div>

          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {metrics.map(k => {
              const used = data.used[k];
              const extra = k === "storage" ? data.extraStorage ?? 0 : 0;
              const limit = contract ? contract.limits[k] + extra : undefined;
              const warning = limit === undefined ? 0 : threshold(used, limit);
              const held = data.reserved?.[k] || 0;

              return (
                <div
                  key={k}
                  className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 shadow-xs transition-colors hover:border-primary/40 sm:p-5"
                >
                  <dt className="text-sm font-semibold text-on-surface-variant">{quotaLabels[k]}</dt>
                  <dd className="mt-2 space-y-1.5 tabular-nums">
                    <div className="flex items-baseline gap-1.5">
                      <strong className="text-2xl font-bold text-on-surface">
                        {number.format(used / units(k))}
                      </strong>
                      {limit !== undefined && (
                        <span className="text-base text-on-surface-variant">
                          / {number.format(limit / units(k))}
                        </span>
                      )}
                    </div>

                    {(extra > 0 || held > 0 || contract?.monitor.includes(k) || warning > 0) && (
                      <div className="space-y-0.5 text-xs text-on-surface-variant">
                        {extra > 0 && (
                          <span className="block">Gồm {number.format(extra / units(k))} GB ngoài gói</span>
                        )}
                        {held > 0 && (
                          <span className="block">Đang giữ {number.format(held)}</span>
                        )}
                        {contract?.monitor.includes(k) && (
                          <span className="block">Chỉ theo dõi</span>
                        )}
                        {warning > 0 && (
                          <span className={`block font-medium ${warning === 100 ? "text-error" : "text-tertiary"}`}>
                            {warning === 100 ? "Đã hết hạn mức" : "Đã dùng từ " + warning + "%"}
                          </span>
                        )}
                      </div>
                    )}
                  </dd>
                </div>
              );
            })}
            {data.videoCredit && (
              <div className="flex flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 shadow-xs transition-colors hover:border-primary/40 sm:p-5">
                <dt className="text-sm font-semibold text-on-surface-variant">Credit tạo video</dt>
                <dd className="mt-2 space-y-1.5 tabular-nums">
                  <div className="flex items-baseline gap-1.5">
                    <strong className="text-2xl font-bold text-on-surface">
                      {number.format(data.videoCredit.used)}
                    </strong>
                    <span className="text-base text-on-surface-variant">
                      / {number.format(data.videoCredit.limit)}
                    </span>
                  </div>
                  <p className="text-xs text-on-surface-variant">Tối đa 20% Credit sáng tạo</p>
                </dd>
              </div>
            )}
          </dl>

          {company && data.adminUsage && (
            <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
              {([
                ["Kho hoạt động (khi có phân hệ Kho)", data.adminUsage.warehouses],
                ["Facebook, TikTok và Zalo OA", data.adminUsage.social],
              ] as const).map(([label, usage]) => (
                <div key={label} className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 shadow-xs sm:p-5">
                  <dt className="text-xs font-medium text-on-surface-variant">{label}</dt>
                  <dd className="mt-2 tabular-nums">
                    <strong className="text-xl font-semibold text-on-surface">
                      {number.format(usage.used)} / {usage.limit === null ? "Không giới hạn" : number.format(usage.limit)}
                    </strong>
                    {usage.limit !== null && usage.used > usage.limit && (
                      <span className="mt-1 block text-xs text-error">Vượt hạn mức, chưa thể thêm mới</span>
                    )}
                  </dd>
                </div>
              ))}
              {([
                ["Credit Trợ lý AI nạp thêm", data.adminUsage.assistant],
                ["Credit AI chung nạp thêm", data.adminUsage.credit],
              ] as const).map(([label, balance]) => (
                <div key={label} className="rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 shadow-xs sm:p-5">
                  <dt className="text-xs font-medium text-on-surface-variant">{label}</dt>
                  <dd className="mt-2 tabular-nums">
                    <strong className="text-xl font-semibold text-on-surface">Còn {number.format(balance)}</strong>
                  </dd>
                </div>
              ))}
            </dl>
          )}

          {company && data.status === "active" && (
            <details className="rounded-2xl border border-outline-variant bg-surface-container-lowest px-5 py-3.5 shadow-xs">
              <summary className="cursor-pointer py-1 font-semibold text-on-surface">
                Điều chỉnh hạn mức và chế độ kiểm soát
              </summary>
              <form onSubmit={submit} className="mt-4 space-y-4">
                <LimitFields limits={contract?.limits} monitor={contract?.monitor ?? metrics} />
                <label className="sa-ai-label">
                  Lý do điều chỉnh
                  <input name="reason" required minLength={3} maxLength={500} className="sa-ai-input" />
                </label>
                <button className="sa-ai-button sa-ai-button-primary" disabled={busy}>Lưu hạn mức</button>
              </form>
            </details>
          )}

          {data.planHistory && (
            <details className="rounded-2xl border border-outline-variant bg-surface-container-lowest px-5 py-3.5 shadow-xs">
              <summary className="cursor-pointer py-1 font-semibold text-on-surface">Lịch sử gói cước</summary>
              <div className="mt-3">
                {!data.planHistory.length ? (
                  <p className="text-on-surface-variant">Chưa có thay đổi gói cước.</p>
                ) : (
                  <ol className="divide-y divide-outline-variant/70">
                    {data.planHistory.map((item, index) => (
                      <li key={item.at + index} className="space-y-1 py-3 text-sm">
                        <strong className="text-on-surface">{[item.event, item.name].filter(Boolean).join(" · ")}</strong>
                        <div className="text-xs text-on-surface-variant tabular-nums">
                          {new Date(item.at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} · {item.actor}
                        </div>
                        {item.reason && <p className="break-words text-xs text-on-surface-variant">{item.reason}</p>}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </details>
          )}

          {data.history?.length ? (
            <details className="rounded-2xl border border-outline-variant bg-surface-container-lowest px-5 py-3.5 shadow-xs">
              <summary className="cursor-pointer py-1 font-semibold text-on-surface">Lịch sử điều chỉnh</summary>
              <div className="mt-3 divide-y divide-outline-variant/70">
                {data.history.map(item => (
                  <p key={item.createdAt} className="py-2.5 text-pretty text-sm">
                    <span className="font-medium text-on-surface">{date(item.createdAt)}</span> · {item.auditEvent.reason} · <span className="text-on-surface-variant">{item.actorId}</span>
                    <span className="mt-1 block text-xs text-on-surface-variant tabular-nums">
                      {metrics
                        .filter(k => item.result.before?.limits[k] !== item.result.after.limits[k])
                        .map(k => quotaLabels[k] + " " + (item.result.before ? item.result.before.limits[k] / units(k) : "—") + " → " + item.result.after.limits[k] / units(k))
                        .join(", ")}
                    </span>
                  </p>
                ))}
              </div>
            </details>
          ) : null}

          {data.next && (
            <p role="status" className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm text-on-surface">
              Đã thanh toán gói {data.next.plan} từ {date(data.next.startsAt)} đến {date(data.next.expiresAt)}.
            </p>
          )}

          {!company && !data.next && pricing && data.status === "active" && (
            <details className="rounded-2xl border border-outline-variant bg-surface-container-lowest px-5 py-3.5 shadow-xs">
              <summary className="cursor-pointer py-1 font-semibold text-on-surface">
                Mua thêm, nâng cấp hoặc gia hạn
              </summary>
              <form
                onSubmit={submit}
                className="mt-4 space-y-4"
                onChange={event => {
                  if (!(event.target instanceof HTMLInputElement && event.target.name === "phone")) setPreview(undefined);
                }}
              >
                <div className="block text-xs font-medium text-on-surface-variant">
                  <span className="mb-1.5 block">Nhu cầu</span>
                  <StyledSelect
                    ariaLabel="Nhu cầu"
                    value={kind}
                    disabled={busy}
                    options={[
                      { value: "expand", label: "Mua thêm hoặc nâng cấp trong kỳ" },
                      { value: "renew", label: "Gia hạn như kỳ trước" },
                      { value: "next", label: "Đổi gói hoặc giảm quy mô từ kỳ sau" },
                    ]}
                    onChange={val => { setKind(val); setTarget(""); setPreview(undefined); }}
                    className="min-h-10 rounded-xl py-2"
                  />
                </div>

                {replace && (
                  <p className="text-pretty text-xs text-on-surface-variant">
                    Gói mới bắt đầu khi kỳ hiện tại kết thúc. Hạn mức điều chỉnh riêng chỉ áp dụng cho kỳ hiện tại. Sau khi thanh toán, bạn cần chờ đến kỳ mới để tiếp tục đổi gói.
                  </p>
                )}

                {!renew && (
                  <fieldset key={kind} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" disabled={busy}>
                    <legend className="mb-2 text-sm font-medium text-on-surface">Quy mô mới sau khi mua</legend>
                    <div className="text-xs font-medium text-on-surface-variant">
                      <span className="mb-1.5 block">Gói dịch vụ</span>
                      <input type="hidden" name="plan" value={target || pricing.plan} />
                      <StyledSelect
                        ariaLabel="Gói dịch vụ"
                        value={target || pricing.plan}
                        disabled={busy}
                        options={(["basic", "advanced", "complete"] as const)
                          .map((p, i, all) => ({ value: p, label: ["Cơ bản", "Nâng cao", "Toàn diện"][i], allowed: replace || i >= all.indexOf(pricing.plan) }))
                          .filter(o => o.allowed)
                          .map(({ value, label }) => ({ value, label }))}
                        onChange={val => { setTarget(val); setPreview(undefined); }}
                        className="min-h-10 rounded-xl py-2"
                      />
                    </div>
                    {pricing.version === 5 && (replace || (target && target !== pricing.plan)) && ((target || pricing.plan) === "complete" ? (
                      <label className="text-xs font-medium text-on-surface-variant">
                        Ngành trọn gói
                        <select name="included" className={inputClass} required defaultValue="">
                          <option disabled value="">Chọn ngành</option>
                          {industryPackages.filter(p => p.code !== "none" && p.code !== pricing.industry)
                            .map(p => <option key={p.code} value={p.code}>{p.name}</option>)}
                        </select>
                      </label>
                    ) : (
                      Array.from({ length: (target || pricing.plan) === "basic" ? 1 : 2 }, (_, i) => (
                        <label key={i} className="text-xs font-medium text-on-surface-variant">
                          Module tự chọn {i + 1}
                          <select name="included" className={inputClass} required defaultValue={pricing.included[i] || ""}>
                            <option disabled value="">Chọn module</option>
                            {Object.entries(industryModules)
                              .filter(([name]) => name !== pricing.industry)
                              .flatMap(([, arr]) => [...arr])
                              .map(key => <option key={key} value={key}>{MODULE_LABELS[key]}</option>)}
                          </select>
                        </label>
                      ))
                    ))}
                    {pricing.version === 11 && (replace || (target && target !== pricing.plan)) && (
                      <p className="text-xs text-on-surface-variant sm:col-span-2 lg:col-span-3">
                        Gói ngành và module đã chọn sẽ được giữ khi đổi gói.
                      </p>
                    )}
                    {scaleFields.map(f => (
                      <label key={f.key} className="text-xs font-medium text-on-surface-variant">
                        {f.label}
                        <input
                          className={inputClass}
                          type="number"
                          required
                          name={f.key}
                          defaultValue={pricing.seats[f.key]}
                          min={replace ? f.min : pricing.seats[f.key]}
                          max={f.max}
                        />
                      </label>
                    ))}
                  </fieldset>
                )}

                {preview && (
                  <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
                    <p role="status" className="text-base font-semibold tabular-nums text-on-surface">
                      Tổng thanh toán {number.format(preview.amount)} đ · Hạn dùng {date(preview.expiresAt)}
                    </p>
                    <p className="text-xs text-on-surface-variant tabular-nums">
                      {metrics.map(k => quotaLabels[k] + " " + number.format(preview.limits[k] / units(k))).join(" · ")}
                    </p>
                    {over.length > 0 && (
                      <p role="alert" className="text-xs text-error">
                        Vượt hạn mức kỳ sau · {over.join(" · ")}. Dữ liệu hiện có được giữ lại. Chỉ có thể tăng thêm khi còn hạn mức. Dung lượng nạp thêm được tính theo hạn dùng thực tế.
                      </p>
                    )}
                    <label className="block text-xs font-medium text-on-surface-variant">
                      Số điện thoại thanh toán
                      <input required name="phone" type="tel" minLength={8} maxLength={30} className={inputClass} />
                    </label>
                  </div>
                )}

                <button disabled={busy} className={buttonClass}>
                  {busy ? "Đang xử lý…" : preview ? "Xác nhận và đến PayOS" : "Xem báo giá"}
                </button>
              </form>
            </details>
          )}
        </>
      )}

      {notice && (
        <p role="status" className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm text-on-surface">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-error/30 bg-error-container px-4 py-3 text-pretty text-sm text-on-error-container">
          {error}
        </p>
      )}
    </section>
  );
}
