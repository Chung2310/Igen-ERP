import { useState, type ReactNode } from "react";
import {
  ArrowDownLeft, ArrowRightLeft, ArrowUpRight, ChartNoAxesCombined, Check, CircleCheck,
  CircleX, Clock3, Download, FileCheck2, Landmark, LockKeyhole, ReceiptText, Search, Link2, X,
} from "lucide-react";
import { HrStatusBadge } from "../../../components/hr/HrStatusBadge";
import { cn } from "../../student-management/lib/utils";
import { Table } from "./FinancialReportsPage";

const sections = [
  ["accounts", "Quỹ & tài khoản", Landmark],
  ["vouchers", "Phiếu thu / chi", ReceiptText],
  ["sources", "Giao dịch nguồn", Link2],
  ["forecast", "Dự báo", ChartNoAxesCombined],
  ["reconcile", "Đối soát", FileCheck2],
  ["periods", "Chốt sổ quỹ", LockKeyhole],
] as const;

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export function TreasuryMenu({ section, onSelect, complete, pending }: {
  section: string; onSelect: (id: string) => void; complete: boolean; pending: number;
}) {
  return (
    <div role="group" aria-label="Chức năng sổ quỹ"
      className="grid grid-cols-2 gap-1 rounded-lg border border-outline-variant bg-surface-container-lowest p-1 sm:grid-cols-3 xl:flex xl:flex-wrap">
      {sections.map(([id, label, Icon]) => {
        if (id === "reconcile" && !complete) return null;
        const active = section === id;
        const count = id === "vouchers" && pending > 0;
        return (
          <button key={id} type="button" aria-pressed={active} onClick={() => onSelect(id)}
            title={count ? pending + " phiếu chờ duyệt" : undefined}
            className={cn("flex min-h-11 items-center justify-center gap-1.5 rounded-md border-b-2 px-2 text-sm font-medium xl:flex-1", focus,
              active ? "border-primary bg-primary-container font-semibold text-on-primary-container" :
                "border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface")}>
            <Icon aria-hidden className={cn("size-4 shrink-0", active && "text-primary")} />
            {label}
            {count && <span aria-hidden className="rounded-full bg-tertiary-container px-2 py-0.5 text-xs font-semibold tabular-nums text-on-tertiary-container">{pending}</span>}
          </button>
        );
      })}
    </div>
  );
}

const states = {
  pending: ["Chờ duyệt", Clock3, "warning", "bg-tertiary-container text-on-tertiary-container"],
  posted: ["Đã ghi sổ", CircleCheck, "success", "bg-change-up/10 text-change-up"],
  rejected: ["Từ chối", CircleX, "danger", "bg-error-container text-on-error-container"],
} as const;
const kinds = {
  receipt: ["Thu", ArrowDownLeft, "text-change-up", "+"],
  payment: ["Chi", ArrowUpRight, "text-change-down", "−"],
  transfer: ["Chuyển quỹ", ArrowRightLeft, "text-change-flat", ""],
} as const;
export type Voucher = {
  _id: string; key: string; version: number; status: keyof typeof states; kind: keyof typeof kinds;
  description: string; accountId: string; destinationAccountId?: string; amount: number; occurredOn: string;
  reference?: string; createdBy: string; approvedBy?: string; approvedAt?: string;
  sourceType?: string; sourceId?: string; rejectionReason?: string;
};

type VoucherProps = {
  vouchers: Voucher[];
  accounts: { _id: string; name: string }[];
  onDecide?: (voucher: Voucher, action: "approve" | "reject") => void;
  onExport?: (rows: Voucher[]) => void;
};

