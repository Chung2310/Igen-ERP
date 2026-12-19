import { useEffect, useId, useRef, useState } from "react";
import type { Quote } from "./types";
import { listCustomerQuoteTemplates, type CustomerQuoteTemplate } from "./customer-quote-templates";
import MoneyInput from "./MoneyInput";
import ThemedSelect from "./ThemedSelect";
import { api, hasQuotationCapability, quotationClientUser, formatMoney } from "./api";
import Icon from "./QuotationIcon";
import { userMessage } from "./user-message";

type CustomerInfo = Pick<Quote, "customerName" | "customerPhone" | "customerEmail">;

export function CloneQuoteButton({ quote, disabled, onCloned }: {
  quote: Quote;
  disabled: boolean;
  onCloned?: (copy: Quote, warning?: string) => void;
}) {
  const [key, setKey] = useState("");
  if (!onCloned || !hasQuotationCapability("quotation:manage")) return null;
  const customer = quote.kind === "customer";
  return <>
    <button type="button" className="button button-soft" aria-haspopup="dialog"
      disabled={disabled || (!quote.lines.length && !quote.missingProducts?.length)}
      onClick={() => setKey(crypto.randomUUID())}>
      <Icon name="copy" size={15} />Nhân bản
    </button>
    {key && <CloneDialog quote={quote} token={key} customer={customer} onCloned={onCloned} close={() => setKey("")} />}
  </>;
}

interface CloneReview {
  version: string;
  canReadPrices: boolean;
  templateMissing: boolean;
  changes: Array<{ index: number; name: string; oldPrice: number; price: number | null; currency: string }>;
}

