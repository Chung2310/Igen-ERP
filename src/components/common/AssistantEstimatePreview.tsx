import { useId, useRef, useState, type FormEvent } from "react";
import type { EstimatePreviewLine, EstimateRevision } from "../../shared/assistant-workflow";
import { buttonClass, inputClass } from "./AssistantMissingInfoForm";

const secondary = "min-h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-sm font-medium hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40";
const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 6 });
const amount = (price: number, quantity: number) => Math.round((price * quantity + Number.EPSILON) * 100) / 100;
type Draft = {
  key: number;
  position?: number;
  external: boolean;
  name: string;
  unit: string;
  quantity: string;
  price: string;
  note: string;
};

export function AssistantEstimatePreview({ lines, previewId, customerQuote = false, disabled, onSubmit }: {
  lines: EstimatePreviewLine[];
  previewId: string;
  customerQuote?: boolean;
  disabled: boolean;
  onSubmit: (revision: EstimateRevision) => void;
}) {
  const documentName = customerQuote ? "báo giá" : "dự toán";
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const nextKey = useRef(lines.length);
  const [rows, setRows] = useState<Draft[]>([]);
  const currency = lines.find(line => line.currency)?.currency || "";
  const money = (value: number) => [number.format(value), currency].filter(Boolean).join(" ");
  const total = lines.reduce((sum, line) => sum + amount(line.unitPrice ?? 0, line.quantity), 0);
  const missing = lines.filter(line => line.unitPrice == null).length;
  function open(index?: number) {
    setRows(lines.map((line, key) => ({
      key, position: line.external ? undefined : key, name: line.name, external: !!line.external,
      unit: line.unit, price: String(line.unitPrice ?? ""), quantity: String(customerQuote ? 1 : line.quantity), note: line.note ?? "",
    })));
    dialog.current?.showModal();
    requestAnimationFrame(() => {
      const field = dialog.current?.querySelectorAll("fieldset")[index ?? 0];
      field?.querySelector("input")?.focus();
    });
  }
  function add(external: boolean) {
    setRows(current => [...current, { key: nextKey.current++, external, name: "", unit: "", price: "", quantity: "1", note: "" }]);
    requestAnimationFrame(() => dialog.current?.querySelectorAll("fieldset")[rows.length]?.querySelector("input")?.focus());
  }
  function update(key: number, patch: Partial<Draft>) {
    setRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row));
  }
  function remove(index: number) {
    setRows(current => current.filter((_, i) => i !== index));
    requestAnimationFrame(() => dialog.current?.querySelectorAll("fieldset")[Math.min(index, rows.length - 2)]?.querySelector("input")?.focus());
  }
  const keys = rows.map(row => row.position !== undefined ? "row:" + row.position
    : (row.external ? "outside:" : "lookup:") + row.name.trim().toLocaleLowerCase("vi"));
  const invalid = rows.some((row, index) => !row.name.trim() || (!customerQuote && row.external && !row.unit.trim())
    || !(Number(row.quantity) > 0 && Number(row.quantity) <= 1e6)
    || (row.price !== "" && !(Number(row.price) >= 0 && Number(row.price) <= 1e12))
    || keys.indexOf(keys[index]) !== index);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || invalid || !rows.length) return;
    const revised = rows.map(row => ({
      ...(row.external ? { externalName: row.name.trim(), unit: customerQuote ? undefined : row.unit.trim() }
        : row.position === undefined ? { lookup: row.name.trim() } : { position: row.position }),
      quantity: Number(row.quantity), note: row.note.trim(),
      ...(row.price !== "" && (row.position === undefined || Number(row.price) !== lines[row.position].unitPrice)
        ? { unitPrice: Number(row.price) } : {}),
    }));
    dialog.current?.close();
    onSubmit({ previewId, rows: revised });
  }
  return <section className="min-w-0 space-y-2 px-3 pb-3 sm:px-4" aria-label={"Sản phẩm " + documentName}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-balance font-medium">Sản phẩm {documentName} ({lines.length})</h3>
      <button type="button" aria-haspopup="dialog" className={secondary} disabled={disabled} onClick={() => open()}>Sửa danh sách</button>
    </div>
    <div role="region" tabIndex={0} aria-label="Chi tiết sản phẩm, có thể cuộn ngang" className="max-h-80 overflow-auto rounded-lg border border-outline-variant focus-visible:ring-2 focus-visible:ring-primary">
      <table className="w-full border-collapse text-left text-sm tabular-nums">
        <caption className="sr-only">{customerQuote ? "Báo giá" : "Dự toán"} trước khi tạo</caption>
        <thead className="sticky top-0 bg-surface-container-low">
          <tr>{(customerQuote ? ["Sản phẩm", "Đơn vị", "Đơn giá", "Ghi chú"] : ["Sản phẩm", "Đơn vị", "Số lượng", "Đơn giá", "Thành tiền", "Ghi chú"]).map(label =>
            <th key={label} scope="col" className="whitespace-nowrap p-2 font-medium">{label}</th>)}</tr>
        </thead>
        <tbody>{lines.map((line, index) => <tr key={index} className="border-t border-outline-variant align-top">
          <th scope="row" className="min-w-36 break-words p-2 font-medium">
            {index + 1}. {line.name}
            {line.external && <span className="block text-xs text-on-surface-variant">Ngoài bảng giá</span>}
            <button type="button" aria-haspopup="dialog" className="block min-h-10 rounded-sm text-primary hover:underline focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40"
              disabled={disabled} onClick={() => open(index)}>Sửa<span className="sr-only"> dòng {index + 1}</span></button>
          </th>
          <td className="p-2">{line.unit || "—"}</td>{!customerQuote && <td className="p-2 text-right">{number.format(line.quantity)}</td>}
          <td className="whitespace-nowrap p-2 text-right">{line.unitPrice == null ? "Chưa có giá" : number.format(line.unitPrice)}</td>
          {!customerQuote && <td className="whitespace-nowrap p-2 text-right">{line.unitPrice == null ? "—" : number.format(amount(line.unitPrice, line.quantity))}</td>}
          <td className="min-w-24 break-words p-2">{line.note || "—"}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!customerQuote && <p className="text-right font-medium tabular-nums">Tạm tính {money(total)}</p>}
    {!customerQuote && !!missing && <p className="text-pretty text-sm text-on-surface-variant">Còn {missing} dòng chưa có giá. Các dòng này chưa được tính vào tổng. Dự toán sẽ ở trạng thái Thiếu thông tin.</p>}
    <dialog ref={dialog} aria-labelledby={titleId} className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest p-0 text-sm text-on-surface shadow-2xl backdrop:bg-on-surface/50">
      <form className="flex max-h-[calc(100dvh-3rem)] flex-col" onSubmit={submit}>
        <header className="shrink-0 space-y-1 border-b border-outline-variant p-3">
          <h2 id={titleId} className="text-balance font-semibold">Sửa sản phẩm {documentName}</h2>
          <p className="text-pretty text-on-surface-variant">Giá sửa chỉ áp dụng cho {documentName} này. Bạn sẽ xem lại trước khi tạo.</p>
        </header>
        <div className="min-h-0 space-y-4 overflow-y-auto p-3">
          {rows.map((row, index) => <fieldset key={row.key} className="min-w-0 space-y-2 border-b border-outline-variant pb-3">
            <legend className="max-w-full break-words font-medium">{index + 1}. {row.external ? "Ngoài bảng giá" : row.position === undefined ? "Thêm từ bảng giá" : row.name + " (" + row.unit + ")"}</legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {row.position === undefined && <label>{row.external ? "Tên sản phẩm" : "Tên hoặc mã trong bảng giá"}
                <input className={inputClass} readOnly={customerQuote && row.external} required maxLength={row.external ? 120 : 300} value={row.name}
                  onChange={e => update(row.key, { name: e.target.value })} />
                {row.name && keys.indexOf(keys[index]) !== index && <span role="alert" className="text-error">Sản phẩm đã có trong danh sách.</span>}
              </label>}
              {!customerQuote && row.external && <label>Đơn vị tính<input className={inputClass} required maxLength={50} value={row.unit} onChange={e => update(row.key, { unit: e.target.value })} /></label>}
              {!customerQuote && <label>Số lượng<input className={inputClass} required type="number" step="any" inputMode="decimal" min="0" max={1e6}
                value={row.quantity} onChange={e => update(row.key, { quantity: e.target.value })} />
                {!(Number(row.quantity) > 0 && Number(row.quantity) <= 1e6) && <span role="alert" className="text-error">Nhập số lớn hơn 0 và tối đa 1.000.000.</span>}
              </label>}
              {(!customerQuote || !row.external) && <><label>Đơn giá {currency}<input className={inputClass} type="number" min="0" max={1e12} step="any" inputMode="decimal"
                required={row.position !== undefined} placeholder={row.external ? "Chưa có giá" : "Theo bảng giá"}
                value={row.price} onChange={e => update(row.key, { price: e.target.value })} />
                {Number(row.price) < 0 || Number(row.price) > 1e12 ? <span role="alert" className="text-error">Đơn giá từ 0 đến 1.000.000.000.000.</span> : null}
              </label>
              <label>Ghi chú<input className={inputClass} maxLength={500} value={row.note} onChange={e => update(row.key, { note: e.target.value })} /></label></>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!customerQuote && <span className="tabular-nums">{row.price !== "" && Number(row.quantity) > 0 && Number(row.price) >= 0 ? "Thành tiền " + money(amount(Number(row.price), Number(row.quantity))) : "Chờ kiểm tra giá"}</span>}
              <button type="button" className={secondary} disabled={rows.length === 1} onClick={() => remove(index)}>Bỏ dòng {index + 1}</button>
            </div>
          </fieldset>)}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={rows.length >= 100} onClick={() => add(false)}>Thêm từ bảng giá</button>
            {!customerQuote && <button type="button" className={secondary} disabled={rows.length >= 100 || rows.filter(row => row.external).length >= 30} onClick={() => add(true)}>Thêm ngoài bảng giá</button>}
          </div>
        </div>
        <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-outline-variant p-3">
          <button className={secondary} type="button" onClick={() => dialog.current?.close()}>Hủy</button>
          <button className={buttonClass} disabled={disabled || invalid} type="submit">Cập nhật bản xem trước</button>
        </footer>
      </form>
    </dialog>
  </section>;
}
