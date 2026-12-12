import { useId, useState, type FormEvent } from "react";
import type { AssistantQuotationAcceptanceForm as AcceptanceFormData, AssistantQuotationAcceptanceLinesInput } from "../../shared/assistant-workflow";

interface AssistantQuotationAcceptanceFormProps {
  value: AcceptanceFormData;
  readOnly: boolean;
  submitting: boolean;
  canSubmit: boolean;
  onSubmit: (value: AssistantQuotationAcceptanceLinesInput) => void;
}

export function AssistantQuotationAcceptanceForm({ value, readOnly, submitting, canSubmit, onSubmit }: AssistantQuotationAcceptanceFormProps) {
  const [quantities, setQuantities] = useState(() => value.lines.map(line => line.acceptedQuantity === undefined ? "" : String(line.acceptedQuantity)));
  const [details, setDetails] = useState(() => value.lines.map(line => line.acceptedDetails || ""));
  const [error, setError] = useState("");
  const formId = useId();
  const errorId = formId + "-error";

  const updateQuantity = (index: number, next: string) => {
    setQuantities(current => current.map((item, itemIndex) => itemIndex === index ? next : item));
    setError("");
  };

  const updateDetails = (index: number, next: string) => {
    setDetails(current => current.map((item, itemIndex) => itemIndex === index ? next : item));
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (readOnly || submitting || !canSubmit) return;
    const lines = value.lines.map((line, index) => ({
      lineIndex: line.lineIndex,
      acceptedQuantity: Number(quantities[index]),
      ...(details[index]?.trim() ? { acceptedDetails: details[index].trim() } : {}),
    }));
    const hasEmpty = quantities.some(quantity => !quantity.trim());
    if (hasEmpty) {
      setError("Nhập khối lượng nghiệm thu cho từng dòng. Dùng 0 nếu sản phẩm không được nghiệm thu.");
      return;
    }
    const invalidIndex = lines.findIndex((line, index) => !Number.isFinite(line.acceptedQuantity)
      || line.acceptedQuantity < 0
      || line.acceptedQuantity > value.lines[index].contractQuantity);
    if (invalidIndex >= 0) {
      setError(`Khối lượng dòng ${value.lines[invalidIndex].lineIndex + 1} phải từ 0 đến ${value.lines[invalidIndex].contractQuantity} ${value.lines[invalidIndex].unit}.`);
      return;
    }
    if (!lines.some(line => line.acceptedQuantity > 0)) {
      setError("Cần có ít nhất một dòng có khối lượng nghiệm thu lớn hơn 0.");
      return;
    }
    onSubmit({ lines });
  };

  const table = <div className="max-w-full overflow-x-auto rounded-lg border border-outline-variant" tabIndex={0} role="region" aria-label="Đối chiếu số lượng từng sản phẩm" >
    <table className="w-full min-w-max border-collapse text-left">
      <caption className="sr-only">So sánh số lượng trong hợp đồng với số lượng nghiệm thu</caption>
      <thead className="bg-surface-container-low text-xs text-on-surface-variant">
        <tr>{["Sản phẩm", "Theo hợp đồng", "Nghiệm thu", "Đối chiếu", "Thông tin nghiệm thu sản phẩm"].map(label =>
          <th key={label} scope="col" className="px-3 py-2 font-medium">{label}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-outline-variant">
        {value.lines.map((line, index) => {
          const quantity = readOnly ? line.acceptedQuantity : quantities[index]?.trim() ? Number(quantities[index]) : undefined;
          const difference = quantity === undefined ? undefined : Number((quantity - line.contractQuantity).toPrecision(12));
          const comparison = difference === undefined ? "Chưa nhập" : difference === 0 ? "Đủ"
            : (difference > 0 ? "Vượt " : "Thiếu ") + Math.abs(difference).toLocaleString("vi-VN", { maximumSignificantDigits: 12 }) + " " + line.unit;
          const invalid = quantity !== undefined && (!Number.isFinite(quantity) || quantity < 0 || quantity > line.contractQuantity);
          const comparisonId = formId + "-compare-" + index;
          return <tr key={line.lineIndex}>
            <th scope="row" className="max-w-64 whitespace-normal break-words px-3 py-2.5 align-top font-medium text-on-surface">
              {line.name}
              {line.sku && <p className="text-xs font-normal text-on-surface-variant">{line.sku}</p>}
              {line.description && <p className="text-xs font-normal text-on-surface-variant">{line.description}</p>}
            </th>
            <td className="px-3 py-2.5 align-top tabular-nums">{line.contractQuantity} {line.unit}</td>
            <td className="px-3 py-2.5 align-top tabular-nums">{readOnly
              ? quantity === undefined ? "Chưa nhập" : quantity + " " + line.unit
              : <input type="number" aria-label={`Khối lượng nghiệm thu cho ${line.name}`} aria-describedby={comparisonId + (error ? " " + errorId : "")}
                aria-invalid={invalid || Boolean(error && quantity === undefined)} min={0} max={line.contractQuantity} step="any" inputMode="decimal"
                required disabled={submitting} value={quantities[index] ?? ""} onChange={event => updateQuantity(index, event.currentTarget.value)}
                className="min-h-10 w-24 rounded-md border border-outline-variant bg-surface px-2 text-sm text-on-surface focus-visible:outline-primary disabled:opacity-60" />}</td>
            <td id={comparisonId} className="px-3 py-2.5 align-top tabular-nums">{quantity !== undefined && quantity < 0 ? "Số lượng phải từ 0" : comparison}</td>
            <td className="max-w-72 whitespace-normal break-words px-3 py-2.5 align-top">{readOnly ? line.acceptedDetails?.trim() || "Không có ghi chú"
              : <input type="text" aria-label={`Thông tin nghiệm thu sản phẩm ${line.name}`} maxLength={1000} disabled={submitting} value={details[index] ?? ""}
                onChange={event => updateDetails(index, event.currentTarget.value)} placeholder="Tình trạng, ghi chú…"
                className="min-h-10 w-48 rounded-md border border-outline-variant bg-surface px-2 text-sm text-on-surface placeholder:text-on-surface-variant focus-visible:outline-primary disabled:opacity-60" />}</td>
          </tr>;
        })}
      </tbody>
    </table>
  </div>;

  return <section aria-labelledby={formId + "-title"} className="min-w-0 max-w-4xl overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest text-sm">
    <header className="border-b border-outline-variant px-3 py-2 sm:px-4">
      <h3 id={formId + "-title"} className="text-balance font-semibold">Khối lượng nghiệm thu{value.contractNumber ? ` · Hợp đồng ${value.contractNumber}` : ""}</h3>
      {!readOnly && <p className="mt-1 text-pretty text-xs text-on-surface-variant">Nhập số lượng cho từng sản phẩm. Dùng 0 nếu chưa nghiệm thu dòng đó.</p>}
    </header>
    {readOnly ? <div className="p-3 sm:p-4">{table}</div> : <form onSubmit={submit} noValidate aria-busy={submitting} className="space-y-3 p-3 sm:p-4">
      {table}
      {error && <p id={errorId} role="alert" className="text-pretty text-sm text-error">{error}</p>}
      <button type="submit" disabled={submitting || !canSubmit} className="min-h-10 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
        {submitting ? "Đang gửi…" : "Gửi khối lượng nghiệm thu"}
      </button>
    </form>}
  </section>;
}
