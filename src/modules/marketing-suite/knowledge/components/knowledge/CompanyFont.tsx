import { useEffect, useId, useState } from "react";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { brandFonts, type FontChoice, type FontSettings } from "../../../../../shared/company-font";
import { companyKnowledgeService as api } from "../../services/companyKnowledgeService";

export function CompanyFont() {
  const id = useId();
  const [saved, setSaved] = useState<FontSettings>();
  const [choice, setChoice] = useState<FontChoice>("none");
  const [title, setTitle] = useState(false);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const custom = choice === "custom";
  const canPreview = choice !== "none" && (!custom || !!file || !!saved?.customName);

  useEffect(() => {
    let active = true;
    api.getFont().then(result => {
      if (!active) return;
      setSaved(result);
      setChoice(result.choice);
      setTitle(result.imageTitle);
    }).catch(() => { if (active) setError("Không thể tải phông chữ."); });
    return () => { active = false; };
  }, [retry]);

  useEffect(() => {
    if (!canPreview) return;
    let active = true;
    let face: FontFace | undefined;
    const family = "Brand" + id.replace(/[^a-z0-9]/gi, "");
    async function load() {
      const bytes = file ? await file.arrayBuffer() : await api.previewFont(choice);
      const loaded = await new FontFace(family, bytes).load();
      if (!active) return;
      face = loaded;
      document.fonts.add(face);
      setPreview(family);
    }
    load().catch(() => { if (active) setError("Không thể xem thử phông chữ. Hãy chọn lại hoặc thử tệp khác."); });
    return () => {
      active = false;
      if (face) document.fonts.delete(face);
    };
  }, [choice, file, canPreview, retry, id]);

  function reset() {
    setError("");
    setMessage("");
    setFile(undefined);
    setPreview("");
  }
  async function save() {
    setBusy(true);
    setError("");
    try {
      const settings = await api.saveFont(choice, choice !== "none" && title, file);
      setSaved(settings);
      setTitle(settings.imageTitle);
      if (file) reset();
      setMessage("Đã lưu phông chữ cho Chiến dịch.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu phông chữ.");
    } finally {
      setBusy(false);
    }
  }

  const changed = saved && (choice !== saved.choice || title !== saved.imageTitle || !!file);
  return (
    <section aria-label="Phông chữ doanh nghiệp" aria-busy={busy}
      className="space-y-3 rounded-md border border-outline-variant bg-surface-container-lowest p-4 text-sm text-on-surface">
      <h2 className="text-balance font-semibold">Phông chữ doanh nghiệp</h2>
      {!saved && !error && <p role="status">Đang tải phông chữ…</p>}
      {saved && <>
        <p id={id} className="text-pretty text-on-surface-variant">
          Áp dụng cho phụ đề video khi bật phụ đề trong Chiến dịch. Chọn phông có sẵn hoặc tải tệp TTF, OTF hỗ trợ tiếng Việt, tối đa 5 MB.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <select aria-label="Phông chữ Chiến dịch" aria-describedby={id} disabled={busy} value={choice}
            className="h-10 w-full min-w-0 rounded-md border border-outline-variant bg-surface-container-lowest px-3 focus-visible:outline-primary"
            onChange={event => { reset(); setChoice(event.target.value as FontChoice); }}>
            <option value="none">Giữ phông mặc định của hệ thống</option>
            {Object.entries(brandFonts).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            <option value="custom">{saved.customName ? "Phông riêng · " + saved.customName : "Tải phông chữ riêng…"}</option>
          </select>
          {custom && <input key={saved.customName + message} aria-label="Tải phông chữ riêng" type="file" accept=".ttf,.otf"
            aria-invalid={!!error} aria-describedby={error ? id + " " + id + "-error" : id}
            disabled={busy} className="w-full min-w-0 truncate rounded-md file:mr-3 file:cursor-pointer file:rounded-md file:bg-surface-container file:px-3 file:py-2 file:text-on-surface focus-visible:outline-primary"
            onChange={event => {
              const selected = event.target.files?.[0];
              if (!selected) return;
              reset();
              if (!/\.(ttf|otf)$/i.test(selected.name) || !selected.size || selected.size > 5 * 1024 * 1024) {
                event.target.value = "";
                setError("Chọn tệp TTF hoặc OTF tối đa 5 MB.");
              } else setFile(selected);
            }} />}
        </div>
        {canPreview && !preview && !error && <p role="status">Đang tải bản xem thử…</p>}
        {canPreview && preview && <p className="text-pretty rounded-md bg-surface p-3 text-xl" style={{ fontFamily: preview }}>
          Thương hiệu Việt · Sáng tạo để khác biệt
        </p>}
        {choice !== "none" && <label className="flex items-start gap-2 text-pretty">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={title} disabled={busy}
            onChange={event => { setTitle(event.target.checked); setMessage(""); }} />
          Chèn tiêu đề bài viết lên ảnh AI mới (trừ đồ họa thông tin, biểu đồ và ảnh chỉnh sửa)
        </label>}
        {changed && (choice === "none" || preview) && <button type="button" disabled={busy}
          className={primaryCreateButtonClass} onClick={save}>{busy ? "Đang lưu…" : "Lưu phông chữ"}</button>}
      </>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" id={id + "-error"} className="text-pretty text-error">{error}</p>}
      {error && (!saved || (canPreview && !preview)) && <button type="button" className={primaryCreateButtonClass}
        onClick={() => { reset(); setRetry(value => value + 1); }}>Thử lại</button>}
    </section>
  );
}
