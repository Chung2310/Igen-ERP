import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Type, Upload } from "lucide-react";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { cn } from "../../../../student-management/lib/utils";
import { brandFonts, type FontChoice, type FontSettings } from "../../../../../shared/company-font";
import { companyKnowledgeService as api } from "../../services/companyKnowledgeService";

export function CompanyFont() {
  const id = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState<FontSettings>();
  const [choice, setChoice] = useState<FontChoice>("none");
  const [title, setTitle] = useState(false);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [presetFamilies, setPresetFamilies] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [menuOpened, setMenuOpened] = useState(false);
  const presetFacesRef = useRef<FontFace[]>([]);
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

  // Load preset font faces once the dropdown is opened so each option renders in its own font (Word-style).
  useEffect(() => {
    if (!menuOpened || !saved) return;
    let active = true;
    const safePrefix = "BrandMenu" + id.replace(/[^a-z0-9]/gi, "");

    void Promise.all(
      (Object.keys(brandFonts) as Array<keyof typeof brandFonts>).map(async (key) => {
        try {
          const bytes = await api.previewFont(key);
          const family = `${safePrefix}_${key.replace(/[^a-z0-9]/gi, "")}`;
          const face = await new FontFace(family, bytes).load();
          if (!active) return null;
          document.fonts.add(face);
          presetFacesRef.current.push(face);
          return [key, family] as const;
        } catch {
          return null;
        }
      }),
    ).then((entries) => {
      if (!active) return;
      const next: Record<string, string> = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      if (Object.keys(next).length > 0) setPresetFamilies(next);
    });

    return () => {
      active = false;
      for (const face of presetFacesRef.current) document.fonts.delete(face);
      presetFacesRef.current = [];
    };
  }, [menuOpened, saved, id]);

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

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function reset() {
    setError("");
    setMessage("");
    setFile(undefined);
    setPreview("");
  }

  function selectChoice(next: FontChoice) {
    setOpen(false);
    if (next === choice) return;
    reset();
    setChoice(next);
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

  const options: Array<{ value: FontChoice; label: string; family?: string }> = [
    { value: "none", label: "Giữ phông mặc định của hệ thống" },
    ...(Object.entries(brandFonts) as Array<[keyof typeof brandFonts, string]>).map(([key, name]) => ({
      value: key as FontChoice,
      label: name,
      family: choice === key && preview ? preview : presetFamilies[key],
    })),
    {
      value: "custom",
      label: saved?.customName ? "Phông riêng · " + saved.customName : "Tải phông chữ riêng…",
      family: choice === "custom" && preview ? preview : undefined,
    },
  ];
  const currentOption = options.find(item => item.value === choice) ?? options[0];
  const changed = saved && (choice !== saved.choice || title !== saved.imageTitle || !!file);

  return (
    <section aria-label="Phông chữ doanh nghiệp" aria-busy={busy}
      className="flex h-full flex-col justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-5 text-sm text-on-surface">
      <div className="space-y-3.5">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <Type className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-balance text-sm font-semibold text-on-surface">Phông chữ doanh nghiệp</h2>
            <p id={id} className="mt-0.5 text-pretty text-xs text-on-surface-variant">
              Áp dụng cho phụ đề video khi bật phụ đề trong Chiến dịch. Chọn phông có sẵn hoặc tải tệp TTF, OTF tối đa 5 MB.
            </p>
          </div>
        </div>

        {!saved && !error && <p role="status" className="text-xs text-on-surface-variant">Đang tải phông chữ…</p>}

        {saved && <>
          <div className="flex flex-wrap items-center gap-2.5">
            <div ref={menuRef} className="relative min-w-0 flex-1">
              <button
                type="button"
                aria-label="Phông chữ Chiến dịch"
                aria-describedby={id}
                aria-haspopup="listbox"
                aria-expanded={open}
                disabled={busy}
                onClick={() => {
                  setMenuOpened(true);
                  setOpen(value => !value);
                }}
                className={cn(
                  "flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-lg border bg-surface-container-lowest px-3 text-left text-sm text-on-surface focus:outline-none disabled:opacity-50",
                  open ? "border-primary" : "border-outline-variant focus:border-primary",
                )}
              >
                <span className="truncate" style={currentOption.family ? { fontFamily: currentOption.family } : undefined}>
                  {currentOption.label}
                </span>
                <ChevronDown className={cn("size-4 shrink-0 text-on-surface-variant", open && "rotate-180")} aria-hidden="true" />
              </button>

              {open && (
                <ul
                  role="listbox"
                  aria-label="Phông chữ Chiến dịch"
                  className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-outline-variant bg-surface-container-lowest p-1 shadow-md"
                >
                  {options.map(option => {
                    const active = option.value === choice;
                    return (
                      <li key={option.value} role="option" aria-selected={active}>
                        <button
                          type="button"
                          onClick={() => selectChoice(option.value)}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-primary",
                            active ? "bg-primary/10 text-primary" : "text-on-surface hover:bg-primary/5",
                          )}
                        >
                          <span className="truncate" style={option.family ? { fontFamily: option.family } : undefined}>
                            {option.label}
                          </span>
                          {active && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {custom && (
              <label className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-xs font-semibold text-on-surface hover:border-primary hover:bg-primary/5 focus-within:outline-2 focus-within:outline-primary">
                <Upload className="size-3.5 text-primary" aria-hidden="true" />
                <span>{file ? "Đổi tệp" : "Chọn tệp TTF, OTF"}</span>
                <input key={saved.customName + message} aria-label="Tải phông chữ riêng" type="file" accept=".ttf,.otf"
                  aria-invalid={!!error} aria-describedby={error ? id + " " + id + "-error" : id}
                  disabled={busy} className="sr-only"
                  onChange={event => {
                    const selected = event.target.files?.[0];
                    if (!selected) return;
                    reset();
                    if (!/\.(ttf|otf)$/i.test(selected.name) || !selected.size || selected.size > 5 * 1024 * 1024) {
                      event.target.value = "";
                      setError("Chọn tệp TTF hoặc OTF tối đa 5 MB.");
                    } else setFile(selected);
                  }} />
              </label>
            )}
          </div>

          {file && <p className="truncate text-xs text-on-surface-variant" title={file.name}>Tệp đã chọn: {file.name}</p>}

          {canPreview && !preview && !error && <p role="status" className="text-xs text-on-surface-variant">Đang tải bản xem thử…</p>}
          {canPreview && preview && (
            <div className="rounded-xl border border-outline-variant bg-surface-container-low/60 px-3.5 py-2.5">
              <p className="text-pretty text-lg text-on-surface" style={{ fontFamily: preview }}>
                Thương hiệu Việt · Sáng tạo để khác biệt
              </p>
            </div>
          )}

          {choice !== "none" && (
            <label className="flex cursor-pointer items-start gap-2.5 text-pretty text-xs leading-relaxed text-on-surface-variant">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={title} disabled={busy}
                onChange={event => { setTitle(event.target.checked); setMessage(""); }} />
              <span>Chèn tiêu đề bài viết lên ảnh AI mới (trừ đồ họa thông tin, biểu đồ và ảnh chỉnh sửa)</span>
            </label>
          )}
        </>}

        {message && <p role="status" className="text-xs font-medium text-primary">{message}</p>}
        {error && <p role="alert" id={id + "-error"} className="text-pretty text-xs text-error">{error}</p>}
      </div>

      {((changed && (choice === "none" || preview)) || (error && (!saved || (canPreview && !preview)))) && (
        <div className="flex justify-end gap-2 pt-1">
          {error && (!saved || (canPreview && !preview)) && (
            <button type="button" className={primaryCreateButtonClass}
              onClick={() => { reset(); setRetry(value => value + 1); }}>Thử lại</button>
          )}
          {changed && (choice === "none" || preview) && (
            <button type="button" disabled={busy}
              className={primaryCreateButtonClass} onClick={save}>{busy ? "Đang lưu…" : "Lưu phông chữ"}</button>
          )}
        </div>
      )}
    </section>
  );
}
