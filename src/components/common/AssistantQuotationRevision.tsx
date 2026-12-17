import { useId, useRef, useState, type FormEvent } from "react";
import type { AssistantReply, QuotationRevision } from "../../shared/assistant-workflow";
import { inputClass, buttonClass } from "./AssistantMissingInfoForm";
import { AssistantQuotationAcceptanceForm } from "./AssistantQuotationAcceptanceForm";

const secondary = "min-h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-sm font-medium hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40";

export function AssistantQuotationRevision({ action, acceptance, disabled, onSubmit }: {
  action: NonNullable<AssistantReply["action"]>;
  acceptance?: AssistantReply["quotationAcceptanceForm"];
  disabled: boolean;
  onSubmit: (revision: QuotationRevision) => void;
}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"info" | "lines" | null>(null);
  const fields = action.quotationFields ?? [];
  if (!fields.length && !acceptance) return null;
  function open(next: "info" | "lines") {
    setMode(next);
    dialog.current?.showModal();
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>("input, select, textarea")?.focus());
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const data = new FormData(event.currentTarget);
    const changes: NonNullable<QuotationRevision["changes"]> = {};
    for (const field of fields) {
      const raw = String(data.get(field.key) ?? "").trim();
      if (raw === String(field.value ?? "").trim()) continue;
      changes[field.key] = !raw ? null : field.type === "number" ? Number(raw) : field.type === "boolean" ? raw === "true" : raw;
    }
    dialog.current?.close();
    if (Object.keys(changes).length) onSubmit({ previewId: action.id, changes });
  }
  const cancel = <button type="button" className={secondary} onClick={() => dialog.current?.close()}>Hủy</button>;
  return <div className="flex flex-wrap gap-2">
    {!!fields.length && <button type="button" className={secondary} aria-haspopup="dialog" disabled={disabled} onClick={() => open("info")}>Sửa thông tin</button>}
    {acceptance && <button type="button" className={secondary} aria-haspopup="dialog" disabled={disabled} onClick={() => open("lines")}>Sửa khối lượng</button>}
    <dialog ref={dialog} aria-labelledby={title} onClose={() => setMode(null)}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest p-0 text-sm text-on-surface shadow-2xl backdrop:bg-on-surface/50">
      <div className="flex max-h-[calc(100dvh-3rem)] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-outline-variant p-3">
          <h2 id={title} className="text-balance font-semibold">{mode === "lines" ? "Sửa khối lượng nghiệm thu" : action.title}</h2>
          {cancel}
        </header>
        {mode === "info" && <form className="flex min-h-0 flex-col" onSubmit={submit}>
          <div className="grid min-h-0 grid-cols-1 gap-3 overflow-y-auto p-3 sm:grid-cols-2">
            {fields.map(({ key, label, type, value, required, min, max, integer, pattern }) =>
              <label key={key} className="min-w-0 space-y-1 break-words">
                <span className="block">{label}{required && " *"}</span>
                {type === "boolean" ? <select className={inputClass} name={key} defaultValue={String(value ?? "")} required={required}>
                  <option value="">Chưa chọn</option><option value="true">Có</option><option value="false">Không</option>
                </select> : type === "text" && max && max > 500
                  ? <textarea className={inputClass} name={key} rows={3} maxLength={max} defaultValue={String(value ?? "")} required={required} />
                  : <input className={inputClass} name={key} defaultValue={String(value ?? "")} required={required}
                  type={type === "phone" ? "tel" : type} pattern={pattern} min={min} max={max}
                  step={type === "number" && !integer ? "any" : undefined} maxLength={type === "number" ? undefined : max} />}
              </label>)}
          </div>
          <footer className="flex shrink-0 justify-end border-t border-outline-variant p-3">
            <button className={buttonClass} type="submit" disabled={disabled}>Cập nhật bản xem trước</button>
          </footer>
        </form>}
        {mode === "lines" && acceptance && <div className="min-h-0 overflow-y-auto">
          <AssistantQuotationAcceptanceForm value={acceptance} readOnly={false} submitting={false} canSubmit={!disabled}
            onSubmit={({ lines }) => { dialog.current?.close(); onSubmit({ previewId: action.id, lines }); }} />
        </div>}
      </div>
    </dialog>
  </div>;
}
