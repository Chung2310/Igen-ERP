import { History, Search } from "lucide-react";
import { useState } from "react";
import { HrEmptyIllustration } from "../../../components/hr/HrEmptyIllustration";
import { ErpRefreshButton } from "../../../components/common/ErpRefreshButton";
import { formatAssistantTemporalValue } from "../../../shared/assistant-date";
import type { Broadcast, LegacyBroadcast } from "../api/broadcast.api";
import { notificationFieldClass } from "./NotificationForm";

const labels = { queued: "Chờ gửi", sending: "Đang gửi", sent: "Đã gửi", failed: "Gửi lỗi", skipped: "Bỏ qua" };
export function NotificationHistory({ history, legacy, loading, error, onRefresh }: { history: Broadcast[]; legacy: LegacyBroadcast[]; loading: boolean; error: string; onRefresh(): void }) {
  const [search, setSearch] = useState("");
  const match = (item: { title: string; content: string }) => `${item.title} ${item.content}`.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi"));
  const visible = history.filter(match);
  const old = legacy.filter(match);
  return <section className="flex min-h-96 min-w-0 flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest shadow-sm" aria-busy={loading}>
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-4 py-3"><div className="flex items-center gap-2"><span className="rounded-lg bg-primary/10 p-2 text-primary"><History className="size-4" aria-hidden="true" /></span><h3 className="text-balance text-sm font-medium text-on-surface">Lịch sử thông báo</h3></div>{error && <ErpRefreshButton onClick={onRefresh} disabled={loading}>Thử lại</ErpRefreshButton>}</header>
    <div className="flex flex-1 flex-col gap-3 p-4">
      {(history.length > 0 || legacy.length > 0) && <label className="flex items-center gap-2"><Search className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" /><input className={notificationFieldClass} aria-label="Tìm thông báo" value={search} onChange={event => setSearch(event.target.value)} placeholder="Tìm thông báo..." /></label>}
      {error && <p role="alert" className="text-pretty text-sm">{error}</p>}
      {loading ? <div className="flex flex-1 items-center justify-center"><p role="status" className="text-sm text-on-surface-variant">Đang tải lịch sử…</p></div> : !visible.length && !old.length && !error ? <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center"><HrEmptyIllustration kind={search ? "search" : "notification"} /><p className="text-pretty text-sm text-on-surface">{search ? "Không tìm thấy thông báo phù hợp." : "Chưa có thông báo nào"}</p><p className="max-w-xs text-pretty text-xs text-on-surface-variant">{search ? "Thử tìm với từ khóa khác." : "Soạn thông báo và xem trước người nhận để bắt đầu."}</p></div> : visible.map(job => <details key={job._id} className="rounded-lg border border-outline-variant p-3 text-sm">
        <summary className="cursor-pointer break-words focus-visible:outline-2 focus-visible:outline-primary"><span className="font-medium">{job.title}</span><span className="mt-1 block text-xs tabular-nums text-on-surface-variant">{formatAssistantTemporalValue(job.createdAt)} · {job.status === "queued" ? "Đang chờ gửi" : job.status === "sending" ? "Đang gửi" : job.status === "interrupted" ? "Bị gián đoạn — cần kiểm tra" : "Đã xử lý"}</span><span className="mt-2 block text-xs tabular-nums">{job.recipients.filter(person => person.status === "sent").length} đã gửi · {job.recipients.filter(person => person.status === "failed").length} lỗi · {job.recipients.filter(person => person.status === "skipped").length} bỏ qua</span></summary>
        <p className="mt-3 whitespace-pre-wrap text-pretty text-on-surface-variant">{job.content}</p><ul className="mt-3 space-y-2">{job.recipients.map((person, index) => <li key={index} className="break-words border-t border-outline-variant pt-2"><span>{person.name} — {person.email || "Thiếu email"}</span><span className="block text-xs text-on-surface-variant">{labels[person.status]}{person.error ? `: ${person.error}` : ""}</span></li>)}</ul>
      </details>)}
      {old.length > 0 && <details className="rounded-lg border border-outline-variant p-3 text-sm"><summary className="cursor-pointer focus-visible:outline-2 focus-visible:outline-primary">Lịch sử trước khi chuyển ({old.length})</summary><p className="mt-3 text-pretty text-xs text-on-surface-variant">Bản ghi cũ không có kết quả từng người nên chưa thể xác nhận đã gửi thực tế.</p><ul className="mt-3 space-y-3">{old.map(item => <li key={item._id} className="break-words border-t border-outline-variant pt-2"><p className="font-medium">{item.title}</p><p className="text-xs tabular-nums">{formatAssistantTemporalValue(item.createdAt)} · {item.recipientCount} hồ sơ</p><p className="whitespace-pre-wrap text-pretty">{item.content}</p></li>)}</ul></details>}
      {history.length > 0 && <details className="mt-auto pt-2 text-xs text-on-surface-variant"><summary className="cursor-pointer focus-visible:outline-2 focus-visible:outline-primary">Ý nghĩa trạng thái gửi</summary><p className="mt-2 text-pretty">“Đã gửi” nghĩa là máy chủ email đã tiếp nhận thư, chưa xác nhận người nhận đã đọc. Kiểm tra hộp thư trước khi gửi lại các thư có kết quả chưa rõ.</p></details>}
    </div>
  </section>;
}
