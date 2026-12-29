import { normalizeLegal, researchIndex } from "./legal-research";
import { formatAssistantTemporalValue } from "../../../../src/shared/assistant-date";

const amendment = /^sua doi bo sung mot so dieu cua ((?:bo )?luat .+)$/;
const lawName = (title: string) =>
  normalizeLegal(title).replace(/ (?:so )?\d+ \d{4} qh\d+$/, "");

type Pointer = { id: string; article: string; name: string; change: boolean };
export async function lawPointers(
  query: string,
  titles: Map<string, string>,
): Promise<Pointer[]> {
  const request = normalizeLegal(query).match(
    /^((?:bo )?luat) (?:ve )?([a-z ]+) (?:moi nhat|hien hanh)$/,
  );
  if (!request || request[2].length > 100) return [];
  const name =
    request[1] + " " + request[2].replace(/\bnghi vu\b/g, "nghia vu");
  const base: Pointer[] = [];
  for (const [id, title] of titles) {
    if (lawName(title) === name)
      base.push({ id, article: "Điều 1", name, change: false });
  }
  if (base.length > 1) return [];
  const changes: Pointer[] = [];
  for (const [id, article, heading] of (await researchIndex()).topics) {
    if (titles.has(id) && amendment.exec(normalizeLegal(heading))?.[1] === name)
      changes.push({ id, article, name, change: true });
  }
  return changes.length > 3 ? [] : [...base, ...changes];
}

type Hit = {
  referenceId?: string;
  article?: string;
  title: string;
  text: string;
  symbol: string;
  sourceUrl: string;
  effectiveDate?: string;
  snapshot?: boolean;
};
export const titleEvidence = Symbol("titleEvidence");

// The index is a pointer only. Check the published text again and never promote
// an amending law to the original or assert completeness of the snapshot.
export function verifiedHeading<T extends Hit>(p: Pointer, rows: T[]) {
  const row = rows.find(
    (r) =>
      r.referenceId === p.id &&
      r.article === p.article &&
      r.sourceUrl &&
      r.effectiveDate &&
      /\/QH\d+$/i.test(r.symbol) &&
      (p.change
        ? amendment.exec(normalizeLegal(r.text))?.[1] === p.name
        : lawName(r.title) === p.name &&
          /^(?:dieu 1 )?pham vi dieu chinh\b/.test(normalizeLegal(r.text))),
  );
  if (row) return { ...row, [titleEvidence]: p };
}

export function lawSummary<
  T extends Hit & { citation: string; [titleEvidence]?: Pointer },
>(rows: T[]) {
  const pointer = rows[0]?.[titleEvidence];
  if (!pointer || !rows.every((r) => r[titleEvidence]?.name === pointer.name))
    return;
  const lines = rows.map((r) => {
    const date = formatAssistantTemporalValue(r.effectiveDate!);
    const label = r[titleEvidence]?.change
      ? "Luật số " + r.symbol + " · " + r.article + " — " + r.text.trim()
      : r.title.includes(r.symbol)
        ? r.title
        : r.title + " (" + r.symbol + ")";
    return (
      label +
      "\nNgày hiệu lực theo danh mục là " +
      date +
      " " +
      r.citation +
      "."
    );
  });
  lines.push(
    (pointer.change
      ? "Kết quả chỉ có văn bản sửa đổi, chưa tìm thấy luật gốc. "
      : "") +
      "Chưa thể xác nhận bản mới nhất từ các nguồn này. Hãy đối chiếu văn bản hợp nhất và các sửa đổi trên Cổng thông tin Chính phủ.",
  );
  if (rows.some((r) => r.snapshot))
    lines.push(
      "Bản trích 23/07/2026 · Vietnamese Legal Documents, Thịnh Ngô (CC BY 4.0 https://creativecommons.org/licenses/by/4.0/, https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents).",
    );
  return { answer: lines.join("\n\n"), sources: rows };
}
