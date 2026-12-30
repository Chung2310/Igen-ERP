import { useEffect, useState, type FormEvent } from "react";
import {Reader, SavedLibrary, useSavedLibrary} from "./LegalReader";
import {inputClass, panelClass, secondaryButtonClass, dateLabel} from "./legalStyles";
import { Bookmark, ExternalLink, FileText, Layers, RotateCcw, Search } from "lucide-react";
import { ErpRefreshButton } from "../../components/common/ErpRefreshButton";
import { ModuleNavigation, ModuleNavigationButton } from "../../components/common/ModuleNavigation";
import { primaryCreateButtonClass } from "../../components/common/primaryCreateButton";
import { StyledSelect } from "../../components/common/StyledSelect";
import { HrEmptyIllustration } from "../../components/hr/HrEmptyIllustration";
import { HrStatusBadge } from "../../components/hr/HrStatusBadge";
import "../../components/hr/HrDepartmentManager.css";
import { cn } from "../student-management/lib/utils";
import { legalReferenceService, type LegalDocument, type LegalHealth, type LegalSearchMatch, type LegalStatus } from "./legalReferenceService";

type Section = "documents" | "search" | "saved" | "read";

const statusLabels: Record<LegalStatus, string> = {
  effective: "Còn hiệu lực",
  partially_effective: "Còn hiệu lực một phần",
  upcoming: "Chưa có hiệu lực",
  expired: "Hết hiệu lực",
  repealed: "Đã bị bãi bỏ",
  unknown: "Chưa xác định",
};

const statusTones: Record<LegalStatus, "success" | "info" | "violet" | "warning" | "danger" | "neutral"> = {
  effective: "success",
  partially_effective: "info",
  upcoming: "violet",
  expired: "warning",
  repealed: "danger",
  unknown: "neutral",
};

const jurisdictionLabels = { central: "Trung ương", ministry: "Bộ, ngành", local: "Địa phương" } as const;

const jurisdictionOptions = [
  { value: "", label: "Tất cả phạm vi" },
  ...Object.entries(jurisdictionLabels).map(([value, label]) => ({ value, label })),
];

const statusOptions = [
  { value: "", label: "Tất cả trạng thái" },
  ...Object.entries(statusLabels).map(([value, label]) => ({ value, label })),
];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-xs font-normal text-on-surface-variant"><span>{label}</span>{children}</label>;
}

