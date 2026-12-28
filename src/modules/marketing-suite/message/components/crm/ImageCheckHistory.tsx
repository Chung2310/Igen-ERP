import { useState } from "react";
import { History } from "lucide-react";
import { TablePagination } from "../../../../../components/common/TablePagination";
import { cn } from "../../../../student-management/lib/utils";
import type { ContractDraft } from "./contractImage";

const status = {
  complete: ["Đã đọc đủ", "bg-change-up/10 text-change-up"],
  partial: ["Thiếu thông tin", "bg-tertiary-container text-on-tertiary-container"],
  failed: ["Không đọc được", "bg-error-container text-on-error-container"],
  test: ["Đã tạo Lead thử", "bg-primary/10 text-change-flat"],
  saved: ["Đã lưu vào ERP", "bg-change-up/10 text-change-up"],
  saveFailed: ["Lưu thất bại", "bg-error-container text-on-error-container"],
} as const;
type Outcome = keyof typeof status;
type Entry = {
  id: string; time: number; name: string; sample: boolean; provider: string; suffix: string;
  found: string[]; outcome: Outcome;
};
const limit = 50;
const date = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const labels: Record<keyof ContractDraft, string> = {
  customer: "Họ tên", phone: "Điện thoại", provider: "Nhà mạng",
  code: "Mã hợp đồng / thuê bao", service: "Dịch vụ", address: "Địa chỉ",
};

function load(key?: string): Entry[] {
  if (!key) return [];
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(rows) ? rows.filter(row => row && typeof row.id === "string" &&
      typeof row.name === "string" && Number.isFinite(row.time) && Number.isFinite(new Date(row.time).getTime()) &&
      typeof row.provider === "string" && typeof row.suffix === "string" && Object.hasOwn(status, row.outcome) &&
      Array.isArray(row.found) && row.found.every((value: unknown) => typeof value === "string")).slice(0, limit) : [];
  } catch { return []; }
}

export function useImageChecks(storageKey?: string) {
  const [entries, setEntries] = useState(() => load(storageKey));
  const [temporary, setTemporary] = useState(!storageKey);
  function record(id: string, name: string, sample: boolean, draft: ContractDraft, outcome: Outcome) {
    const previous = storageKey && !temporary ? load(storageKey) : entries;
    const existing = previous.find(item => item.id === id);
    const key = draft.code.trim();
    const found = existing?.found ?? (Object.keys(labels) as (keyof ContractDraft)[]).filter(field => draft[field].trim());
    const entry: Entry = {
      id, time: existing?.time ?? Date.now(), name, sample, outcome, found,
      provider: draft.provider.trim().slice(0, 80), suffix: key.length > 4 ? key.slice(-4) : "",
    };
    const next = [entry, ...previous.filter(item => item.id !== id)].slice(0, limit);
    setEntries(next);
    if (storageKey) {
      try { localStorage.setItem(storageKey, JSON.stringify(next)); setTemporary(false); }
      catch { setTemporary(true); }
    }
  }
  return { entries, record, temporary };
}

export function ImageCheckHistory({ entries, temporary }: { entries: Entry[]; temporary: boolean }) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  return <section aria-label="Lịch sử kiểm tra" className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
    <div className="flex flex-wrap items-center justify-between gap-2 p-4">
      <h3 className="flex items-center gap-2 text-balance text-sm font-semibold">
        <History className="size-4 text-change-flat" aria-hidden/>Lịch sử kiểm tra
        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs tabular-nums text-change-flat">{entries.length}</span>
      </h3>
      <p className="text-pretty text-xs text-on-surface-variant">{temporary ? "Chỉ hiển thị trong phiên xem này." : "50 lần gần nhất của bạn trên trình duyệt này."}</p>
    </div>
    {!entries.length ? <p className="border-t border-outline-variant px-4 py-6 text-center text-pretty text-sm text-on-surface-variant">Chưa có lịch sử. Chọn “Kiểm tra ảnh” để bắt đầu.</p> :
      <ul className="divide-y divide-outline-variant border-t border-outline-variant">
        {entries.slice((page - 1) * size, page * size).map(item => {
          const missing = Object.entries(labels).filter(([key]) => !item.found.includes(key)).map(([, label]) => label);
          return <li key={item.id} className="grid min-w-0 gap-2 px-4 py-3 text-sm hover:bg-surface-container-low sm:grid-cols-2 lg:grid-cols-4 lg:items-center">
            <div className="min-w-0"><p className="wrap-anywhere font-medium">{item.name}</p>
              <time className="text-xs tabular-nums text-on-surface-variant" dateTime={new Date(item.time).toISOString()}>{date.format(item.time)}</time>
            </div>
            <div className="wrap-anywhere">{item.provider || "Chưa rõ nhà mạng"}{item.suffix && <span className="tabular-nums"> · ••••{item.suffix}</span>}
              <p className="text-xs text-on-surface-variant">{item.sample ? "Ảnh mẫu" : "Ảnh tải lên"}</p>
            </div>
            <div className="text-pretty tabular-nums">Đọc được {item.found.length}/6 trường
              {missing.length > 0 && <p className="text-pretty text-xs text-on-surface-variant">Thiếu {missing.join(", ").toLowerCase()}</p>}
            </div>
            <span className={cn("w-fit rounded-full px-2.5 py-1 text-xs font-medium lg:justify-self-end", status[item.outcome][1])}>{status[item.outcome][0]}</span>
          </li>;
        })}
      </ul>}
    {entries.length > 10 && <TablePagination pageSizeOptions={[10, 25, 50]} showAllOption={false} appearance="erp" currentPage={page} totalPages={Math.ceil(entries.length / size)}
      pageSize={size} totalItems={entries.length} itemLabel="lần" onPageChange={setPage} onPageSizeChange={value => { setPage(1); setSize(value); }} />}
  </section>;
}
