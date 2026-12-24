import { useCallback, useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { superAdminRequest } from "../../services/superAdminRequest";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";

interface BackfillStatus {
  replaced?: boolean;
  configured: boolean;
  status: "idle" | "running" | "waiting" | "failed" | "completed";
  scope: "tw" | "dp";
  year: number;
  page: number;
  offset: number;
  pageSize: number;
  documentsFound: number;
  documentsAdded: number;
  reviewRequired: number;
  missingOriginal: number;
  outsideWindow: number;
  lastError?: string;
  retryAt?: string;
}

const endpoint = "/api/v1/super-admin/legal-backfill";
const count = (value: number) => value.toLocaleString("vi-VN");

function progressLabel(job: BackfillStatus) {
  if (!job.configured) return "Chưa cấu hình khóa APIBox trên máy chủ.";
  if (job.status === "idle") return "Nạp văn bản trung ương rồi đến địa phương. Quá trình chạy ngầm và sử dụng hạn mức APIBox.";
  if (job.status === "completed") return "Đã quét xong các trang APIBox có thể truy cập.";
  const cursor = `${job.scope === "tw" ? "Trung ương" : "Địa phương"} · năm ${job.year} · trang ${job.page}`
    + (job.pageSize ? ` · đã xử lý ${job.offset}/${job.pageSize} văn bản trên trang` : "");
  if (job.status === "waiting" && job.retryAt) {
    const time = new Date(job.retryAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    return `${job.lastError} Tự thử lại lúc ${time} (giờ Việt Nam). ${cursor}`;
  }
  return cursor;
}

export function LegalBackfillPanel() {
  const [job, setJob] = useState<BackfillStatus>();
  const [error, setError] = useState("");
  const [startError, setStartError] = useState("");
  const [starting, setStarting] = useState(false);
  const [reload, setReload] = useState(0);
  const active = !job?.replaced && (job?.status === "running" || job?.status === "waiting");
  const read = useCallback(async (signal: AbortSignal) => {
    try {
      const result = await superAdminRequest(endpoint, { signal, cache: "no-store", suppressErrorToast: true });
      if (!signal.aborted) { setJob(result); setError(""); }
    } catch {
      if (!signal.aborted) setError("Chưa đọc được tiến độ. Hãy kiểm tra lại kết nối.");
    }
  }, []);

  useEffect(() => {
    if (starting) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await read(controller.signal);
      if (active && !controller.signal.aborted) timer = setTimeout(poll, 5000);
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, read, reload, starting]);

  async function start() {
    if (error) { setError(""); setReload(value => value + 1); return; }
    setStartError("");
    setStarting(true);
    try {
      setJob(await superAdminRequest(endpoint, { method: "POST", suppressSuccessToast: true, suppressErrorToast: true }));
    } catch {
      setStartError("Chưa khởi động được đồng bộ. Hãy thử lại.");
    } finally { setStarting(false); }
  }

  if (job?.replaced) return null;
  const warning = error || (!active && job?.status !== "completed" && startError) || job?.lastError;
  const completed = job?.status === "completed";
  const label = starting ? "Đang khởi động…" : error ? "Kiểm tra lại" : completed ? "Đã đồng bộ"
    : active ? job.status === "waiting" ? "Đang chờ thử lại" : "Đang đồng bộ…"
    : job?.status === "failed" ? "Tiếp tục đồng bộ" : "Đồng bộ kho pháp luật";
  return (
    <section aria-labelledby="legal-backfill-title" className="flex flex-col gap-3 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1.5">
        <h4 id="legal-backfill-title" className="flex items-center gap-2 text-balance text-sm font-semibold text-on-surface">
          <BookOpen className="size-4 shrink-0 text-primary" aria-hidden="true" />Kho văn bản pháp luật dùng chung
        </h4>
        <p id="legal-backfill-status" role="status" className="text-pretty text-sm tabular-nums text-on-surface-variant">
          {job ? progressLabel(job) : error ? "Chưa có thông tin đồng bộ." : "Đang tải tiến độ…"}
        </p>
        {job && job.status !== "idle" && (
          <p className="text-pretty text-xs tabular-nums text-on-surface-variant">
            Đã xử lý {count(job.documentsFound)} · Thêm mới {count(job.documentsAdded)} · Cần rà soát {count(job.reviewRequired)} · Thiếu dữ liệu {count(job.missingOriginal)}
            {job.outsideWindow > 0 && ` · Ngoài giới hạn truy cập ${count(job.outsideWindow)}`}
          </p>
        )}
        {warning && (error || !active) && <p role="alert" className="text-pretty text-sm text-error">{warning}</p>}
      </div>
      <button type="button" aria-describedby="legal-backfill-status" className={primaryCreateButtonClass}
        disabled={starting || (!error && (!job?.configured || active || completed))} onClick={() => void start()}>
        {label}
      </button>
    </section>
  );
}
