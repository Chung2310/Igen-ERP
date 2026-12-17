import { useEffect, useId, useRef, useState } from "react";
import ManualEstimateProducts, { validQuantity, type ManualProduct } from "./ManualEstimateProducts";
import MoneyInput from "./MoneyInput";
import ThemedSelect from "./ThemedSelect";
import { userMessage } from "./user-message";
import type { QuoteLine } from "./types";

export type EstimateLine = QuoteLine & {
  catalogUpdatedAt?: string;
  product?: Partial<Pick<QuoteLine, "name" | "description" | "unit" | "unitPrice"> & { note: string }>;
};

export default function EstimateProductDialog({ line, lines, currency, onApply, onClose, supplemental, saveCustomerProduct }: {
  supplemental?: {
    units: string[];
    add: (fields: { name: string; description: string; unit: string; quantity: string; unitPrice: string }) => void;
  };
  line: EstimateLine | null;
  lines: EstimateLine[];
  currency: string;
  onClose: () => void;
} & ({ saveCustomerProduct: (change: { fields: NonNullable<EstimateLine["product"]> } | { additions: { catalogItemId: string; catalogUpdatedAt?: string; note: string }[] }) => Promise<void>; onApply?: never }
  | { saveCustomerProduct?: never; onApply: (lines: EstimateLine[]) => void })) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<ManualProduct[]>([]);
  const [name, setName] = useState(line?.name ?? "");
  const [description, setDescription] = useState(line?.description ?? "");
  const [unit, setUnit] = useState(line?.unit ?? supplemental?.units[0] ?? "");
  const [quantity, setQuantity] = useState(String(line?.quantity ?? 1));
  const [price, setPrice] = useState(line?.priceUnavailable ? "" : String(line?.unitPrice ?? ""));
  const [note, setNote] = useState(line?.attributes?.["Ghi chú"] ?? "");
  const editingFields = Boolean(line || supplemental);
  const valid = editingFields ? name.trim() && unit.trim() && (saveCustomerProduct || validQuantity(quantity)) && price && Number(price) >= 0 && Number(price) <= 1e12
    : rows.length && rows.every(row => validQuantity(row.quantity));

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function close() {
    dialog.current?.close();
    onClose();
  }

  async function apply() {
    if (!valid || saving) return;
    const fields = { name: name.trim(), description: description.trim(), unit: unit.trim(), unitPrice: Number(price) };
    if (saveCustomerProduct) {
      setSaving(true);
      setError("");
      try {
        await saveCustomerProduct(line ? { fields: { ...fields, note: note.trim() } } : {
          additions: rows.map(({ item, note }) => ({
            catalogItemId: item._id, catalogUpdatedAt: item.updatedAt || item.createdAt, note: note.trim(),
          })),
        });
        close();
      } catch (cause) {
        setError(userMessage(cause, "Không lưu được sản phẩm."));
        setSaving(false);
      }
      return;
    }
    if (supplemental) {
      supplemental.add({ name: name.trim(), description: description.trim(), unit, quantity, unitPrice: price });
    } else if (line) {
      const attributes = { ...line.attributes };
      if (note.trim()) attributes["Ghi chú"] = note.trim();
      else delete attributes["Ghi chú"];
      const edited = { ...line, ...fields, quantity: Number(quantity), attributes, priceUnavailable: false,
        product: { ...fields, note: note.trim() } };
      onApply(lines.map(current => current === line ? edited : current));
    } else {
      const additions = rows.map(({ item, quantity, note }): EstimateLine => ({
        catalogItemId: item._id, source: "catalog", sku: item.sku, name: item.name, description: item.description,
        unit: item.unit, quantity: Number(quantity), unitPrice: item.price, currency: item.currency,
        lineTotal: Number(quantity) * item.price, catalogAttributes: item.attributes,
        catalogUpdatedAt: item.updatedAt || item.createdAt,
        attributes: note.trim() ? { "Ghi chú": note.trim() } : {},
        ...(note.trim() ? { product: { note: note.trim() } } : {}),
      }));
      onApply([...lines, ...additions]);
    }
    close();
  }

  return <dialog ref={dialog} className="template-dialog quote-creation-dialog" aria-labelledby={title} onCancel={event => saving ? event.preventDefault() : close()}>
    <div className="settings-card-heading"><h2 id={title} className="text-balance">{saveCustomerProduct ? (line ? "Sửa sản phẩm trong báo giá" : "Thêm sản phẩm vào báo giá") : supplemental ? "Thêm sản phẩm ngoài bảng giá" : line ? "Sửa sản phẩm trong dự toán" : "Thêm sản phẩm từ bảng giá"}</h2></div>
    <div className="quote-creation-body">
      <form className="page-stack" onSubmit={event => { event.preventDefault(); apply(); }} id={title + "-form"}>
        <div className="request-form" inert={saving} data-product-editor={editingFields ? "edit" : "add"} data-customer-product={saveCustomerProduct ? "true" : undefined}>
          {editingFields ? <>
            <label className="estimate-field-wide">Tên sản phẩm<textarea required rows={2} maxLength={250} value={name} onChange={event => setName(event.target.value.replace(/\n/g, " "))} /></label>
            {supplemental ? <div className="request-field">
              <label htmlFor={title + "-unit"}>Đơn vị tính</label>
              <ThemedSelect id={title + "-unit"} label="Đơn vị tính" value={unit} onChange={setUnit}
                options={supplemental.units.map(value => ({ value, label: value }))} />
            </div> : <label>Đơn vị tính<input required maxLength={50} value={unit} onChange={event => setUnit(event.target.value)} /></label>}
            {!saveCustomerProduct && <label>Số lượng<input type="number" required step="any" min="0" max={1e6} value={quantity} onChange={event => setQuantity(event.target.value)} /></label>}
            <label>Đơn giá ({currency})<MoneyInput required currency={currency} value={price} onChange={setPrice} /></label>
            <label className="estimate-field-wide">Quy cách<textarea rows={4} maxLength={2000} value={description} onChange={event => setDescription(event.target.value)} /></label>
            {line && <label className="estimate-field-wide">Ghi chú<textarea rows={3} maxLength={500} value={note} onChange={event => setNote(event.target.value)} /></label>}
            {saveCustomerProduct ? !valid && <p role="alert" className="col-span-full text-sm text-error">Nhập tên, đơn vị và đơn giá từ 0 đến 1.000.000.000.000.</p> : supplemental && (!name || !price)
              ? <p className="col-span-full text-sm text-on-surface-variant">Nhập tên sản phẩm và đơn giá để thêm vào dự toán.</p>
              : !valid && <p role="alert" className="col-span-full text-sm text-error">Nhập tên, đơn vị, số lượng lớn hơn 0 đến 1.000.000 và đơn giá từ 0 đến 1.000.000.000.000.</p>}
          </> : <ManualEstimateProducts customerQuote={Boolean(saveCustomerProduct)} rows={rows} onChange={setRows} disabled={false} exclude={lines.map(row => row.catalogItemId)} currency={currency} />}
        </div>
      </form>
      <div className="manual-estimate-actions">
        {error && <p role="alert" className="text-sm text-error">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="button button-soft" disabled={saving} onClick={close}>Hủy</button>
          <button type="submit" form={title + "-form"} className="button button-primary" disabled={saving || !valid}>{saving ? "Đang lưu…" : saveCustomerProduct && line ? "Lưu thay đổi" : supplemental ? "Thêm vào dự toán" : line ? "Áp dụng" : `Thêm (${rows.length})`}</button>
        </div>
      </div>
    </div>
  </dialog>;
}
