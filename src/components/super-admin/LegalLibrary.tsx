import { LegalReview } from "./LegalReview";
import { useEffect, useRef, useState } from "react";
import { superAdminRequest } from "../../services/superAdminRequest";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";
import { sendSupplement, readSupplementJob, type ImportJob, type Progress } from "./legalSupplement";

const path = "/api/v1/super-admin/legal-library";
const quiet = { suppressSuccessToast: true, suppressErrorToast: true };
type State = {
  monitor?: Monitor;
  audit?: Record<string, number>;
  seed: { available: boolean; page: number; documents: number; chunks: number; status: string };
  daily: { configured: boolean; enabled: boolean; running: boolean; retry?: string; day?: string; pending: number;
    history: { day: string; added: number; revisions: number; requests: number; error: string; review: number; missing: number }[] };
};
const format = (n: number) => n.toLocaleString("vi-VN");
const card = "space-y-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4";
const heading = "text-balance text-base font-semibold text-on-surface";

type Usage = {
  requests: number; average: number | null; p95: number | null;
  empty: number; ambiguous: number; unverified: number; failed: number;
  calls: number; priced: number; cost: number;
};
type Monitor = {
  directory?: {
    status: "running" | "paused" | "completed" | "failed";
    processed: number; total: number; indexed: number; articles: number; links: number; passed: number; updated: string;
  };
  vector?: { available: boolean; indexed: number; total: number; complete: boolean; backend: string };
  metrics?: { day: string; search: Usage; answer: Usage; month: Usage };
};

function Activity({ label, usage }: { label: string; usage: Usage }) {
  const p95 = usage.p95 === null ? "—" : usage.p95 < 0 ? "trên 60 giây" : "≤ " + format(usage.p95) + " ms";
  return <div className="space-y-1">
    <h4 className="text-balance font-semibold text-on-surface">{label} · {format(usage.requests)} lượt</h4>
    {usage.requests > 0 && <>
      <p>Trung bình {usage.average === null ? "—" : format(usage.average) + " ms"} · P95 {p95}</p>
      <p>{format(usage.empty)} không có kết quả · {format(usage.ambiguous)} cần làm rõ · {format(usage.unverified)} chưa xác minh · {format(usage.failed)} lỗi</p>
    </>}
  </div>;
}

function costText(usage: Usage) {
  if (!usage.calls) return "Chưa gọi AI";
  if (!usage.priced) return "Chưa có giá cho " + format(usage.calls) + " lượt gọi AI";
  const price = usage.cost.toLocaleString("vi-VN", { maximumFractionDigits: 8 });
  return price + " USD · Có giá cho " + format(usage.priced) + "/" + format(usage.calls) + " lượt gọi AI";
}

function LibraryMonitor({ monitor, busy, run }: { monitor: Monitor; busy: boolean; run: (action: string) => Promise<void> }) {
  const { directory, vector, metrics } = monitor;
  const running = directory?.status === "running";
  const status = { running: "Đang lập chỉ mục", paused: "Đã tạm dừng", completed: "Đã hoàn thành", failed: "Lập chỉ mục bị gián đoạn" };
  const action = !directory ? "Lập chỉ mục" : running ? "Tạm dừng lập chỉ mục" :
    directory.status === "completed" ? "Lập lại chỉ mục" : "Tiếp tục lập chỉ mục";
  return <>
    <section className={card} aria-labelledby="index-title">
      <h3 id="index-title" className={heading}>Chỉ mục tra cứu điều luật</h3>
      <p role="status" className="tabular-nums">{directory
        ? <>{status[directory.status]} · Đã xử lý {format(directory.processed)}/{format(directory.total)} văn bản · Cập nhật {new Date(directory.updated).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</>
        : "Chưa có thông tin về lần lập chỉ mục."}</p>
      {directory && <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Văn bản đã lập chỉ mục", format(directory.indexed)],
          ["Điều đã nhận diện", format(directory.articles)],
          ["Liên kết sửa đổi", format(directory.links)],
          ["Định tuyến đúng", format(directory.passed) + "/" + format(directory.indexed)],
        ].map(([label, value]) => <div key={label}>
          <dt>{label}</dt><dd className="font-semibold tabular-nums text-on-surface">{value}</dd>
        </div>)}
      </dl>}
      <p id="index-help">Mỗi văn bản được kiểm tra bằng một câu hỏi có đường dẫn nguồn và số điều. Kết quả định tuyến chỉ cho biết hệ thống có tìm đúng văn bản và điều đó hay không.</p>
      <button type="button" className={primaryCreateButtonClass} aria-describedby="index-help" aria-disabled={busy}
        onClick={() => { if (!busy) void run(running ? "pause-index" : "reindex"); }}>{action}</button>
      <div className="space-y-1 border-t border-outline-variant pt-3">
        <h4 className="text-balance font-semibold text-on-surface">Tìm kiếm theo ngữ nghĩa</h4>
        <p className="tabular-nums">{!vector || vector.backend === "unavailable" ? "Chưa đọc được trạng thái." :
          vector.backend === "disabled" ? "Chưa bật." : vector.backend === "headings" ? "Chỉ áp dụng cho tiêu đề điều." :
          <>{!vector.available ? "Chưa sẵn sàng" : vector.complete ? "Sẵn sàng" : "Sẵn sàng một phần"} · Đã lập chỉ mục {format(vector.indexed)}/{format(vector.total)} đoạn</>}</p>
      </div>
    </section>
    {metrics && <section className={card} aria-labelledby="usage-title">
      <h3 id="usage-title" className={heading}>Hoạt động ngày {metrics.day.split("-").reverse().join("/")}</h3>
      <div className="grid gap-3 tabular-nums lg:grid-cols-2">
        <Activity label="Tra cứu" usage={metrics.search} />
        <Activity label="Hỏi đáp" usage={metrics.answer} />
      </div>
      {(metrics.search.requests > 0 || metrics.answer.requests > 0) &&
        <p className="text-xs">P95 là ngưỡng thời gian phản hồi ước tính cho 95% số lượt.</p>}
      <div className="space-y-1 border-t border-outline-variant pt-3 tabular-nums">
        <h4 className="text-balance font-semibold text-on-surface">Chi phí AI cho Hỏi đáp</h4>
        <p>Trong ngày · {costText(metrics.answer)}</p>
        <p>Từ đầu tháng · {costText(metrics.month)}</p>
      </div>
    </section>}
  </>;
}

