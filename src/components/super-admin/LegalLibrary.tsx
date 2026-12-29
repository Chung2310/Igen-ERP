import { useEffect, useRef, useState } from "react";
import { superAdminRequest } from "../../services/superAdminRequest";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";

const path = "/api/v1/super-admin/legal-library";
const quiet = { suppressSuccessToast: true, suppressErrorToast: true };
type State = {
  audit?: Record<string, number>;
  seed: { available: boolean; page: number; documents: number; chunks: number; status: string };
  daily: { configured: boolean; enabled: boolean; running: boolean; retry?: string; day?: string; pending: number;
    history: { day: string; added: number; revisions: number; requests: number; error: string; review: number; missing: number }[] };
};
const format = (n: number) => n.toLocaleString("vi-VN");
const card = "space-y-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4";
const heading = "text-balance text-base font-semibold text-on-surface";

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
  const active = importing || daily?.running;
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
    <h2 className="text-balance text-xl font-semibold text-on-surface">Kho văn bản pháp luật</h2>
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
