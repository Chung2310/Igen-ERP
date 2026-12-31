import { useContext, useState, type FormEvent } from "react";
import { ErpInput, ErpSubmitButton } from "../student-management/components/Erp/ErpUI";
import { PartnerScope } from "../student-management/pages/Partners/partnerScope";

export function LegalReferralForm({ partnerId, onSaved }: { partnerId: string; onSaved: () => void }) {
  const { request } = useContext(PartnerScope);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setSaving(true);
    setError("");
    try {
      await request(`/partners/${partnerId}/referrals`, { method: "POST", body: JSON.stringify(data) });
      onSaved();
    } catch {
      setError("Chưa lưu được lượt giới thiệu. Vui lòng kiểm tra thông tin và thử lại.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <form onSubmit={submit} aria-label="Ghi nhận khách hàng giới thiệu" className="grid gap-3 p-4 text-sm text-on-surface sm:grid-cols-2">
      <label>Họ tên khách hàng *<ErpInput name="fullName" required maxLength={200} pattern=".*\S.*" /></label>
      <label>Số điện thoại<ErpInput name="phone" type="tel" maxLength={30} /></label>
      <label>Giá trị dịch vụ (VND) *<ErpInput name="fee" type="number" required min={0} step={1} max={Number.MAX_SAFE_INTEGER} /></label>
      <label>Ngày giới thiệu *<ErpInput name="registrationDate" type="date" required
        defaultValue={new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" })} /></label>
      {error && <p role="alert" className="sm:col-span-2">{error}</p>}
      <ErpSubmitButton type="submit" disabled={saving}>{saving ? "Đang lưu…" : "Ghi nhận giới thiệu"}</ErpSubmitButton>
    </form>
  );
}
