import React, { useEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";
import { apiFetchResponse } from "../../../../shared/lib/apiFetch";
import { contractTags, extraLabel, extraNames } from "../../../../../../shared/marketing-suite/legal-contract";

export const names: Record<string, string> = { ...contractTags, khach: "Tên khách hàng", phi: "Tổng phí", gia_tri: "Giá trị tính phí", so_ngay: "Số ngày đến hạn thu" };
export const requiredTags = ["so", "khach", "dich_vu", "phi"];
export function readable(text: string) {
  return text.replace(/\{\{([^{}]+)\}\}/g, (token, key) =>
    Object.hasOwn(names, key) ? "【" + names[key] + "】" : key.startsWith("them:") ? "【" + key.slice(5) + "】" : token);
}
function encode(text: string) {
  return text.replace(/【([^【】]+)】/g, (token, label) => {
    const key = Object.keys(names).find(key => names[key] === label);
    return key ? "{{" + key + "}}" : extraLabel.test(label) ? "{{them:" + label + "}}" : token;
  });
}

// Textarea contents are not DOM text nodes. Mirror its visible text for caret hit testing.
function dropOffset(target: HTMLTextAreaElement, x: number, y: number) {
  const rect = target.getBoundingClientRect();
  if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return;
  const mirror = document.createElement("div");
  const style = getComputedStyle(target);
  for (const prop of ["font", "line-height", "letter-spacing", "word-spacing", "text-indent", "white-space",
    "overflow-wrap", "word-break", "padding", "tab-size", "text-align", "direction"]) {
    mirror.style.setProperty(prop, style.getPropertyValue(prop));
  }
  Object.assign(mirror.style, { position: "fixed", opacity: "0", overflow: "hidden", boxSizing: "border-box",
    left: rect.left + target.clientLeft + "px", top: rect.top + target.clientTop + "px",
    width: target.clientWidth + "px", height: target.clientHeight + "px" });
  mirror.textContent = target.value + "\u200b";
  (target.closest("dialog") ?? document.body).append(mirror);
  try {
    mirror.scrollTop = target.scrollTop;
    mirror.scrollLeft = target.scrollLeft;
    const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
    const pos = doc.caretPositionFromPoint?.(x, y);
    if (pos?.offsetNode === mirror.firstChild) return Math.min(pos.offset, target.value.length);
    const range = document.caretRangeFromPoint?.(x, y);
    if (range?.startContainer === mirror.firstChild) return Math.min(range.startOffset, target.value.length);
  } finally { mirror.remove(); }
}

export function TemplateEditor({ template, word, inputClass, buttonClass, onChange, feeCount = 0 }: {
  template: string; word: boolean; inputClass: string; buttonClass: string; onChange: (value: string) => void; feeCount?: number;
}) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const [adding, setAdding] = useState(false);
  const [custom, setCustom] = useState("");
  const [message, setMessage] = useState("");
  const extra = extraNames(template);
  const dragging = useRef("");
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [over, setOver] = useState(false);
  function insert(label: string, offset?: number) {
    const target = editor.current!;
    if (!extraLabel.test(label)) return setMessage("Nhập tên từ 1 đến 60 ký tự, bắt đầu bằng chữ hoặc số.");
    let start = target.selectionStart, end = target.selectionEnd;
    if (offset !== undefined && (offset < start || offset > end || start === end)) start = end = offset;
    if (word && target.value.slice(start, end).includes("\n"))
      return setMessage("Chỉ chọn nội dung trong cùng một đoạn Word.");
    for (const token of target.value.matchAll(/【[^【】]+】|[.…]{2,}/g)) {
      const right = token.index! + token[0].length;
      if ((start < right && end > token.index!) || (start === end && token[0][0] !== "【" && start >= token.index! && start <= right)) {
        start = Math.min(start, token.index!);
        end = Math.max(end, right);
      }
    }
    target.setRangeText("【" + label + "】", start, end, "end");
    onChange(encode(target.value));
    setMessage("Đã chèn " + label);
    setAdding(false);
    setCustom("");
    target.focus();
  }
  function drop(label: string, x: number, y: number) {
    setOver(false);
    const index = dropOffset(editor.current!, x, y);
    if (index !== undefined) insert(label, index);
  }
  function fieldButton(label: string, used = false) {
    return <button key={label} type="button" draggable
      className={cn(buttonClass, "cursor-grab active:cursor-grabbing", used && "border-transparent bg-primary-container text-on-primary-container hover:border-primary hover:bg-primary-container")}
      onClick={() => insert(label)}
      onDragStart={event => {
        dragging.current = label;
        event.dataTransfer.setData("text/plain", "【" + label + "】");
        event.dataTransfer.effectAllowed = "copy";
      }}
      onDragEnd={() => { dragging.current = ""; setOver(false); }}>
      <span className="inline-flex touch-none items-center self-stretch" aria-hidden="true"
        onPointerDown={event => {
          if (event.pointerType === "mouse") return;
          touch.current = { x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          if (!touch.current) return;
          setOver(document.elementFromPoint(event.clientX, event.clientY) === editor.current);
        }}
        onPointerCancel={() => { touch.current = null; setOver(false); }}
        onPointerUp={event => {
          const origin = touch.current;
          touch.current = null;
          setOver(false);
          if (!origin) return;
          if (Math.hypot(origin.x - event.clientX, origin.y - event.clientY) < 6) insert(label);
          else drop(label, event.clientX, event.clientY);
        }}
        onClick={event => { if (event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType !== "mouse") event.stopPropagation(); }}>
        <GripVertical className="size-4 text-on-surface-variant"/>
      </span>
      {used && <span aria-label="Đã chèn">✓ </span>}{label}
    </button>;
  }
  return <section className="grid items-start gap-4 lg:grid-cols-3" aria-label="Điền thông tin tự động">
    <div className="space-y-2 lg:col-span-2">
      <label className="block font-semibold" htmlFor="contract-copy">Nội dung mẫu</label>
      <textarea id="contract-copy" ref={editor} className={cn(inputClass, "h-56 py-3 leading-relaxed lg:h-96", over && "border-primary bg-primary/5")} required
        onDragOver={event => {
          if (!dragging.current) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={event => {
          if (!dragging.current) return;
          event.preventDefault();
          drop(dragging.current, event.clientX, event.clientY);
        }}
        value={readable(template)} onChange={event => { onChange(encode(event.target.value)); setMessage(""); }} />
    </div>
    <div className="space-y-3">
      <p className="font-semibold">Bắt buộc</p>
      <div className="flex flex-wrap gap-2">{requiredTags.map(key => fieldButton(names[key], template.includes("{{" + key + "}}")))}</div>
      <p className="font-semibold">Thông tin khác</p>
      <div className="flex flex-wrap gap-2">
        {[...Object.keys(names).filter(key => !requiredTags.includes(key) && (!/^phi_\d+$/.test(key) || Number(key.slice(4)) <= Math.max(3, feeCount))).map(key => names[key]), ...extra].map(label => fieldButton(label))}
        <button type="button" aria-expanded={adding} className={buttonClass} onClick={() => setAdding(!adding)}>+ Tạo thông tin mới</button>
      </div>
      {adding && <div className="space-y-2">
        <label>Tên thông tin<input className={inputClass} value={custom} maxLength={60} placeholder="Ví dụ: Số căn cước"
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); insert(custom.trim()); } }}
          onChange={e => setCustom(e.target.value)} /></label>
        <button type="button" className={buttonClass} onClick={() => insert(custom.trim())}>Chèn vào mẫu</button>
      </div>}
      <p role="status" className={cn("text-pretty", (!message || message.startsWith("Đã chèn")) && "sr-only")}>{message}</p>
    </div>
  </section>;
}

