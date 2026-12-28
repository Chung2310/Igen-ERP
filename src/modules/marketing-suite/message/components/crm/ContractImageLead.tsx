import { useEffect, useId, useRef, useState } from "react";
import { ImageCheckHistory, useImageChecks } from "./ImageCheckHistory";
import { FileImage, ImagePlus, Upload, UserPlus } from "lucide-react";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { normalizeLeadContractCode, normalizeLeadContractProvider } from "../../../../../../shared/marketing-suite/telecom-invoice";
import { crmService } from "../../services/crmService";
import { blankContract, contractLead, parseContractText, readContractImage, sampleContract, type ContractDraft } from "./contractImage";

const secondary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50";
const field = "min-h-10 w-full min-w-0 rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface outline-none focus:border-primary";
const fields = [
  ["customer", "Tên khách hàng", 200], ["phone", "Điện thoại", 40], ["provider", "Nhà mạng", 80],
  ["code", "Mã hợp đồng", 80], ["service", "Dịch vụ", 200], ["address", "Địa chỉ", 3000],
] as const;

export function ContractImageLead({ onSaved, storageKey }: { onSaved?: () => void; storageKey?: string }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { entries, record, temporary } = useImageChecks(storageKey);
  return <section className="space-y-3" aria-label="Tạo Lead từ ảnh">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-balance text-xl font-semibold sm:text-2xl">Kiểm tra ảnh hợp đồng</h2>
      <button ref={trigger} type="button" className={`${primaryCreateButtonClass} min-h-10`} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <ImagePlus aria-hidden className="size-4"/>Kiểm tra ảnh
      </button>
    </div>
    <ImageCheckHistory key={entries[0]?.id} entries={entries} temporary={temporary}/>
    {open && <ImageCheckDialog onClose={() => { setOpen(false); requestAnimationFrame(() => trigger.current?.focus()); }} onSaved={onSaved} record={record}/>}
  </section>;
}