function CloneDialog({ quote, token, customer, onCloned, close }: {
  quote: Quote; token: string; customer: boolean; onCloned: (copy: Quote, warning?: string) => void; close: () => void;
}) {
  const [review, setReview] = useState<CloneReview>();
  const [failure, setFailure] = useState("");
  const [copyNotes, setCopyNotes] = useState(false);
  const [shipping, setShipping] = useState("");
  const hasOldFee = !customer && (quote.shippingFee ?? 0) > 0;
  const [useCurrentPrices, setUseCurrentPrices] = useState(false);
  const [templates, setTemplates] = useState<CustomerQuoteTemplate[]>([]);
  const [templateId, setTemplateId] = useState("");
  const notes = quote.lines.filter(line => line.attributes?.["Ghi chú"]);
  useEffect(() => {
    let active = true;
    void (async () => {
      const data = await api<{ quote: Quote; cloneReview: CloneReview }>(`/api/quotes/${quote._id}?clonePreview=1`);
      if (!data.cloneReview || data.quote.updatedAt !== quote.updatedAt) throw new Error("Chứng từ đã thay đổi. Hãy tải lại trang.");
      const options = customer && data.cloneReview.templateMissing ? await listCustomerQuoteTemplates() : null;
      if (!active) return;
      if (options) setTemplates(options.templates);
      setReview(data.cloneReview);
    })().catch(error => { if (active) setFailure(userMessage(error, "Không kiểm tra được chứng từ gốc. Hãy mở lại để thử lại.")); });
    return () => { active = false; };
  }, [quote._id, quote.updatedAt, customer]);

  return <CustomerQuoteInfoDialog
      heading={`Nhân bản ${customer ? "báo giá" : "dự toán"} ${quote.quoteNumber}`}
      description={`Giữ danh sách sản phẩm${customer ? "" : ", số lượng"}, đơn giá gốc. Nhập tên khách mới để tạo bản sao. Bản gốc của ${quote.customerName} vẫn được giữ nguyên.`}
      submitLabel="Tạo bản sao"
      quote={{ customerName: "", customerEmail: "", customerPhone: "" }}
      onClose={close}
      blocked={!review || (hasOldFee && (!shipping || !Number.isFinite(Number(shipping)))) || (customer && review.templateMissing && !templateId)}
      options={<div className="col-span-full grid gap-2 text-sm text-on-surface-variant">
        {failure ? <p role="alert" className="text-error">{failure}</p> : !review && <p role="status">Đang kiểm tra giá và mẫu file…</p>}
        {review?.templateMissing && (customer ? templates.length ?
          <ThemedSelect label="Mẫu gốc không khả dụng. Chọn mẫu báo giá thay thế" value={templateId} onChange={setTemplateId}
            options={[{ value: "", label: "Chọn mẫu file" }, ...templates.map(t => ({ value: t.id, label: t.name || t.originalFilename }))]} />
          : <p role="alert">Hãy tải lên mẫu báo giá trước khi nhân bản.</p>
          : <p>Mẫu gốc không khả dụng. Dự toán sẽ dùng mẫu Excel mặc định.</p>)}
        {hasOldFee && <div className="grid gap-1">
          <label>Phí vận chuyển cho khách mới
            <MoneyInput required value={shipping} onChange={setShipping} currency={quote.currency} placeholder="Nhập 0 nếu miễn phí" />
          </label>
          <button type="button" className="text-button justify-self-start" onClick={() => setShipping(String(quote.shippingFee))}>
            Giữ phí cũ {formatMoney(quote.shippingFee!, quote.currency)}
          </button>
        </div>}
        {review?.canReadPrices === false && <p role="status">Bạn chưa có quyền xem bảng giá. Bản sao sẽ giữ đơn giá gốc.</p>}
        {review?.canReadPrices !== false && !!review?.changes.length && <>
          <strong>Đối chiếu với bảng giá hiện hành</strong>
          <ul className="tabular-nums">{review.changes.map(item => <li key={item.index}>
            {item.name} · {formatMoney(item.oldPrice, item.currency)} → {item.price == null ? "Không có giá phù hợp, giữ giá gốc" : formatMoney(item.price, item.currency)}
          </li>)}</ul>
          {review.changes.some(item => item.price != null) && <label className="flex items-center gap-2">
            <input type="checkbox" checked={useCurrentPrices} onChange={event => setUseCurrentPrices(event.target.checked)} />
            Cập nhật các đơn giá khớp bảng giá
          </label>}
        </>}
        {!!notes.length && <>
          <details><summary>Kiểm tra ghi chú của khách cũ ({notes.length})</summary>
            {notes.map((line, i) => <p key={i} className="break-words">{line.name} · {line.attributes["Ghi chú"]}</p>)}
          </details>
          <label className="flex items-center gap-2"><input type="checkbox" checked={copyNotes} onChange={event => setCopyNotes(event.target.checked)} />Giữ ghi chú sản phẩm của khách cũ</label>
        </>}
      </div>}
      onSave={async info => {
        const path = customer ? "customer-quotes" : "quotes";
        const payload = { ...info, priceVersion: review?.version, ...(templateId && { templateId }),
          ...(hasOldFee && { shippingFee: Number(shipping) }), ...(useCurrentPrices && { useCurrentPrices }), ...(copyNotes && { copyNotes }) };
        // Remember only a digest and retry token across a lost response or page reload.
        let storageKey = "", idempotencyKey = token;
        try {
          const bytes = new TextEncoder().encode(JSON.stringify([quotationClientUser().id, quote._id, quote.updatedAt, payload]));
          storageKey = "quotation-copy-" + Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join("-");
          const previous = JSON.parse(sessionStorage.getItem(storageKey) || "null");
          if (previous?.expires > Date.now()) idempotencyKey = previous.key;
          else idempotencyKey = crypto.randomUUID();
          sessionStorage.setItem(storageKey, JSON.stringify({ key: idempotencyKey, expires: Date.now() + 30 * 60_000 }));
        } catch { /* The dialog token still protects retries without storage. */ }
        const result = await api<{ quote: Quote; exportWarning?: string }>(`/api/${path}/${quote._id}/clone`, {
          method: "POST", headers: { "If-Unmodified-Since": quote.updatedAt },
          body: JSON.stringify({ ...payload, idempotencyKey }),
        });
        try { if (storageKey) sessionStorage.removeItem(storageKey); } catch { /* Storage is optional. */ }
        onCloned(result.quote, result.exportWarning);
      }} />;
}

export default function CustomerQuoteInfoDialog({ quote, onClose, onSave, heading = "Sửa thông tin báo giá", description, options, blocked, submitLabel = "Lưu thay đổi" }: {
  options?: React.ReactNode;
  blocked?: boolean;
  description?: string;
  submitLabel?: string;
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
    if (saving || blocked || !name.trim()) return;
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
    <div className="settings-card-heading"><h2 className="text-balance" id={title}>{heading}</h2></div>
    <div className="quote-creation-body">
      <form id={title + "-form"} className="page-stack" onSubmit={event => { event.preventDefault(); void save(); }}>
        {description && <p className="text-pretty text-sm text-on-surface-variant">{description}</p>}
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
          {options}
        </div>
      </form>
      <div className="manual-estimate-actions">
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="button button-soft" disabled={saving} onClick={close}>Hủy</button>
          <button type="submit" form={title + "-form"} className="button button-primary" disabled={saving || blocked || !name.trim()}>
            {saving ? "Đang lưu…" : submitLabel}
          </button>
        </div>
      </div>
    </div>
  </dialog>;
}
