import { useState } from "react";
import { Search, Sparkles, Upload } from "lucide-react";
import { HrStatusBadge } from "../../components/hr/HrStatusBadge";
import { cn } from "../student-management/lib/utils";
import type { GymApi } from "./api";
import { Feedback, FormDialog, messageOf, primary, secondary } from "./ui";
import RecordsPage from "./RecordsPage";

export default function KnowledgePage({ api, admin, canWrite }: { api: GymApi; admin: boolean; canWrite: boolean }) {
  const [refresh, setRefresh] = useState(0);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [documents, setDocuments] = useState<File[]>([]);
  const [topic, setTopic] = useState("Chung");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <section className="flex min-h-full flex-1 flex-col gap-3" aria-label="Kho tri thức">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant pb-2">
        <h2 className="text-balance text-sm font-semibold text-on-surface">Kho tri thức</h2>
        {admin && canWrite && <div className="flex flex-wrap gap-2">
          <button type="button" className={secondary} disabled={busy} onClick={async () => {
            setBusy(true); setError("");
            try { await api.request("/knowledge/seed-standard", "POST"); setRefresh(value => value + 1); }
            catch (cause) { setError(messageOf(cause)); }
            finally { setBusy(false); }
          }}><Sparkles className="size-3.5" aria-hidden="true" />{busy ? "Đang nạp..." : "Nạp tri thức chuẩn"}</button>
          <button type="button" className={secondary} onClick={() => setUploadOpen(true)}><Upload className="size-3.5" aria-hidden="true" />Tải file tri thức</button>
        </div>}
      </div>
      <Feedback error={error} />
      <KnowledgeSearchBar api={api} />
      <RecordsPage key={refresh} api={api} entity="knowledge" admin={admin} canWrite={admin && canWrite} embedded />
      {uploadOpen && <FormDialog title="Tải tài liệu" submitLabel="Tải lên" maxWidth="max-w-xl" dirty={documents.length > 0} onClose={() => { setUploadOpen(false); setDocuments([]); }} onSubmit={async () => {
        if (!documents.length) throw new Error("Vui lòng chọn ít nhất một tài liệu.");
        const data = new FormData(); documents.forEach(file => data.append("file", file)); data.append("topic", topic);
        await api.request("/knowledge/upload", "POST", data);
        setDocuments([]); setUploadOpen(false); setRefresh(value => value + 1);
      }}>
        <label className="block text-sm text-on-surface">Chủ đề<input className="mt-1 w-full rounded-md border border-outline-variant bg-surface-container-lowest p-2 focus:border-primary focus:outline-none" value={topic} onChange={event => setTopic(event.target.value)} /></label>
        <label className="block text-sm text-on-surface">Tài liệu (PDF, DOCX, TXT, Markdown)<input required type="file" multiple accept=".pdf,.docx,.txt,.md,.markdown" className="mt-2 block w-full text-sm" onChange={event => setDocuments(Array.from(event.target.files || []).slice(0, 10))} /></label>
        <p className="text-pretty text-xs text-on-surface-variant">Tối đa 10 tài liệu mỗi lần.</p>
      </FormDialog>}
    </section>
  );
}

function KnowledgeSearchBar({ api }: { api: GymApi }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Array<{ documentId: string; title?: string; topic: string; content: string; score: number }>>([]);
  const [searched, setSearched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setErr("");
    try {
      const res = await api.request<Array<{ documentId: string; title?: string; topic: string; content: string; score: number }>>(
        `/knowledge/search?q=${encodeURIComponent(query.trim())}&limit=5`,
        "GET",
      );
      setHits(Array.isArray(res) ? res : []);
      setSearched(true);
    } catch (cause) {
      setErr(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-2.5 rounded-md border border-outline-variant bg-surface-container-lowest p-3.5">
      <form onSubmit={runSearch} className="flex flex-wrap gap-2">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant/60" aria-hidden="true" />
          <input
            type="text"
            aria-label="Tra cứu thử trong kho tri thức"
            placeholder="VD: Ngưỡng % mỡ lý tưởng hoặc nguyên tắc thâm hụt calo..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-9 w-full rounded-md border border-outline-variant bg-surface-container-lowest pl-9 pr-3 text-xs text-on-surface focus:border-primary focus:outline-none"
          />
        </div>
        <button type="submit" disabled={busy || !query.trim()} className={cn(primary, "min-h-9")}>
          <Sparkles className="size-3.5" aria-hidden="true" />
          {busy ? "Đang tìm..." : "Tra cứu"}
        </button>
      </form>
      <Feedback error={err} />
      {searched && (
        <div className="space-y-2 pt-1">
          {hits.length === 0 ? (
            <p className="text-xs text-on-surface-variant">
              Không tìm thấy đoạn tài liệu đã xuất bản phù hợp. Hãy kiểm tra tài liệu đã được bấm Công bố chưa.
            </p>
          ) : (
            hits.map((hit, idx) => (
              <article
                key={`${hit.documentId}-${idx}`}
                className="rounded-md border border-outline-variant bg-surface-container-low/50 p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-on-surface">{hit.title || "Tài liệu tri thức"}</strong>
                  <div className="flex items-center gap-1.5">
                    <HrStatusBadge tone="info" className="normal-case">{hit.topic}</HrStatusBadge>
                    <span className="tabular-nums text-[11px] font-semibold text-primary">
                      Độ khớp {Math.min(100, Math.round(hit.score * 100))}%
                    </span>
                  </div>
                </div>
                <p className="mt-1 whitespace-pre-line text-on-surface-variant">{hit.content}</p>
              </article>
            ))
          )}
        </div>
      )}
    </section>
  );
}
