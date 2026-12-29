import { normalizeLegal, researchIndex } from "./legal-research";
import { formatAssistantTemporalValue } from "../../../../src/shared/assistant-date";

const amendment = /^sua doi bo sung mot so dieu cua ((?:bo )?luat .+)$/;
const lawName = (title: string) =>
  normalizeLegal(title).replace(/ (?:so )?\d+ \d{4} qh\d+$/, "");

type Pointer = {
  id: string;
  article: string;
  name: string;
  change: boolean;
  approximate?: boolean;
};
// Cache only immutable heading metadata, never a user's result or eligibility.
let headingIndex: Promise<Map<string, Pointer[]>> | undefined;
function amendments() {
  return (headingIndex ??= researchIndex()
    .then(({ topics }) => {
      const result = new Map<string, Pointer[]>();
      for (const [id, article, heading] of topics) {
        const name = amendment.exec(normalizeLegal(heading))?.[1];
        if (!name) continue;
        const group = result.get(name) ?? [];
        group.push({ id, article, name, change: true });
        result.set(name, group);
      }
      return result;
    })
    .catch((error) => {
      headingIndex = undefined;
      throw error;
    }));
}

export function titleRequest(query: string) {
  const text = normalizeLegal(query)
    .replace(
      /^(?:cho (?:toi|minh) hoi|xin hoi|toi muon (?:tra cuu|tim|biet)|tra cuu|tim giup toi) /,
      "",
    )
    .replace(/ (?:moi nhat|hien hanh|hien nay)$/, "");
  const request = text.match(
    /^((?:bo )?luat) (?:ve )?([a-z ]{2,120}(?: (?:19|20)\d{2})?)$/,
  );
  if (!request) return;
  const subject = request[2]
    .replace(/\bnghi vu\b/g, "nghia vu")
    .replace(/\bbhxh\b/g, "bao hiem xa hoi")
    .replace(/\bbhyt\b/g, "bao hiem y te")
    .replace(/\btncn\b/g, "thu nhap ca nhan")
    .replace(/\bgtgt\b/g, "gia tri gia tang");
  return request[1] + " " + subject;
}

// Only correct one omitted or extra character in a long title, and only when
// there is one candidate. Never guess an article, number, date or case fact.
function closeTitle(input: string, name: string) {
  if (
    /\d/.test(input + name) ||
    input.length < 14 ||
    Math.abs(input.length - name.length) !== 1
  )
    return false;
  const [short, long] =
    input.length < name.length ? [input, name] : [name, input];
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  return long[i] !== " " && short.slice(i) === long.slice(i + 1);
}

export async function lawPointers(
  query: string,
  titles: Map<string, string>,
): Promise<Pointer[]> {
  const input = titleRequest(query);
  if (!input) return [];
  const groups = new Map<string, Pointer[]>();
  for (const [id, title] of titles) {
    const name = lawName(title);
    if (!/^(?:bo )?luat /.test(name) || /\b(?:sua doi|bo sung)\b/.test(name))
      continue;
    const group = groups.get(name) ?? [];
    group.push({ id, article: "Điều 1", name, change: false });
    groups.set(name, group);
  }
  for (const [name, changes] of await amendments()) {
    const eligible = changes.filter((p) => titles.has(p.id));
    if (eligible.length)
      groups.set(name, [...(groups.get(name) ?? []), ...eligible]);
  }
  let hits = groups.get(input);
  if (!hits) {
    const near = [...groups.keys()].filter((name) => closeTitle(input, name));
    if (near.length !== 1) return [];
    hits = groups.get(near[0])!.map((p) => ({ ...p, approximate: true }));
  }
  if (
    hits.filter((p) => !p.change).length > 1 ||
    hits.filter((p) => p.change).length > 3
  )
    return [];
  return hits;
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
        : lawName(r.title) === p.name && Boolean(r.text.trim())),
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
  if (pointer.approximate)
    lines.unshift(
      "Tên gần nhất trong kho được liệt kê dưới đây. Bạn hãy kiểm tra lại tên văn bản.",
    );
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