export function VoucherTable({ vouchers, accounts, onDecide, onExport }: VoucherProps) {
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const names = new Map(accounts.map(a => [a._id, a.name]));
  const needle = query.trim().toLocaleLowerCase("vi");
  const rows = vouchers.filter(v => (status === "all" || v.status === status) &&
    [v.description, v.reference, v.key, names.get(v.accountId), names.get(v.destinationAccountId || "")]
      .some(text => text?.toLocaleLowerCase("vi").includes(needle)));
  const actionClass = cn("inline-flex min-h-9 items-center justify-center gap-1 rounded-md border px-3 text-sm font-semibold whitespace-nowrap", focus);

  function cells(v: Voucher): ReactNode[] {
    const [label, Icon, color, sign] = kinds[v.kind];
    const [state, StatusIcon, tone, badge] = states[v.status];
    const account = names.get(v.accountId) || "—";
    return [
      <div className="space-y-1">
        <span className={cn("inline-flex items-center gap-1 whitespace-nowrap font-semibold", color)}>
          <Icon aria-hidden className="size-4" />{label}
        </span>
        <time className="block text-xs tabular-nums text-on-surface-variant" dateTime={v.occurredOn}>{v.occurredOn.split("-").reverse().join("/")}</time>
      </div>,
      <div className="space-y-1 wrap-anywhere">
        <div className="font-medium">{v.description}</div>
        <p className="text-pretty text-xs text-on-surface-variant">{account}{v.destinationAccountId && " → " + (names.get(v.destinationAccountId) || "—")}{v.reference && " · " + v.reference}</p>
        <details className="text-xs text-on-surface-variant">
          <summary className={cn("w-fit cursor-pointer hover:underline", focus)}>Lịch sử & nguồn</summary>
          <p>Mã phiếu: {v.key}</p>
          <p>Người lập: {v.createdBy} · Người duyệt: {v.approvedBy || "—"}</p>
          <p>{v.approvedAt} {v.sourceType} {v.sourceId} {v.rejectionReason}</p>
        </details>
      </div>,
      <span className={cn("whitespace-nowrap font-semibold tabular-nums", color)}>{sign}{v.amount.toLocaleString("vi-VN")} ₫</span>,
      <HrStatusBadge tone={tone} className={cn("whitespace-nowrap py-1 text-xs normal-case", badge)}>
        <span className="flex items-center gap-1"><StatusIcon aria-hidden className="size-3.5" />{state}</span>
      </HrStatusBadge>,
      ...(onDecide ? [v.status === "pending" &&
        <div className="flex flex-wrap gap-2" role="group" aria-label={v.description}>
          <button type="button" className={cn(actionClass, "border-primary bg-primary-container text-on-primary-container hover:border-on-primary-container")}
            onClick={() => onDecide(v, "approve")}><Check aria-hidden className="size-4" />Duyệt</button>
          <button type="button" className={cn(actionClass, "border-outline-variant text-change-down hover:bg-error-container hover:text-on-error-container")}
            onClick={() => onDecide(v, "reject")}><X aria-hidden className="size-4" />Từ chối</button>
        </div>] : []),
    ];
  }

  return (
    <section aria-label="Danh sách phiếu thu và chi" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="finance-page-title mr-auto">Phiếu thu / chi <span className="text-sm tabular-nums text-on-surface-variant" role="status">({rows.length})</span></h2>
        <label className="relative w-full sm:w-auto">
          <Search aria-hidden className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" />
          <input type="search" aria-label="Tìm phiếu" placeholder="Tìm nội dung, mã phiếu, quỹ" value={query}
            onChange={e => setQuery(e.target.value)} className="w-full rounded-md border pl-9 pr-2 text-sm sm:w-64" />
        </label>
        <select aria-label="Trạng thái phiếu" className="finance-select" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="all">Tất cả trạng thái</option>
          {Object.entries(states).map(([value, [label]]) => <option key={value} value={value}>{label} ({vouchers.filter(v => v.status === value).length})</option>)}
        </select>
        {onExport && <button type="button" disabled={!rows.length} onClick={() => onExport(rows)}
          className={cn(actionClass, "border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low disabled:opacity-50")}>
          <Download aria-hidden className="size-4" />Xuất CSV
        </button>}
      </div>
      <div className="finance-vouchers">
        <Table headers={["Loại / Ngày", "Nội dung / Quỹ", "Số tiền", "Trạng thái", ...(onDecide ? ["Thao tác"] : [])]} rows={rows.map(cells)} />
      </div>
    </section>
  );
}