function SupplementUpload() {
  const [file, setFile] = useState<File>();
  const [progress, setProgress] = useState<Progress>();
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  const [job, setJob] = useState<ImportJob | null>(null);
  const [statusError, setStatusError] = useState(false);
  const importing = job?.status === "running";
  useEffect(() => {
    if (running || (file && !importing)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await readSupplementJob(controller.signal);
        if (controller.signal.aborted) return;
        setStatusError(false);
        setJob(next);
        if (next?.status !== "running") return;
      } catch {
        if (controller.signal.aborted) return;
        setStatusError(true);
      }
      timer = setTimeout(poll, 5000);
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [running, file, importing]);
  const done = !!file && job?.status === "completed";
  const submitting = running && !!progress && progress.pages === progress.total;
  async function start() {
    if (!file || task.current || importing) return;
    setJob(null);
    setProgress(undefined);
    const controller = new AbortController();
    task.current = controller;
    setError("");
    setRunning(true);
    try {
      const next = await sendSupplement(file, controller.signal, setProgress);
      if (!controller.signal.aborted) setJob(next);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Không thể nhập bổ sung.");
    } finally {
      task.current = null;
      setRunning(false);
    }
  }
  return <section className={card} aria-labelledby="supplement-title">
    <h3 id="supplement-title" className={heading}>Nhập bổ sung từ ZIP</h3>
    <p>Kho hiện tại vẫn phục vụ Hỏi đáp. Văn bản mới được lưu riêng để rà soát hiệu lực.</p>
    <label className="block font-medium text-on-surface" htmlFor="supplement-file">Chọn gói ZIP mở rộng</label>
    <input id="supplement-file" type="file" accept=".zip" className="block w-full min-w-0 text-sm"
      disabled={running || importing} aria-describedby={error ? "supplement-help supplement-error" : "supplement-help"}
      onChange={e => { setFile(e.target.files?.[0]); setProgress(undefined); setError(""); setJob(null); setStatusError(false); }} />
    <p id="supplement-help">Giữ trang mở đến khi có thông báo đã tải đủ và bắt đầu nhập ngầm. Nếu tải bị gián đoạn, chọn lại cùng tệp để tiếp tục.</p>
    {error && <p id="supplement-error" role="alert" className="text-error">{error}</p>}
    {statusError && <p role="alert" className="text-error">Chưa đọc được tiến độ nhập ngầm. Đang thử lại.</p>}
    {job?.status === "failed" && <p role="alert" className="text-error">Nhập ngầm bị gián đoạn ở lô {job.pages + 1}. Chọn lại cùng tệp và tiếp tục để dùng các lô đã tải.</p>}
    <p role="status" className="tabular-nums">
      {job ? <>
        {importing ? "Đã tải đủ. Máy chủ đang nhập ngầm, bạn có thể đóng trang." : job.status === "completed" ? "Đã nhập xong" : "Đã nhập một phần"}
        {" · "}{format(job.pages)}/{format(job.total)} lô · {format(job.added)} bản chờ rà soát · {format(job.skipped)} bản trùng
      </> : <>
        {running ? (submitting ? "Đang xác nhận nhập ngầm" : "Đang tải lên") : progress ? "Đã tạm dừng tải" : ""}
        {progress && <> · {format(progress.pages)}/{format(progress.total)} lô đã tải</>}
      </>}
    </p>
    <button type="button" className={primaryCreateButtonClass} aria-describedby="supplement-help"
      disabled={!file || importing || done || submitting} onClick={() => running ? task.current?.abort() : void start()}>
      {running ? (submitting ? "Đang xác nhận" : "Tạm dừng tải") : job?.status === "failed" ? "Tiếp tục nhập bổ sung" : !job && (progress || error) ? "Tiếp tục tải" : "Tải lên và bổ sung"}
    </button>
  </section>;
}

export function LegalLibrary() {
  const [state, setState] = useState<State>();
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [percent, setPercent] = useState<number>();
  const [reload, setReload] = useState(0);
  const upload = useRef<AbortController | null>(null);
  const seed = state?.seed, daily = state?.daily;
  const importing = seed?.status === "running";
  const paused = seed?.status === "paused";
  const active = importing || daily?.running || state?.monitor?.directory?.status === "running";
  useEffect(() => () => upload.current?.abort(), []);
  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const data = await superAdminRequest(path, { ...quiet, signal: controller.signal, cache: "no-store" });
        if (!controller.signal.aborted) setState(data);
      } catch {
        if (!controller.signal.aborted) setError("Không đọc được trạng thái kho. Hãy kiểm tra kết nối và phiên đăng nhập.");
      }
      if (active && !controller.signal.aborted) timer = setTimeout(read, 5000);
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, busy, reload]);

  async function run(action: string) {
    setBusy(true);
    setError("");
    const controller = new AbortController();
    upload.current = controller;
    const signal = controller.signal;
    try {
      if (action === "import" && !seed?.available) {
        if (!file || file.size !== 1818441175) throw Error("Hãy chọn đúng tệp Igen-Legal-RAG-20260723.zip.");
        const parts: { index: number; offset: number; length: number }[] =
          await superAdminRequest(path + "/upload", { ...quiet, signal, cache: "no-store" });
        setPercent(0);
        for (const [i, part] of parts.entries()) {
          // Keep this large upload within the shared 1,000 requests per 15 minutes.
          if (i) await new Promise(resolve => setTimeout(resolve, 1100));
          await superAdminRequest(path + "/upload/" + part.index, {
            ...quiet, signal, method: "PUT", headers: { "Content-Type": "application/octet-stream" },
            body: file.slice(part.offset, part.offset + part.length),
          });
          setPercent(Math.floor(100 * (i + 1) / parts.length));
        }
      }
      await superAdminRequest(path + "/" + action, { ...quiet, method: "POST", signal });
    } catch (e) {
      if (!signal.aborted) setError(e instanceof Error ? e.message : "Thao tác bị gián đoạn.");
    } finally {
      setBusy(false);
      setPercent(undefined);
    }
  }
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const waiting = daily?.retry && Date.parse(daily.retry) > Date.now();
  return <div className="space-y-4 text-pretty text-sm text-on-surface-variant">
    <h2 data-typography="page-title" className="text-balance text-lg font-semibold text-on-surface">Kho văn bản pháp luật</h2>
    {error && <div role="alert" className="space-y-2 text-error"><p>{error}</p>
      <button type="button" className={primaryCreateButtonClass} onClick={() => { setError(""); setReload(v => v + 1); }}>Kiểm tra lại</button>
    </div>}
    {!state && !error && <p role="status">Đang tải trạng thái kho…</p>}
    {state?.audit && <details className={card}>
      <summary className="cursor-pointer font-semibold text-on-surface focus-visible:outline-primary">Kiểm tra gói gốc ngày 23/07/2026</summary>
      <p className="text-pretty">Kết quả kiểm tra tệp gốc trước khi nhập. Tiến độ trên máy chủ được hiển thị bên dưới.</p>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries({documents:"Văn bản",chunks:"Đoạn",duplicateSymbols:"Nhóm số hiệu trùng",missingText:"Văn bản thiếu nội dung",missingUrl:"Thiếu nguồn",missingDate:"Thiếu ngày hiệu lực",noArticle:"Chưa nhận diện điều",links:"Liên kết trong kho",questions:"Câu đối chiếu đã tạo"}).map(([key,label]) =>
          <div key={key}><dt>{label}</dt><dd className="font-semibold tabular-nums text-on-surface">{format(state.audit![key])}</dd></div>)}
      </dl>
    </details>}
    {seed && <section className={card} aria-labelledby="initial-title">
      <h3 id="initial-title" className={heading}>Dữ liệu ban đầu ngày 23/07/2026</h3>
      <p>Trích từ <a className="text-primary underline" href="https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents">Vietnamese Legal Documents</a> của Thịnh Ngô (<a className="text-primary underline" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>). Kho dùng chung cho doanh nghiệp đã bật module Pháp luật.</p>
      <p role="status" className="tabular-nums">{seed.status === "completed" ? "Đã đưa vào Hỏi đáp" : importing ? "Đang nhập ngầm" : paused ? "Đã tạm dừng nhập" : seed.status === "failed" ? "Nhập bị gián đoạn" : seed.available ? "Đã tải đủ dữ liệu" : "Chờ tải lên"} · {seed.page}/171 lô · {format(seed.documents)}/53.204 văn bản · {format(seed.chunks)} đoạn</p>
      {(importing || paused) && <>
        <p id="legal-import-help">Tiến độ được lưu sau mỗi 50 đoạn. Bạn có thể tạm dừng khi máy chủ bận và tiếp tục mà không cần tải lại tệp.</p>
        <button type="button" className={primaryCreateButtonClass} aria-describedby="legal-import-help"
          aria-disabled={busy} onClick={() => { if (!busy) void run(paused ? "import" : "pause"); }}>
          {paused ? "Tiếp tục nhập" : "Tạm dừng nhập"}
        </button>
      </>}
      {seed.status !== "completed" && !importing && !paused && <>
        {!seed.available && <>
          <label className="block font-medium text-on-surface" htmlFor="legal-file">Chọn Igen-Legal-RAG-20260723.zip</label>
          <input id="legal-file" type="file" accept=".zip" className="block w-full min-w-0 text-sm" disabled={busy} aria-describedby="legal-upload-help" onChange={e => setFile(e.target.files?.[0])} />
          <p id="legal-upload-help">Giữ trang mở khi tải lên. Nếu gián đoạn, chọn lại cùng tệp để gửi tiếp phần còn thiếu. Khi nhập ngầm bắt đầu, bạn có thể đóng trang.</p>
        </>}
        {percent !== undefined && <p role="status" className="tabular-nums">Đang tải phần còn thiếu · {percent}%</p>}
        <button type="button" className={primaryCreateButtonClass} disabled={busy || (!seed.available && !file)} onClick={() => void run("import")}>
          {seed.available ? seed.status === "failed" ? "Tiếp tục nhập" : "Nhập dữ liệu ban đầu" : "Tải lên và nhập dữ liệu"}
        </button>
      </>}
    </section>}
    {seed?.status === "completed" && <><SupplementUpload />
      <section className={card} aria-labelledby="review-title">
        <h3 className={heading} id="review-title">Rà soát văn bản bổ sung</h3>
        <p>Chỉ văn bản đã đối chiếu và công bố mới được dùng trong Hỏi đáp. Có thể thu hồi văn bản khi phát hiện sai sót.</p>
        <LegalReview />
      </section></>}
    {state?.monitor && <LibraryMonitor monitor={state.monitor} busy={busy} run={run} />}
    {daily && <section className={card} aria-labelledby="daily-title">
      <h3 id="daily-title" className={heading}>Cập nhật từ APIBox</h3>
      <p role="status">{!daily.configured ? "Chưa cấu hình APIBOX_API_KEY" : daily.running ? "Đang cập nhật" : daily.enabled ? "Đã bật" : "Đã tắt"} · Mỗi ngày lúc 02:00 giờ Việt Nam · Tối đa 30 yêu cầu mỗi ngày</p>
      <p className="tabular-nums">Đang chờ lấy toàn văn {format(daily.pending)} văn bản. Dữ liệu có thể chậm khi nguồn thiếu toàn văn hoặc hết hạn mức.</p>
      {waiting && <p role="status">APIBox giới hạn đến {new Date(daily.retry!).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primaryCreateButtonClass} disabled={busy || daily.running} onClick={() => void run(daily.enabled ? "disable" : "enable")}>{daily.enabled ? "Tắt lịch" : "Bật lịch"}</button>
        <button type="button" className={primaryCreateButtonClass} disabled={busy || daily.running || !daily.enabled || !daily.configured || !!waiting || daily.day === today} onClick={() => void run("daily")}>{daily.day === today ? "Đã chạy hôm nay" : "Cập nhật ngay"}</button>
      </div>
      <h4 className="font-medium text-on-surface">Lịch sử cập nhật</h4>
      {!daily.history.length && <p>Chưa có lượt cập nhật.</p>}
      <ul className="divide-y divide-outline-variant tabular-nums">{daily.history.map(item => <li key={item.day} className="py-2">
        {item.day.split("-").reverse().join("/")} · {item.requests} yêu cầu · {item.added} mới · {item.revisions} sửa đổi · {item.review} cần rà soát · {item.missing} thiếu dữ liệu
        {item.error && <p className="text-error">{item.error}</p>}
      </li>)}</ul>
    </section>}
  </div>;
}
