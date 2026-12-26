import { useEffect, useId, useState } from "react";
import { Image as ImageIcon, Upload } from "lucide-react";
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
      className="flex h-full flex-col justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-5 text-sm text-on-surface">
      <div className="space-y-3.5">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <ImageIcon className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-balance text-sm font-semibold text-on-surface">Logo doanh nghiệp</h2>
            <p id={id} className="mt-0.5 text-pretty text-xs text-on-surface-variant">
              PNG, JPG hoặc WebP tĩnh, tối đa 2 MB. Nên dùng PNG nền trong suốt.
            </p>
          </div>
        </div>

        {!logo && !error && <p role="status" className="text-xs text-on-surface-variant">Đang tải logo…</p>}

        {canManage && logo && (
          <>
            <div className="flex flex-wrap items-center gap-3.5 rounded-xl border border-outline-variant bg-surface-container-low/50 p-3">
              <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg border border-dashed border-outline-variant bg-surface-container-lowest p-1.5">
                {src ? (
                  <img className="size-full object-contain" src={src} alt="Logo doanh nghiệp" />
                ) : (
                  <ImageIcon className="size-6 text-on-surface-variant/40" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs font-semibold text-on-surface hover:border-primary hover:bg-primary/5 focus-within:outline-2 focus-within:outline-primary">
                  <Upload className="size-3.5 text-primary" aria-hidden="true" />
                  <span>{src ? "Đổi logo" : "Chọn logo"}</span>
                  <input key={logo.url} type="file" aria-label="Chọn logo doanh nghiệp" accept="image/png,image/jpeg,image/webp"
                    disabled={busy} aria-describedby={error ? id + " " + id + "-error" : id} aria-invalid={!!error}
                    className="sr-only"
                    onChange={event => {
                      const chosen = event.target.files?.[0];
                      setStatus("");
                      setPreview("");
                      const invalid = chosen && (!["image/png", "image/jpeg", "image/webp"].includes(chosen.type) || chosen.size > 2097152 || !chosen.size);
                      setError(invalid ? "Chọn ảnh PNG, JPG hoặc WebP tối đa 2 MB." : "");
                      setFile(invalid ? undefined : chosen);
                      if (invalid) event.target.value = "";
                    }} />
                </label>
                <p className="truncate text-xs text-on-surface-variant" title={file?.name}>
                  {file ? file.name : src ? "Đã thiết lập logo doanh nghiệp" : "Chưa có logo nào được tải lên"}
                </p>
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 text-pretty text-xs leading-relaxed text-on-surface-variant">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" disabled={busy}
                checked={enabled} onChange={event => { setStatus(""); setEnabled(event.target.checked); }} />
              <span>Gắn logo ở góc trên bên trái ảnh và video AI tạo mới trong Chiến dịch</span>
            </label>
          </>
        )}

        {!canManage && src && (
          <div className="inline-flex rounded-xl border border-outline-variant bg-surface-container-low/50 p-3">
            <img className="h-14 w-28 object-contain" src={src} alt="Logo doanh nghiệp" />
          </div>
        )}

        {error && <p role="alert" id={id + "-error"} className="text-pretty text-xs text-error">{error}</p>}
        {status && <p role="status" className="text-xs font-medium text-primary">{status}</p>}
      </div>

      {((!logo && error) || (canManage && logo && (file || (logo.url && enabled !== logo.enabled)))) && (
        <div className="flex justify-end pt-1">
          {!logo && error && (
            <button type="button" className={primaryCreateButtonClass}
              onClick={() => { setError(""); setAttempt(value => value + 1); }}>Thử lại</button>
          )}
          {canManage && logo && (file || (logo.url && enabled !== logo.enabled)) && (
            <button type="button" className={primaryCreateButtonClass} disabled={busy} onClick={save}>
              {busy ? "Đang lưu…" : "Lưu logo"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