export default function LegalReferencePage() {
  const [reading,setReading]=useState("");
  const [initial, setInitial] = useState<{ article?: string; version?: number; snapshot?: boolean }>();
  const [returnSection, setReturnSection] = useState<Section>("documents");
  const open = (id: string, article?: string, version?: number, snapshot?: boolean) => {
    if (section !== "read") setReturnSection(section);
    setInitial({ article, version, snapshot });
    setReading(id);
    setSection("read");
  };
  const library = useSavedLibrary();
  const changed = library.list?.filter((item) => item.changed).length ?? 0;
  const [section, setSection] = useState<Section>("documents");
  const [health, setHealth] = useState<LegalHealth | null>(null);
  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [jurisdictionFilter, setJurisdictionFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [searchForm, setSearchForm] = useState({ query: "", asOf: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }), jurisdiction: "", field: "", authority: "" });
  const [searchResults, setSearchResults] = useState<LegalSearchMatch[]>([]);
  const [generatedAnswer, setGeneratedAnswer] = useState("");
  const [answering, setAnswering] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searched, setSearched] = useState(false);

  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [reload, setReload] = useState(0);
  const loadData = () => setReload(value => value + 1);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setLoadError("");
    const timer = window.setTimeout(async () => {
      try {
        const [stats, result] = await Promise.all([
          legalReferenceService.health(signal),
          legalReferenceService.list({ q: query, jurisdiction: jurisdictionFilter, status: statusFilter, offset: String(offset) }, signal),
        ]);
        if (signal.aborted) return;
        setHealth(stats);
        setTotal(result.total);
        setDocuments(result.documents);
        if (offset && offset >= result.total) setOffset(0);
      } catch {
        if (!signal.aborted) {
          setHealth(null);
          setDocuments([]);
          setTotal(0);
          setLoadError("Không thể tải kho văn bản dùng chung.");
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }, query ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, jurisdictionFilter, statusFilter, offset, reload]);
  const hasDocumentFilters = Boolean(query.trim() || jurisdictionFilter || statusFilter);
  const questionTooLong = searchForm.query.trim().length > 3000;
  const cannotSearch = busy || questionTooLong || !searchForm.query.trim();

  async function runSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cannotSearch) return;
    setBusy(true); setAnswering(false); setSearchError(""); setGeneratedAnswer(""); setSearched(true);
    try { const result = await legalReferenceService.search(searchForm); setSearchResults(result.matches); }
    catch (error) { setSearchError(error instanceof Error ? error.message : "Không thể tra cứu văn bản."); setSearchResults([]); }
    finally { setBusy(false); }
  }

  async function runAnswer() {
    if (cannotSearch) return;
    setBusy(true); setAnswering(true); setSearchError(""); setGeneratedAnswer(""); setSearched(true);
    try {
      const result = await legalReferenceService.answer(searchForm);
      setGeneratedAnswer(result.answer);
      setSearchResults(result.sources);
    } catch (error) { setSearchError(error instanceof Error ? error.message : "Không thể tạo câu trả lời có trích dẫn."); setSearchResults([]); }
    finally { setBusy(false); setAnswering(false); }
  }


  const sectionTitle = section==="saved"?"Đã lưu":section==="read"?"Đọc văn bản":section === "documents" ? "Kho văn bản pháp luật dùng chung" : "Tra cứu văn bản pháp luật";
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface text-on-surface">
      <ModuleNavigation label="Khu vực văn bản pháp luật" activeValue={section}>
        <ModuleNavigationButton active={section === "documents"} icon={<FileText />} preferProvidedIcon onClick={() => setSection("documents")}>
          Văn bản
        </ModuleNavigationButton>
        <ModuleNavigationButton active={section === "search"} icon={<Search />} preferProvidedIcon onClick={() => setSection("search")}>
          Tra cứu
        </ModuleNavigationButton>
        <ModuleNavigationButton active={section==="saved"} icon={<Bookmark/>} preferProvidedIcon onClick={()=>setSection("saved")}><span aria-live="polite" className="tabular-nums">Đã lưu{changed > 0 ? " (" + changed + " thay đổi)" : ""}</span></ModuleNavigationButton>
      </ModuleNavigation>

      <div key={section+reading} className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto px-2 pb-3 pt-1 lg:px-0">
        <h1 className="sr-only">{sectionTitle}</h1>

        {loadError && (
          <div role="alert" className={cn(panelClass, "flex flex-wrap items-center justify-between gap-3 border-error/30")}>
            <p className="text-pretty text-sm text-error">{loadError}</p>
            <button type="button" onClick={() => void loadData()} className={secondaryButtonClass}>Thử lại</button>
          </div>
        )}

        {section==="documents"&&<>
        <section className="grid grid-cols-1 gap-3 md:grid-cols-3" aria-label="Tình trạng kho">
          {[

            { label: "Văn bản dùng chung", value: health?.documents, Icon: FileText, tone: "total" },
            { label: "Văn bản ban đầu", value: health?.seedDocuments, Icon: Layers, tone: "active" },
            { label: "Đoạn ban đầu", value: health?.seedChunks, Icon: Search, tone: "employees" },
          ].map(({ label, value, Icon, tone }) => (
            <article key={label} className={cn("hr-department-stat-card flex min-w-0 items-center justify-between gap-3 rounded-md p-3 text-on-primary shadow-xs", `hr-department-stat-card--${tone}`)}>
              <div className="min-w-0">
                <p className="text-pretty text-xs font-medium" title={label}>{label}</p>
                <p className="mt-1 tabular-nums text-xl font-semibold leading-tight">{loading ? "—" : value?.toLocaleString("vi-VN") ?? "—"}</p>
              </div>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-on-primary/15">
                <Icon className="size-5" aria-hidden="true" />
              </span>
            </article>
          ))}
        </section>

        <p className="text-pretty text-xs text-on-surface-variant">
          Kho dùng chung do SuperAdmin quản lý. Dữ liệu ban đầu ngày 23/07/2026 trích từ{" "}
          <a className="underline" href="https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents">Vietnamese Legal Documents</a> của Thịnh Ngô (CC BY 4.0).
        </p>
        </>}
        {section==="saved"&&<SavedLibrary library={library} open={open}/>}
        {section==="read"&&<Reader onSaved={library.reload} key={reading + initial?.article} initial={initial} id={reading} open={open} close={()=>setSection(returnSection)} ask={q=>{
          setSearchForm(f=>({...f,query:q,field:"",authority:"",jurisdiction:""}));setSearched(false);
          setGeneratedAnswer("");setSearchResults([]);setSearchError("");setSection("search");
        }}/>}
        {section === "documents" && (
          <section className={cn(panelClass, "space-y-3")} aria-labelledby="legal-documents-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <label className="relative min-w-52 flex-1 sm:max-w-md">
                  <span className="sr-only">Tìm văn bản</span>
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" aria-hidden="true" />
                  <input type="search" className={cn(inputClass, "pl-9")} value={query} onChange={(event) => { setOffset(0); setQuery(event.target.value); }} placeholder="Tìm số ký hiệu, tên hoặc cơ quan ban hành…" />
                </label>
                <StyledSelect appearance="erp" ariaLabel="Lọc theo phạm vi" value={jurisdictionFilter} onChange={value => { setOffset(0); setJurisdictionFilter(value); }} options={jurisdictionOptions} className="h-9 min-h-9 w-44 border-outline-variant" />
                <StyledSelect appearance="erp" ariaLabel="Lọc theo trạng thái" value={statusFilter} onChange={value => { setOffset(0); setStatusFilter(value); }} options={statusOptions} className="h-9 min-h-9 w-48 border-outline-variant" />
                {hasDocumentFilters && (
                  <button type="button" onClick={() => { setOffset(0); setQuery(""); setJurisdictionFilter(""); setStatusFilter(""); }} className={secondaryButtonClass}>
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    <span>Đặt lại</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="legal-documents-title" className="sr-only">Danh mục văn bản</h2>
                <span className="whitespace-nowrap tabular-nums text-xs text-on-surface-variant">{loading ? "—" : `${total.toLocaleString("vi-VN")} văn bản`}</span>
                <ErpRefreshButton onClick={() => void loadData()} loading={loading} />
              </div>
            </div>

            {loading ? (
              <p role="status" className="py-10 text-center text-sm text-on-surface-variant">Đang tải văn bản…</p>
            ) : loadError ? null : documents.length === 0 ? (
              <div className="flex flex-col items-center rounded-md border border-outline-variant bg-surface-container-lowest px-4 py-8 text-center">
                <HrEmptyIllustration kind={hasDocumentFilters ? "search" : "contract"} />
                <p className="mt-2 text-pretty text-sm text-on-surface-variant">
                  {hasDocumentFilters ? "Không tìm thấy văn bản phù hợp với bộ lọc hiện tại." : "Kho chung chưa có văn bản. Hãy liên hệ quản trị viên."}
                </p>
                {hasDocumentFilters ? (
                  <button type="button" onClick={() => { setOffset(0); setQuery(""); setJurisdictionFilter(""); setStatusFilter(""); }} className={cn(secondaryButtonClass, "mt-3")}>
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    <span>Đặt lại bộ lọc</span>
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-md border border-outline-variant">
                <table className="w-full min-w-3xl border-collapse text-left text-sm">
                  <thead className="bg-surface-container-low text-xs text-on-surface-variant">
                    <tr>
                      {["Số, ký hiệu / Tên văn bản", "Cơ quan ban hành", "Ngày hiệu lực", "Trạng thái", "Thao tác"].map((heading) => (
                        <th key={heading} scope="col" className="px-3 py-2.5 font-medium">{heading}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-outline-variant">
                    {documents.map((document) => (
                      <tr key={document.id} className="align-top hover:bg-surface-container-low/60">
                        <td className="max-w-[360px] px-3 py-2.5">
                          <button type="button" className={secondaryButtonClass} onClick={()=>open(document.id)}>Đọc · {document.symbol}</button>
                          <p className="mt-0.5 line-clamp-2 text-pretty text-xs text-on-surface-variant" title={document.title}>{document.title}</p>
                        </td>
                        <td className="max-w-56 px-3 py-2.5 text-pretty text-on-surface">{document.issuingAuthority}</td>
                        <td className="px-3 py-2.5 tabular-nums text-on-surface-variant">{dateLabel(document.effectiveDate)}</td>
                        <td className="px-3 py-2.5">
                          <HrStatusBadge tone={statusTones[document.status]}>{statusLabels[document.status]}</HrStatusBadge>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {document.sourceUrl && (
                              <a aria-label={"Mở nguồn " + document.symbol} href={document.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1 rounded-md border border-outline-variant bg-surface-container-lowest px-2 text-xs text-primary hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary">
                                <ExternalLink className="size-3.5" aria-hidden="true" />
                                <span>Nguồn</span>
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!loading && total > 50 && (
              <nav aria-label="Phân trang văn bản" className="flex flex-wrap items-center justify-end gap-2 text-sm">
                <button type="button" className={secondaryButtonClass} disabled={!offset} onClick={() => setOffset(offset - 50)}>Trang trước</button>
                <span role="status" className="tabular-nums">{offset + 1}–{offset + documents.length} / {total.toLocaleString("vi-VN")}</span>
                <button type="button" className={secondaryButtonClass} disabled={offset + documents.length >= total} onClick={() => setOffset(offset + 50)}>Trang sau</button>
              </nav>
            )}
          </section>
        )}
        {section === "search" && (
          <section className={cn(panelClass, "space-y-4")} aria-labelledby="legal-search-title">
            <h2 id="legal-search-title" className="sr-only">Tra cứu theo thời điểm áp dụng</h2>
            <form onSubmit={(event) => void runSearch(event)} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <Field label="Nội dung cần tra cứu">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" aria-hidden="true" />
                  <input type="search" className={cn(inputClass, "pl-9")} required
                    aria-invalid={questionTooLong}
                    aria-describedby={questionTooLong ? "legal-query-error" : "legal-answer-help"}
                    placeholder="Nhập từ khóa hoặc câu hỏi…" value={searchForm.query} onChange={(event) => setSearchForm((current) => ({ ...current, query: event.target.value }))} />
                </div>
              </Field>
              <Field label="Tra cứu tại ngày">
                <input className={cn(inputClass, "tabular-nums")} type="date" required value={searchForm.asOf} onChange={(event) => setSearchForm((current) => ({ ...current, asOf: event.target.value }))} />
              </Field>
              <div className="grid min-w-0 gap-1.5 text-xs font-normal text-on-surface-variant">
                <span>Phạm vi</span>
                <StyledSelect appearance="erp" ariaLabel="Phạm vi tra cứu" value={searchForm.jurisdiction} onChange={(value) => setSearchForm((current) => ({ ...current, jurisdiction: value }))} options={jurisdictionOptions} className="h-9 min-h-9 w-full border-outline-variant" />
              </div>
              <Field label="Lĩnh vực">
                <input className={inputClass} value={searchForm.field} onChange={(event) => setSearchForm((current) => ({ ...current, field: event.target.value }))} />
              </Field>
              <Field label="Cơ quan ban hành">
                <input className={inputClass} value={searchForm.authority} onChange={(event) => setSearchForm((current) => ({ ...current, authority: event.target.value }))} />
              </Field>
              <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-5">
                <button type="submit" disabled={cannotSearch} className={cn(primaryCreateButtonClass, "min-h-9 rounded-md")}>
                  <Search className="size-3.5" aria-hidden="true" />
                  <span>{busy && !answering ? "Đang tra cứu…" : "Tra cứu"}</span>
                </button>
                <button type="button" onClick={() => void runAnswer()} disabled={cannotSearch} aria-describedby="legal-answer-help" className={cn(secondaryButtonClass, "text-primary")}>
                  {answering ? "Đang tổng hợp…" : "Trả lời có trích dẫn"}
                </button>
              </div>
            </form>

            {questionTooLong && (
              <p id="legal-query-error" role="alert" className="text-pretty text-sm text-error">
                Vui lòng rút gọn câu hỏi còn tối đa 3.000 ký tự, giữ lại những điều kiện quan trọng.
              </p>
            )}
            <p id="legal-answer-help" className="text-pretty text-xs text-on-surface-variant">Bạn có thể nêu tình huống, thời điểm và địa phương liên quan trong tối đa 3.000 ký tự. Tránh nhập thông tin định danh.</p>
            {searchError && <p role="alert" className="rounded-md border border-error/30 bg-surface-container-lowest p-3 text-sm text-error">{searchError}</p>}

            {generatedAnswer && (
              <div role="status" aria-live="polite" className="rounded-md border border-primary/30 bg-primary/5 p-4">
                <h3 className="text-balance text-sm font-semibold text-on-surface">Trả lời theo kho văn bản dùng chung</h3>
                <p className="mt-2 whitespace-pre-wrap text-pretty text-sm leading-6 text-on-surface">{generatedAnswer.split(/(\[\d+\])/g).map((part,i)=>searchResults.some(s=>s.citation===part)?
                  <a key={i} href={"#legal-source-"+part.replace(/\D/g,"")} className="font-semibold underline" aria-label={"Đến nguồn "+part}>{part}</a>:part.replaceAll("**",""))}</p>
                <p className="mt-2 text-xs text-on-surface-variant">Ngày áp dụng được tra cứu: {dateLabel(searchForm.asOf)}. Các mã [n] trong câu trả lời tương ứng với nguồn bên dưới.</p>
              </div>
            )}

            {searched && !busy && !searchError && searchResults.length === 0 && (
              <div className="flex flex-col items-center rounded-md border border-outline-variant bg-surface-container-lowest px-4 py-8 text-center">
                <HrEmptyIllustration kind="search" />
                <p className="mt-2 text-pretty text-sm text-on-surface-variant">Không tìm thấy đoạn phù hợp. Hãy đổi từ khóa hoặc ngày tra cứu.</p>
              </div>
            )}

            {!busy && searchResults.length > 0 && (
              <ol className="space-y-3">
                {searchResults.map((match, index) => (
                  <li id={"legal-source-"+(match.citation?.replace(/\D/g,"") || index+1)} key={`${match.symbol}-${match.article}-${match.clause}-${index}`} className="rounded-md border border-outline-variant bg-surface-container-lowest p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-on-surface">{match.citation && <span className="mr-1 text-primary">{match.citation}</span>}{match.symbol} · {match.title}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                          <span>{match.issuingAuthority}{match.field ? ` · ${match.field}` : ""}</span>
                          <HrStatusBadge tone={statusTones[match.status]}>{statusLabels[match.status]}</HrStatusBadge>
                        </div>
                      </div>
                      {match.sourceUrl && (
                        <a href={match.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1 rounded-md border border-outline-variant px-2 text-xs text-primary hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary">
                          <ExternalLink className="size-3.5" aria-hidden="true" />
                          <span>Mở văn bản nguồn</span>
                        </a>
                      )}
                    </div>
                    <p className="mt-3 text-sm font-medium text-on-surface">
                      {[match.chapter, match.article, match.clause && `Khoản ${match.clause}`, match.point && `Điểm ${match.point}`].filter(Boolean).join(" · ") || "Vị trí chưa xác định"}
                      {match.versionNumber ? ` · Bản ${match.versionNumber}` : ""}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-pretty text-sm leading-6 text-on-surface-variant">{match.text}</p>
                    {match.referenceId && (
                      <button type="button" className={cn(secondaryButtonClass, "mt-2")}
                        aria-label={["Đọc", match.article || "văn bản", match.symbol].join(" ")}
                        onClick={() => open(match.referenceId!, match.article, match.versionNumber, !!match.snapshot)}>
                        Đọc {match.article || "văn bản"}
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