// Isolate Word styles and links from the ERP. Never execute embedded HTML.
export function ContractPage({ url, text, thumbnail = false, word = false }: {
  url?: string; text: string; thumbnail?: boolean; word?: boolean;
}) {
  const [html, setHtml] = useState("");
  const [copy, setCopy] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const response = await apiFetchResponse(url!, { signal });
      if (!word) return setCopy(await response.text());
      const { renderAsync } = await import("docx-preview");
      const root = document.createElement("div");
      await renderAsync(await response.arrayBuffer(), root, undefined, {
        renderAltChunks: false, useBase64URL: true, ignoreFonts: true, inWrapper: false,
      });
      if (signal.aborted) return;
      root.querySelectorAll("a").forEach(a => a.removeAttribute("href"));
      if (thumbnail) root.querySelectorAll("section").forEach((page, index) => { if (index) page.remove(); });
      const style = "body{margin:0;zoom:min(1,calc(100vw / 800px))}section{margin:auto}img{max-width:100%}";
      setHtml(`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;style-src 'unsafe-inline'"><style>${style}</style>${root.innerHTML}`);
    }
    void load().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [url, word, thumbnail]);
  return <div className={cn("mx-auto overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest shadow-xs",
    thumbnail ? "pointer-events-none h-20 w-16 sm:h-40 sm:w-32" : "w-full max-w-4xl")}>
    {html ? <iframe title="Xem trước hợp đồng Word" sandbox="" tabIndex={thumbnail ? -1 : 0} srcDoc={html}
      className={cn("block w-full", thumbnail ? "h-full" : "h-dvh")} /> :
      <div className={cn("whitespace-pre-wrap break-words font-sans font-normal", thumbnail ? "p-2 text-xs" : "min-h-96 p-5 text-lg leading-loose sm:p-12")}>
        {failed && !thumbnail && <p className="mb-3 font-sans text-base">Không hiển thị được bố cục Word. Dưới đây là nội dung văn bản.</p>}
        {copy ? readable(copy) : text || (failed ? "Chưa có bản xem trước" : "Đang tải mẫu…")}
      </div>}
  </div>;
}
