import { useEffect, useId, useRef, useState } from "react";
import type { Quote } from "./types";
import { userMessage } from "./user-message";

type CustomerInfo = Pick<Quote, "customerName" | "customerPhone" | "customerEmail">;

export default function CustomerQuoteInfoDialog({ quote, onClose, onSave, heading = "Sửa thông tin báo giá" }: {
  heading?: string;
  quote: CustomerInfo;
  onClose: () => void;
  onSave: (info: CustomerInfo) => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [name, setName] = useState(quote.customerName);
  const [phone, setPhone] = useState(quote.customerPhone ?? "");
  const [email, setEmail] = useState(quote.customerEmail ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function close() {
    dialog.current?.close();
    onClose();
  }

  async function save() {
    if (saving || !name.trim()) return;
    setSaving(true);
    setError("");
    try {
      await onSave({
        customerName: name.trim(), customerEmail: email.trim(),
        customerPhone: phone.trim(),
      });
      close();
    } catch (cause) {
      setError(userMessage(cause, "Không lưu được thông tin khách hàng."));
      setSaving(false);
    }
  }

  return <dialog ref={dialog} className="template-dialog quote-creation-dialog" aria-labelledby={title}
    onCancel={event => saving ? event.preventDefault() : close()}>
    <div className="settings-card-heading"><h2 id={title}>{heading}</h2></div>
    <div className="quote-creation-body">
      <form id={title + "-form"} className="page-stack" onSubmit={event => { event.preventDefault(); void save(); }}>
        <div className="request-form" inert={saving}>
          <label className="col-span-full">Tên khách hàng
            <input required maxLength={250} value={name} onChange={event => setName(event.target.value)} />
          </label>
          <label>Số điện thoại
            <input type="tel" maxLength={50} value={phone} onChange={event => setPhone(event.target.value)} />
          </label>
          <label>Email
            <input type="email" maxLength={250} value={email} onChange={event => setEmail(event.target.value)} />
          </label>
        </div>
      </form>
      <div className="manual-estimate-actions">
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="button button-soft" disabled={saving} onClick={close}>Hủy</button>
          <button type="submit" form={title + "-form"} className="button button-primary" disabled={saving || !name.trim()}>
            {saving ? "Đang lưu…" : "Lưu thay đổi"}
          </button>
        </div>
      </div>
    </div>
  </dialog>;
}
