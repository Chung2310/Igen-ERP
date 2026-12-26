import { useEffect, useId, useState } from "react";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { companyKnowledgeService } from "../../services/companyKnowledgeService";

export function CompanyLogo({ canManage }: { canManage: boolean }) {
  const id = useId();
  const [logo, setLogo] = useState<{ url: string; enabled: boolean }>();
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    companyKnowledgeService.getLogo().then(result => {
      if (!current) return;
      setLogo(result);
      setEnabled(result.enabled);
    }).catch(() => { if (current) setError("Không thể tải logo doanh nghiệp."); });
    return () => { current = false; };
  }, [attempt]);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function save() {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      setLogo(await companyKnowledgeService.saveLogo(enabled, file));
      setFile(undefined);
      setStatus("Đã lưu logo doanh nghiệp.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu logo.");
    } finally {
      setBusy(false);
    }
  }

  const src = file ? preview : logo?.url;
  if (!canManage && !src) return null;
  return (
    <section aria-label="Logo doanh nghiệp" aria-busy={busy}
      className="flex flex-col gap-4 rounded-md border border-outline-variant bg-surface-container-lowest p-4 sm:flex-row sm:items-center">
      {src && <img className="h-16 w-32 shrink-0 rounded-md bg-surface object-contain p-2" src={src} alt="Logo doanh nghiệp" />}
      <div className="min-w-0 flex-1 space-y-2 text-sm text-on-surface">
        <h2 className="text-balance font-semibold">Logo doanh nghiệp</h2>
        {!logo && !error && <p role="status">Đang tải logo…</p>}
        {canManage && logo && <>
          <p id={id} className="text-pretty text-on-surface-variant">
            PNG, JPG hoặc WebP tĩnh, tối đa 2 MB. Nên dùng PNG nền trong suốt.
          </p>
          <input key={logo.url} type="file" aria-label="Chọn logo doanh nghiệp" accept="image/png,image/jpeg,image/webp"
            disabled={busy} aria-describedby={error ? id + " " + id + "-error" : id} aria-invalid={!!error}
            className="block w-full min-w-0 truncate rounded-md file:mr-3 file:cursor-pointer file:rounded-md file:bg-surface-container file:px-3 file:py-2 file:text-on-surface focus-visible:outline-primary"
            onChange={event => {
              const chosen = event.target.files?.[0];
              setStatus("");
              setPreview("");
              const invalid = chosen && (!["image/png", "image/jpeg", "image/webp"].includes(chosen.type) || chosen.size > 2097152 || !chosen.size);
              setError(invalid ? "Chọn ảnh PNG, JPG hoặc WebP tối đa 2 MB." : "");
              setFile(invalid ? undefined : chosen);
              if (invalid) event.target.value = "";
            }} />
          <label className="flex items-start gap-2 text-pretty">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" disabled={busy}
              checked={enabled} onChange={event => { setStatus(""); setEnabled(event.target.checked); }} />
            Gắn logo ở góc trên bên trái ảnh và video AI tạo mới trong Chiến dịch
          </label>
        </>}
        {error && <p role="alert" id={id + "-error"} className="text-pretty text-error">{error}</p>}
        {status && <p role="status">{status}</p>}
      </div>
      {!logo && error && <button type="button" className={primaryCreateButtonClass}
        onClick={() => { setError(""); setAttempt(value => value + 1); }}>Thử lại</button>}
      {canManage && logo && (file || (logo.url && enabled !== logo.enabled)) && (
        <button type="button" className={primaryCreateButtonClass} disabled={busy} onClick={save}>
          {busy ? "Đang lưu…" : "Lưu logo"}
        </button>
      )}
    </section>
  );
}
