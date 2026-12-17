import { useEffect, useId, useRef, useState } from "react";
import Icon from "./QuotationIcon";

export default function ProductDetails({ name, sku, description, catalogAttributes, attributes, evidence, onUpdate, pricing }: {
  pricing?: { unit: string; price: string };
  name: string;
  sku?: string;
  description?: string;
  catalogAttributes?: Record<string, string>;
  attributes?: Record<string, string>;
  evidence?: string;
  onUpdate?: (description: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open || !dialog.current) return;
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, [open]);
  function closeDetails() {
    dialog.current?.close();
    setOpen(false);
  }

  return <>
    <button type="button" className="button button-soft button-compact" aria-haspopup="dialog"
      aria-label={`Chi tiết ${name} ${sku ?? ""}`.trim()} onClick={() => { setValue(description ?? ""); setOpen(true); }}>
      <Icon name="eye" size={15} />Chi tiết
    </button>
    {open && <dialog ref={dialog} aria-labelledby={title} className="template-dialog quote-creation-dialog text-left" onCancel={event => {
      event.preventDefault();
      event.stopPropagation();
      closeDetails();
    }}>
      <div className="settings-card-heading"><h2 id={title}>Chi tiết sản phẩm</h2></div>
      <div className="quote-creation-body">
        <div className="page-stack break-words whitespace-normal text-sm text-on-surface">
          <div className="quote-item-title-row">
            <strong className="quote-item-name">{name}</strong>
            {sku && <span className="quote-item-sku">{sku}</span>}
          </div>
          {pricing && <dl className="grid grid-cols-2 gap-4">
            <div><dt className="text-on-surface-variant">Đơn vị tính</dt><dd className="font-semibold">{pricing.unit || "—"}</dd></div>
            <div><dt className="text-on-surface-variant">Đơn giá</dt><dd className="font-semibold tabular-nums">{pricing.price}</dd></div>
          </dl>}
          {onUpdate ? <div className="quote-supplement-field">
            <label htmlFor={title + "-description"}>Quy cách</label>
            <textarea id={title + "-description"} rows={6} maxLength={2000} value={value} onChange={event => setValue(event.target.value)} />
          </div> : (description?.trim() || !Object.keys(catalogAttributes ?? {}).length) && <div>
            <h3 className="font-semibold">Quy cách</h3>
            <p className="whitespace-pre-wrap text-pretty">{description?.trim() || "Chưa có thông tin quy cách."}</p>
          </div>}
          {([["Thông số sản phẩm", catalogAttributes], ["Yêu cầu và ghi chú", attributes]] as const).map(([heading, fields]) =>
            fields && Object.keys(fields).length > 0 && <section key={heading}>
              <h3 className="font-semibold">{heading}</h3>
              <dl className="divide-y divide-outline-variant">
                {Object.entries(fields).map(([key, text]) => <div key={key} className="grid gap-1 py-2 sm:grid-cols-3">
                  <dt className="text-on-surface-variant">{key}</dt>
                  <dd className="whitespace-pre-wrap sm:col-span-2">{text}</dd>
                </div>)}
              </dl>
            </section>)}
          {evidence && <p className="whitespace-pre-wrap text-pretty text-on-surface-variant">{evidence}</p>}
        </div>
        <div className="manual-estimate-actions">
          <div className="flex justify-end gap-2">
            <button type="button" className="button button-soft" onClick={closeDetails}>{onUpdate ? "Hủy" : "Đóng"}</button>
            {onUpdate && <button type="button" className="button button-primary" onClick={() => { onUpdate(value); closeDetails(); }}>Áp dụng</button>}
          </div>
        </div>
      </div>
    </dialog>}
  </>;
}
