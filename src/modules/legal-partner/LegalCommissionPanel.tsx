import { useContext, useId, useState, type FormEvent } from "react";
import { ErpCard, ErpInput, ErpPrimaryButton, ErpSubmitButton } from "../student-management/components/Erp/ErpUI";
import { PartnerScope } from "../student-management/pages/Partners/partnerScope";
import { formatVND } from "../student-management/lib/utils";
import type { Partner } from "../student-management/types";

type Props = {
  partnerId: string;
  entries: Partner["manualCommissions"];
  canCreate: boolean;
  onSaved: () => void;
};

export function LegalCommissionPanel({ partnerId, entries = [], canCreate, onSaved }: Props) {
  const { request } = useContext(PartnerScope);
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [key, setKey] = useState("");
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setSaving(true);
    setError("");
    try {
      const token = key || crypto.randomUUID();
      setKey(token);
      await request(`/partners/${partnerId}/commissions`, {
        method: "POST", body: JSON.stringify({ ...data, amount: Number(data.amount), key: token }),
      });
      setOpen(false);
      setKey("");
      onSaved();
    } catch (err) {
      setError(err instanceof Error && err.message || "Chưa lưu được hoa hồng. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  }

  if (!canCreate && !entries.length) return null;
  return (
    <ErpCard className="space-y-3 p-4 text-sm text-on-surface">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">Hoa hồng nhập trực tiếp ({entries.length})</h4>
        {canCreate && <ErpPrimaryButton type="button" aria-expanded={open} aria-controls={formId}
          disabled={saving} onClick={() => setOpen(!open)}>
          {open ? "Đóng biểu mẫu" : "Tạo hoa hồng"}
        </ErpPrimaryButton>}
      </div>
      {canCreate && <div id={formId} hidden={!open}>
        <form onSubmit={submit} aria-label="Tạo hoa hồng" className="grid gap-3 sm:grid-cols-2">
          <p className="sm:col-span-2">Khoản này cộng vào công nợ đối tác. Để thanh toán, hãy lập phiếu chi và chờ duyệt.</p>
          <label>Số tiền (VNĐ) *<ErpInput name="amount" type="number" min={1} step={1} required disabled={saving}
            max={Number.MAX_SAFE_INTEGER} /></label>
          <label>Ngày ghi nhận *<ErpInput name="date" type="date" defaultValue={today} max={today} required disabled={saving} /></label>
          <label className="sm:col-span-2">Lý do *<ErpInput name="note" required maxLength={500} pattern=".*\S.*" disabled={saving} /></label>
          {error && <p role="alert" className="sm:col-span-2">{error}</p>}
          <ErpSubmitButton type="submit" disabled={saving}>{saving ? "Đang lưu…" : "Lưu hoa hồng"}</ErpSubmitButton>
        </form>
      </div>}
      {entries.length > 0 && <ul className="max-h-48 divide-y divide-outline overflow-auto" aria-label="Lịch sử hoa hồng nhập trực tiếp">
        {entries.slice().reverse().map((item, index) => (
          <li key={entries.length - index} className="flex flex-wrap items-baseline gap-2 py-2">
            <time dateTime={item.date}>{item.date.split("-").reverse().join("/")}</time>
            <span className="min-w-0 flex-1 break-words">{item.note}</span>
            <strong className="tabular-nums">{formatVND(String(item.amount))}</strong>
          </li>
        ))}
      </ul>}
    </ErpCard>
  );
}
