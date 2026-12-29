import { getAccessToken } from "../../services/authService";

export type LegalStatus = "effective" | "partially_effective" | "upcoming" | "expired" | "repealed" | "unknown";
export type LegalDocument = {
  id: string;
  symbol: string;
  title: string;
  issuingAuthority: string;
  jurisdiction: "central" | "ministry" | "local";
  province?: string;
  field?: string;
  issueDate?: string;
  effectiveDate?: string;
  expiryDate?: string;
  status: LegalStatus;
  sourceUrl: string;
};
export type LegalHealth = { documents: number; seedDocuments: number; seedChunks: number };

export type LegalSearchMatch = {
  referenceId?: string;
  snapshot?: boolean;
  score: number;
  keywordScore?: number;
  embeddingScore?: number;
  citation?: string;
  text: string;
  symbol: string;
  title: string;
  issuingAuthority: string;
  field?: string;
  status: LegalStatus;
  chapter?: string;
  article?: string;
  clause?: string;
  point?: string;
  versionNumber?: number;
  sourceUrl: string;
};

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${getAccessToken()}`,
      ...(options?.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...options?.headers,
    },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || "Không thể xử lý kho văn bản pháp luật.");
  return result as T;
}

export type Saved = {documentId:string;document?:LegalDocument;note:string;following:boolean;changed:boolean};
export type ArticleVersion = {
  number: number;
  from?: string;
  to?: string;
  state: "present" | "missing" | "same" | "changed";
};
export type Reading = {revision:string;document:LegalDocument;parts:Pick<LegalSearchMatch,"article"|"clause"|"chapter"|"point"|"text">[];
  versions:{number:number;from?:string;to?:string;current:boolean}[];related:{id:string;relation:string;title:string}[];
  current:number;snapshot:boolean};
const base="/api/v1/legal-reference";
export const legalReferenceService = {
  changes: (id: string, article: string, signal: AbortSignal) => requestJson<{
    id: string; symbol: string; article: string; title: string; clause?: string; point?: string;
    action: "amends" | "repeals" | "replaces"; effectiveDate?: string;
  }[]>(base + "/read/" + encodeURIComponent(id) + "/changes?" + new URLSearchParams({ article }),
    { signal, cache: "no-store" }),
  history: (id: string, article: string, signal: AbortSignal) => requestJson<ArticleVersion[]>(
    base + "/read/" + encodeURIComponent(id) + "/history?" + new URLSearchParams({ article }),
    { signal, cache: "no-store" },
  ),
  read:(id:string,signal:AbortSignal,version="")=>requestJson<Reading>(base+"/read/"+encodeURIComponent(id)+(version?"?version="+encodeURIComponent(version):""),{signal}),
  saved:(signal:AbortSignal)=>requestJson<Saved[]>(base+"/saved",{signal,cache:"no-store"}),
  save:(id:string,note:string,following:boolean,revision:string)=>requestJson(base+"/saved/"+encodeURIComponent(id),{method:"PUT",body:JSON.stringify({note,following,revision})}),
  health: (signal: AbortSignal) => requestJson<LegalHealth>("/api/v1/legal-reference/health", { signal }),
  list: (filters: { q: string; jurisdiction: string; status: string; offset: string }, signal: AbortSignal) =>
    requestJson<{ documents: LegalDocument[]; total: number }>("/api/v1/legal-reference/documents?" + new URLSearchParams(filters), { signal }),
  search: (input: { query: string; asOf: string; jurisdiction?: string; field?: string; authority?: string }) => requestJson<{ query: string; asOf: string; matches: LegalSearchMatch[] }>("/api/v1/legal-reference/search", { method: "POST", body: JSON.stringify(input) }),
  answer: (input: { query: string; asOf: string; jurisdiction?: string; field?: string; authority?: string }) => requestJson<{ query: string; asOf: string; answer: string; sources: LegalSearchMatch[] }>("/api/v1/legal-reference/answer", { method: "POST", body: JSON.stringify(input) }),
};
