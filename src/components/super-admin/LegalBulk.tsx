import { useCallback, useEffect, useState, useRef } from "react";
import { superAdminRequest } from "../../services/superAdminRequest";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";
import { ConfirmDialog } from "../common/ConfirmDialog";

const base = "/api/v1/super-admin/legal-library/bulk";
const quiet = {
  cache: "no-store" as const,
  suppressSuccessToast: true,
  suppressErrorToast: true,
};
const labels = {
  continuous: "Rà soát liên tục",
  pause: "Tạm dừng",
  scan: "Phân loại",
  official: "Đối chiếu nguồn chính thức",
  verify: "Nhập kết quả đối chiếu",
  publish: "Duyệt hàng loạt",
  withdraw: "Thu hồi hàng loạt",
  resume: "Tiếp tục",
};
type Mode = keyof typeof labels;
type Choice = {
  mode: Mode;
  parent?: string;
  autoPublish?: boolean;
  scope?: string;
  lookup?: string;
  count?: number;
  items?: unknown[];
  preview?: {
    symbol: string;
    title: string;
    sourceUrl: string;
    effectiveDate: string;
  }[];
};
type State = {
  totals: { ready: number; check: number; blocked: number; pending: number };
  partial: number;
  recent: {
    _id: string;
    mode: Mode;
    status: "running" | "done" | "failed" | "paused";
    published?: number;
    previous?: number;
    retryAt?: string;
    pause?: boolean;
    next: number;
    total: number;
    skipped: number;
    matched?: number;
    verified?: number;
    failures: string[];
    error?: string;
  }[];
  available: { id: string; mode: "publish" | "withdraw"; count: number }[];
};
const format = (x: number) => x.toLocaleString("vi-VN");
const link =
  "min-h-10 text-left text-primary underline focus-visible:outline-primary disabled:text-on-surface-variant";