function ImageCheckDialog({ onClose, onSaved, record }: {
  onClose: () => void;
  onSaved?: () => void;
  record: ReturnType<typeof useImageChecks>["record"];
}) {
  const checkId = useRef("");
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const saving = useRef(false);
  const hint = useId();
  const [photo, setPhoto] = useState<{ url: string; sample: boolean; name: string }>();
  const [draft, setDraft] = useState<ContractDraft>(blankContract);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reading, setReading] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<ContractDraft>();
  useEffect(() => () => { request.current?.abort(); }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  async function read(file?: File) {
    if (reading || saving.current) return;
    const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
    if (file && (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024)) {
      record(id, file.name, false, blankContract, "failed");
      setError("Chọn ảnh JPG, PNG hoặc WebP tối đa 10 MB."); return;
    }
    checkId.current = id;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setPhoto(undefined); setReading(true); setSaved(false); setError(""); setPreview(undefined); setDraft(blankContract);
    setMessage("Đang đọc ảnh…");
    let url = "";
    try {
      const source = file || await sampleContract();
      signal.throwIfAborted();
      url = URL.createObjectURL(source);
      const image = new Image();
      image.src = url;
      await image.decode();
      signal.throwIfAborted();
      if (image.naturalWidth * image.naturalHeight > 40000000) throw new Error();
      setPhoto({ url, sample: !file, name: source.name });
      url = "";
      const text = await readContractImage(image, AbortSignal.any([signal, AbortSignal.timeout(60000)]));
      if (signal.aborted) return;
      const values = parseContractText(text);
      setDraft(values);
      const count = Object.values(values).filter(Boolean).length;
      record(id, source.name, !file, values, count === 6 ? "complete" : count ? "partial" : "failed");
      setMessage(count ? "" : "Không nhận dạng được thông tin.");
    } catch {
      if (url) URL.revokeObjectURL(url);
      if (!signal.aborted) {
        record(id, file?.name || "hop-dong-mau.png", !file, blankContract, "failed");
        if (url) setPhoto(undefined);
        setMessage("");
        setError(url ? "Không mở được ảnh. Chọn ảnh khác dưới 40 megapixel." : "Không đọc được chữ. Chọn ảnh khác hoặc nhập tay.");
      }
    } finally {
      if (!signal.aborted) setReading(false);
    }
  }

  async function save() {
    if (saving.current || saved || !photo || photo.sample) return;
    saving.current = true;
    setPending(true); setError("");
    try {
      await crmService.createLead(contractLead(draft));
      record(checkId.current, photo.name, false, draft, "saved");
      setSaved(true); setConfirm(false); setPreview(undefined);
      setMessage(`Đã tạo Lead ${draft.customer.trim()} trên ERP.`);
    } catch (err) {
      record(checkId.current, photo.name, false, draft, "saveFailed");
      setError(err instanceof Error ? err.message : "Không tạo được Lead.");
      return;
    } finally {
      saving.current = false; setPending(false);
    }
    onSaved?.();
  }
  const valid = draft.customer.trim() && normalizeLeadContractProvider(draft.provider) && normalizeLeadContractCode(draft.code)
    && fields.every(([key, , max]) => draft[key].trim().length <= max);
  const labelFor = (key: string, label: string) => key === "code" && draft.provider.trim().toUpperCase() === "VNPT" ? "Mã khách hàng / thuê bao" : label;
  const summary = (values: ContractDraft) => <dl className="grid grid-cols-2 gap-3 text-sm">
    {fields.map(([key, label]) => <div key={key}><dt className="text-xs text-on-surface-variant">{labelFor(key, label)}</dt>
      <dd className="wrap-anywhere tabular-nums">{values[key] || "Chưa có"}</dd></div>)}
  </dl>;

  return <ErpModal native maxWidth="max-w-5xl" title="Kiểm tra ảnh hợp đồng" titleClassName="rounded-sm focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-primary" className="rounded-xl sm:p-6"
    closeDisabled={pending || confirm} onClose={onClose}>
    <div className="grid min-w-0 gap-5 md:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={secondary} disabled={reading || pending} onClick={() => void read()}><FileImage aria-hidden className="size-4"/>Dùng ảnh mẫu</button>
          <button type="button" className={primaryCreateButtonClass} disabled={reading || pending} onClick={() => input.current?.click()}><Upload aria-hidden className="size-4"/>Tải ảnh lên</button>
          <input hidden ref={input} type="file" aria-label="Ảnh hợp đồng" accept="image/png,image/jpeg,image/webp"
            onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void read(file); }} />
        </div>
        {error && !confirm && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
        {message && <p role="status" className="rounded-md bg-primary/10 p-3 text-pretty text-sm text-change-flat">{message}</p>}
        <div className="grid min-h-48 place-items-center rounded-lg border border-dashed border-outline-variant bg-surface-container-low p-3 md:min-h-64"
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file) void read(file); }}>
          {photo ? <img className="max-h-56 w-full object-contain md:max-h-96" src={photo.url} alt="Ảnh hợp đồng đang kiểm tra" /> :
            <button type="button" aria-label="Chọn ảnh hợp đồng" title="JPG, PNG, WebP · Tối đa 10 MB"
              className="grid size-full place-items-center rounded-lg text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary"
              disabled={reading || pending} onClick={() => input.current?.click()}>
              <ImagePlus className="size-10" aria-hidden/>
            </button>}
        </div>
      </div>
      <div className="min-w-0 space-y-3">
        <h4 className="flex min-h-10 items-center gap-2 text-balance text-sm font-semibold"><UserPlus className="size-4 text-change-up" aria-hidden/>Thông tin Lead</h4>
        <fieldset disabled={!photo || reading || pending || saved} className="grid min-w-0 grid-cols-2 gap-3">
          {fields.map(([key, label, max]) => <label key={key} className="min-w-0 space-y-1 text-sm">
            <span>{labelFor(key, label)}{["customer","provider","code"].includes(key) && " *"}</span>
            <input className={field} value={draft[key]} type={key === "phone" ? "tel" : "text"} maxLength={max}
              required={["customer","provider","code"].includes(key)} onChange={e => {
                setDraft({ ...draft, [key]: e.target.value }); setPreview(undefined); setError("");
              }}/>
          </label>)}
        </fieldset>
        <p id={hint} className="sr-only">Điền các trường bắt buộc có dấu sao.</p>
        {draft.code.trim() && !normalizeLeadContractCode(draft.code) && (
          <p className="text-pretty text-sm text-error" role="alert">Mã không hợp lệ. Dùng chữ không dấu, số hoặc các ký tự . _ / -</p>
        )}
        <div className="flex flex-wrap gap-2">
          <button className={secondary} disabled={!photo || reading || pending} onClick={() => {
            setPhoto(undefined); setDraft(blankContract); setPreview(undefined); setMessage(""); setError(""); setSaved(false);
          }}>Bỏ ảnh</button>
          <button className={secondary} aria-describedby={hint} disabled={!valid || reading || pending || saved || !photo} onClick={() => { setError(""); setPreview(draft); if (photo) record(checkId.current, photo.name, photo.sample, draft, "test"); }}>Tạo Lead thử</button>
          {photo && !photo.sample && !saved && <button className={primaryCreateButtonClass} aria-describedby={hint} disabled={!valid || reading || pending}
            onClick={() => { setError(""); setConfirm(true); }}><UserPlus className="size-4" aria-hidden/>Lưu vào ERP</button>}
        </div>
        {preview && <div role="status" className="space-y-3 rounded-md bg-surface-container-low p-3">
          <p className="text-sm font-medium text-change-up">Lead thử · Chưa lưu vào ERP</p>{summary(preview)}</div>}
      </div>
    </div>
    <div className="flex justify-end border-t border-outline-variant pt-3">
      <button type="button" className={secondary} disabled={pending} onClick={onClose}>{reading ? "Hủy kiểm tra" : "Đóng cửa sổ"}</button>
    </div>
    {confirm && <ErpModal native title="Xác nhận tạo Lead trên ERP" closeDisabled={pending} onClose={() => { if (!pending) { setConfirm(false); setError(""); } }}>
      {summary(draft)}
      {error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button className={secondary} disabled={pending} onClick={() => { setConfirm(false); setError(""); }}>Hủy</button>
        <button className={primaryCreateButtonClass} disabled={pending} onClick={() => void save()}>{pending ? "Đang lưu…" : "Xác nhận tạo Lead"}</button>
      </div>
    </ErpModal>}
  </ErpModal>;
}