export function LegalBulk({
  input,
  onChange,
}: {
  input: string;
  onChange: () => void;
}) {
  const [data, setData] = useState<State>();
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState<Choice>();
  const [note, setNote] = useState("");
  const [matched, setMatched] = useState(false);
  const [after, setAfter] = useState("");
  const [open, setOpen] = useState(false);
  const [lookup, setLookup] = useState("");
  const [scope, setScope] = useState("central");
  const file = useRef<HTMLInputElement>(null);
  const current =
    data?.recent.find((r) => r.status === "running") ??
    data?.recent.find((r) => r.status === "paused") ??
    data?.recent[0];
  const active = current?.status === "running";
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      setError("");
      try {
        await fn();
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "Yêu cầu thất bại. Hãy thử lại.",
        );
      } finally {
        setBusy(false);
      }
    },
    [busy],
  );
  const refresh = useCallback(async () => {
    const state: State = await superAdminRequest(base, quiet);
    setData(state);
  }, []);
  useEffect(() => {
    if (!active || busy) return;
    const timer = setTimeout(
      () =>
        void run(async () => {
          await refresh();
        }),
      current?.mode === "continuous" ? 30000 : 8000,
    );
    return () => clearTimeout(timer);
  }, [active, busy, current?.mode, run, refresh]);
  async function start(c: Choice) {
    await run(async () => {
      await superAdminRequest(base, {
        ...quiet,
        method: "POST",
        body: JSON.stringify({
          ...c,
          preview: undefined,
          note,
          confirmed: true,
        }),
      });
      setConfirmAll(false);
      setOpen(false);
      setChoice(undefined);
      setNote("");
      setAfter("");
      onChange();
      await refresh();
    });
  }
  async function download() {
    const result = await superAdminRequest(
      base +
        "?template=1&matched=" +
        Number(matched) +
        "&after=" +
        encodeURIComponent(after),
      quiet,
    );
    if (!result.items.length)
      throw Error(
        matched
          ? "Chưa có văn bản khớp nguồn cần kiểm tra."
          : "Chưa có bản ghi cần đối chiếu. Hãy phân loại trước.",
      );
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(result.items, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "doi-chieu-" + result.items[0].id.replace(":", "-") + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setAfter(result.next);
  }
  return (
    <section
      className="min-w-0 space-y-3 border-b border-outline-variant pb-3 text-pretty"
      aria-label="Rà soát hàng loạt"
    >
      <button
        type="button"
        className={link}
        disabled={busy}
        onClick={() => void run(refresh)}
      >
        {data ? "Cập nhật thống kê" : "Thống kê và rà soát hàng loạt"}
      </button>
      {data && (
        <>
          <dl className="grid grid-cols-2 gap-3 tabular-nums sm:grid-cols-4">
            {(
              [
                ["ready", "Đủ điều kiện"],
                ["check", "Cần xác minh"],
                ["blocked", "Cách ly"],
                ["pending", "Chưa phân loại"],
              ] as const
            ).map(([key, title]) => (
              <div key={key}>
                <dt>{title}</dt>
                <dd className="text-lg font-semibold text-on-surface">
                  {format(data.totals[key])}
                </dd>
              </div>
            ))}
          </dl>
          <p className="tabular-nums">
            Có {format(data.partial)} văn bản hiệu lực một phần chờ duyệt theo
            điều. Phân loại sẽ đọc cả kho gốc và các lô đã nhập.
          </p>
          <button
            type="button"
            disabled={busy || active}
            className={primaryCreateButtonClass}
            onClick={() => void start({ mode: "scan" })}
          >
            Phân loại kho
          </button>
          <div className="space-y-2">
            <p className="text-pretty tabular-nums">
              Rà soát liên tục toàn bộ {format(data.totals.check)} hồ sơ cần xác
              minh. Có thể đóng trang. Hồ sơ thiếu căn cứ và văn bản chỉ còn
              hiệu lực một phần sẽ chờ duyệt riêng.
            </p>
            {current?.mode === "continuous" && current.status !== "done" ? (
              <button
                type="button"
                className={link}
                disabled={busy || current.pause}
                onClick={() =>
                  void start({
                    mode: active ? "pause" : "resume",
                    parent: current._id,
                  })
                }
              >
                {current.pause
                  ? "Đang tạm dừng…"
                  : active
                    ? "Tạm dừng rà soát"
                    : "Tiếp tục rà soát"}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy || active || !data.totals.check}
                className={primaryCreateButtonClass}
                onClick={() => {
                  setError("");
                  setConfirmAll(true);
                }}
              >
                Rà soát và tự công bố
              </button>
            )}
            <ConfirmDialog
              isOpen={confirmAll}
              title="Rà soát và tự công bố?"
              description="Kho Hỏi đáp dùng chung sẽ nhận các văn bản khớp toàn văn, cơ quan, ngày và hiệu lực qua hai lần kiểm tra VBPL. Tác vụ chạy đến hết hàng chờ. Bạn có thể tạm dừng hoặc thu hồi theo từng lô."
              tone="primary"
              error={error}
              isSubmitting={busy}
              onClose={() => setConfirmAll(false)}
              onConfirm={() => start({ mode: "continuous", autoPublish: true })}
            />
          </div>
          <fieldset className="space-y-2" disabled={busy || active}>
            <legend className="font-medium text-on-surface">
              Đối chiếu nguồn chính thức
            </legend>
            <p>
              Chế độ thủ công kiểm tra tối đa 200 văn bản mỗi đợt. Cổng Chính
              phủ giúp tìm nguồn theo số hiệu, ngày và cơ quan. Khi có mã VBPL,
              hệ thống kiểm tra thêm hiệu lực và nội dung từ Bộ Tư pháp.
              Superadmin xác nhận riêng trước khi công bố.
            </p>
            <div className="flex flex-wrap gap-3">
              {[
                ["central", "Cơ quan trung ương"],
                ["all", "Kho bổ sung"],
                ["partial", "Hiệu lực một phần"],
              ].map(([value, label]) => (
                <label key={value} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="officialScope"
                    disabled={Boolean(lookup.trim())}
                    checked={scope === value}
                    onChange={() => setScope(value)}
                  />
                  {label}
                </label>
              ))}
            </div>
            <label className="block">
              Số hiệu cần tra riêng (nếu có)
              <textarea
                value={lookup}
                onChange={(e) => setLookup(e.target.value)}
                className={input}
                rows={2}
                maxLength={23000}
                aria-describedby="official-help"
                placeholder="78/2015/QH13 | 70817"
              />
            </label>
            <p id="official-help">
              Mỗi dòng ghi một số hiệu, có thể thêm dấu | và mã VBPL. Để trống
              để tra nhóm đã chọn, bỏ qua các bản đã tra.
            </p>
            <button
              type="button"
              className={primaryCreateButtonClass}
              onClick={() =>
                void start({ mode: "official", scope, lookup: lookup.trim() })
              }
            >
              {lookup.trim() ? "Tra theo số hiệu" : "Đối chiếu tự động"}
            </button>
          </fieldset>
          <div role="status" className="tabular-nums">
            {current && (
              <>
                {labels[current.mode]} ·{" "}
                {
                  {
                    paused: "Đã tạm dừng",
                    running: "Đang chạy",
                    done: "Hoàn tất",
                    failed: "Gián đoạn",
                  }[current.status]
                }{" "}
                · {format(current.next)}/{format(current.total)}{" "}
                {current.mode === "scan" ? "lô" : "văn bản"} · Bỏ qua{" "}
                {format(current.skipped)}
                {current.mode === "continuous" && (
                  <p className="tabular-nums">
                    Đã công bố {format(current.published ?? 0)} · Đã kiểm tra từ
                    trước {format(current.previous ?? 0)} · Chờ rà soát riêng{" "}
                    {format(
                      Math.max(
                        0,
                        current.next -
                          (current.published ?? 0) -
                          (current.previous ?? 0),
                      ),
                    )}
                    {active &&
                      current.retryAt &&
                      " · Đang chờ nguồn, hệ thống sẽ tự thử lại."}
                  </p>
                )}
                {current.mode === "official" && (
                  <p>
                    Khớp nguồn {format(current.matched ?? 0)} · Đủ điều kiện{" "}
                    {format(current.verified ?? 0)} · Chưa khớp{" "}
                    {format(
                      Math.max(
                        0,
                        current.next - current.skipped - (current.matched ?? 0),
                      ),
                    )}
                  </p>
                )}
                {current.status === "running" && (
                  <progress
                    aria-label="Tiến độ xử lý"
                    className="block w-full"
                    max={current.total || 1}
                    value={current.next}
                  />
                )}
              </>
            )}
          </div>
          {current?.error && (
            <p role="alert">
              {current.error}{" "}
              {current.mode !== "continuous" && (
                <button
                  type="button"
                  className={link}
                  disabled={busy || active}
                  onClick={() =>
                    void start({ mode: "resume", parent: current._id })
                  }
                >
                  Tiếp tục
                </button>
              )}
            </p>
          )}
          {current && current.failures.length > 0 && (
            <details>
              <summary>Chi tiết bỏ qua (tối đa 10 dòng)</summary>
              {current.failures.map((f, i) => (
                <p key={i}>{f}</p>
              ))}
            </details>
          )}
          <details className="space-y-2">
            <summary className="cursor-pointer font-medium">
              Đối chiếu nhiều văn bản bằng tệp JSON
            </summary>
            <p>
              Tải tối đa 200 dòng mỗi lần. Điền sourceUrl, effectiveDate,
              expiryDate nếu có, field và jurisdiction (central, ministry hoặc
              local). Ghi ngày dạng YYYY-MM-DD. Chỉ giữ dòng đã kiểm tra toàn
              văn, sửa đổi và hiệu lực trên nguồn chính thức, đặt
              fullTextVerified thành true. Nhập tệp xong cần xác nhận riêng để
              công bố.
            </p>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={matched}
                disabled={busy || active}
                onChange={(e) => {
                  setMatched(e.target.checked);
                  setAfter("");
                }}
              />
              Chỉ tải các bản đã khớp nguồn, cần kiểm tra
            </label>
            <button
              type="button"
              className={link}
              disabled={busy || active}
              onClick={() => void run(download)}
            >
              {after ? "Tải mẫu tiếp theo" : "Tải mẫu đối chiếu"}
            </button>
            <label className="block">
              Tệp đã đối chiếu (tối đa 1 MB)
              <input
                type="file"
                accept=".json"
                className="block w-full"
                ref={file}
                disabled={busy || active}
              />
            </label>
            <button
              type="button"
              className={link}
              disabled={busy || active}
              onClick={() =>
                void run(async () => {
                  const f = file.current?.files?.[0];
                  if (!f || f.size > 1000000)
                    throw Error("Chọn tệp JSON tối đa 1 MB.");
                  let items;
                  try {
                    items = JSON.parse(await f.text());
                  } catch {
                    throw Error("Không đọc được JSON.");
                  }
                  if (
                    !Array.isArray(items) ||
                    !items.length ||
                    items.length > 200
                  )
                    throw Error("Tệp cần chứa 1 đến 200 dòng.");
                  setNote("");
                  setChoice({ mode: "verify", items, count: items.length });
                })
              }
            >
              Nhập kết quả đối chiếu
            </button>
          </details>
          {data.available.map((b) => (
            <div
              key={b.id}
              className="flex flex-wrap items-center gap-2 tabular-nums"
            >
              <span>
                Đợt {b.id.slice(0, 8)} · {b.count} văn bản
              </span>
              <button
                type="button"
                disabled={busy || active}
                className={link}
                onClick={() =>
                  void run(async () => {
                    const preview = await superAdminRequest(
                      base + "?batch=" + b.id,
                      quiet,
                    );
                    if (preview.length !== b.count)
                      throw Error("Đợt đã thay đổi. Hãy cập nhật thống kê.");
                    setNote("");
                    setChoice({
                      mode: b.mode,
                      parent: b.id,
                      count: b.count,
                      preview,
                    });
                  })
                }
              >
                {labels[b.mode]}
              </button>
            </div>
          ))}
          {choice?.preview && (
            <div
              tabIndex={0}
              role="region"
              aria-label="Văn bản trong đợt"
              className="max-h-48 space-y-2 overflow-auto break-words"
            >
              <h4 className="font-medium text-balance">
                {labels[choice.mode]} · {choice.parent?.slice(0, 8)}
              </h4>
              {choice.preview.map((r) => (
                <p key={r.sourceUrl}>
                  <a
                    className={link}
                    href={r.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {r.symbol}
                  </a>{" "}
                  · {r.title} · {r.effectiveDate.split("-").reverse().join("/")}
                </p>
              ))}
            </div>
          )}
          {choice && (
            <label className="block">
              Căn cứ hoặc lý do cho {choice.count} văn bản
              <textarea
                autoFocus
                className={input}
                disabled={busy}
                maxLength={1000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          )}
          {choice && (
            <>
              <button
                type="button"
                className={primaryCreateButtonClass}
                disabled={!note.trim() || busy || active}
                onClick={() => {
                  setError("");
                  setOpen(true);
                }}
              >
                {labels[choice.mode]} · {choice.count}
              </button>
              <button
                type="button"
                className={link}
                disabled={busy}
                onClick={() => setChoice(undefined)}
              >
                Bỏ chọn
              </button>
              <ConfirmDialog
                appearance="erp"
                native
                isOpen={open}
                title={labels[choice.mode]}
                description={`Xác nhận xử lý ${choice.count} văn bản ${choice.parent ? "trong đợt " + choice.parent.slice(0, 8) : "trong tệp đã đối chiếu"}. ${choice.mode === "verify" ? "Tôi đã kiểm tra toàn văn và hiệu lực với nguồn chính thức." : choice.mode === "publish" ? "Các văn bản đủ điều kiện sẽ được đưa vào Hỏi đáp dùng chung." : "Các văn bản sẽ bị gỡ khỏi Hỏi đáp dùng chung."} ${note}`}
                error={error}
                tone={choice.mode === "withdraw" ? "danger" : "primary"}
                isSubmitting={busy}
                onClose={() => setOpen(false)}
                onConfirm={() => start(choice)}
              />
            </>
          )}
        </>
      )}
      {!open && !confirmAll && error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
    </section>
  );
}
