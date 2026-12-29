import { formatAssistantTemporalValue } from "../../../../src/shared/assistant-date";
import { scopeExcerpt } from "./legal-claims";
import { normalizeLegal, researchIndex } from "./legal-research";
import { pairedEvidence } from "./legal-paired";

type Source = {
  [pairedEvidence]?: boolean;
  citation: string;
  referenceId?: string;
  symbol: string;
  title: string;
  sourceUrl: string;
  article?: string;
  clause?: string;
  point?: string;
  effectiveDate?: string;
  text: string;
  snapshot?: boolean;
};

function cited<T extends Source>(answer: string, sources: T[]) {
  const refs = new Set(answer.match(/\[\d+\]/g));
  const used = sources.filter((row) => refs.has(row.citation));
  if (!refs.size || used.length !== refs.size || used.some((row) => !row.sourceUrl)) return;
  const notice = used.some((row) => row.snapshot)
    ? "\n\nBản trích 23/07/2026 · Vietnamese Legal Documents, Thịnh Ngô (CC BY 4.0 https://creativecommons.org/licenses/by/4.0/, https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents). Cần đối chiếu các sửa đổi sau ngày này."
    : "";
  return { answer: answer + notice, sources: used };
}

// Return a scope excerpt only for an identification question. Never decide
// eligibility, liability or future applicability based on the document title.
function identification<T extends Source>(query: string, sources: T[]) {
  const q = normalizeLegal(query);
  if (
    !/^(?:(?:cho toi hoi|xin hoi) )?(?:(?:bo )?luat (?:nao|gi)|van ban (?:phap luat )?nao) (?:quy dinh|dieu chinh|ve) /.test(
      q,
    ) ||
    /\b(?:va|hay|hoac|thu tuc|ho so|dieu kien|toi|co phai|co can|duoc khong|xu phat|vi pham|truong hop|neu|cua toi|mien|ngoai le|bao nhieu|nhu the nao|tai sao|hieu luc|cau hoi tiep)\b/.test(
      q,
    )
  )
    return;
  const scope = scopeExcerpt(query, sources);
  if (!scope) return;
  const row = scope.source;
  if (!row.effectiveDate || !/\/QH\d+$/i.test(row.symbol) || !row.text.trim()) return;
  const ref = row.citation;
  const title = row.title.includes(row.symbol) ? row.title : row.title + " (" + row.symbol + ")";
  const excerpt = row.text.replace(/^(?:Điều 1[.:]?\s*)?Phạm vi điều chỉnh[.:]?\s*/iu, "").trim();
  if (!excerpt || /[:;]$/.test(excerpt)) return;
  const effect = sources.find(
    (s) =>
      s.article &&
      s.effectiveDate === row.effectiveDate &&
      /^luat nay co hieu luc thi hanh tu ngay /.test(normalizeLegal(s.text)),
  );
  const provisions = sources.filter(
    (s) =>
      effect &&
      s.article === effect.article &&
      !s.point &&
      /\bco hieu luc thi hanh tu ngay /.test(normalizeLegal(s.text)) &&
      s.text.length < 500 &&
      s.text.trim().endsWith("."),
  );
  const effectiveText =
    effect && provisions.includes(effect)
      ? [effect.article + " về hiệu lực", ...provisions.map((s) => "“" + s.text.trim() + "” " + s.citation)].join("\n")
      : "Ngày hiệu lực của văn bản theo danh mục là " +
        formatAssistantTemporalValue(row.effectiveDate) +
        " " +
        ref +
        ".";
  const answer = [
    "Văn bản liên quan là " + title + " " + ref + ".",
    "Điều 1 quy định phạm vi điều chỉnh như sau\n“" + excerpt + "” " + ref,
    effectiveText,
    "Cần kiểm tra các sửa đổi, ngoại lệ và quy định chuyển tiếp tại thời điểm áp dụng.",
  ];
  return cited(answer.join("\n\n"), sources);
}

function amendmentText(row: Source) {
  const match = row.text.trim().match(/^Sửa đổi,?\s+bổ sung khoản (\d+) như sau:\s*[“"]?(\d+)\.\s*([\s\S]+)$/iu);
  if (!match || match[1] !== match[2]) return;
  const text = match[3].replace(/[”"]\.?$/u, "").trim();
  // Use a whole standalone sentence for an introductory paragraph followed
  // by a list. A colon or semicolon alone is never a complete rule.
  const sentence = text.match(/^(.+?[.!?])(?:\s+(?=\p{Lu})|$)/u)?.[1];
  if (!sentence || sentence.length > 700 || /\[\d+\]/.test(sentence)) return;
  return { clause: match[1], sentence, partial: sentence.length < text.length };
}

export async function sourceSummary<T extends Source>(query: string, sources: T[]) {
  if (!sources.length) return;
  if (!sources.every((row) => row[pairedEvidence])) return identification(query, sources);
  const question = normalizeLegal(query);
  const pair = question.match(/^(?:(?:cho toi hoi|xin hoi) )?quy dinh (?:moi(?: nhat)?|hien hanh) ve (.+?) va (.+)$/);
  if (!pair) return;
  const [first, second] = sources;
  if (
    !first?.referenceId ||
    !second?.referenceId ||
    first.referenceId !== second.referenceId ||
    first.sourceUrl !== second.sourceUrl ||
    first.article === second.article
  )
    return;
  const { topics, links } = await researchIndex();
  const headings = topics.filter(([id]) => id === first.referenceId);
  const sections: string[] = [];
  const anchors = [first, second];
  for (const [i, base] of anchors.entries()) {
    const heading = headings.find(([, article]) => article === base.article)?.[2];
    const subject = pair[i + 1].replace(/^dang ky /, "");
    if (
      !heading ||
      !["dieu kien dang ky " + subject, "dieu kien " + subject].includes(normalizeLegal(heading)) ||
      base.clause !== "1" ||
      base.point ||
      !base.text.trim() ||
      !/[.!?]$/.test(base.text.trim()) ||
      base.text.length > 850
    )
      return;
    const rules = sources.filter(
      (row) =>
        row.referenceId === first.referenceId &&
        row.article === base.article &&
        !row.point &&
        row.clause &&
        row.text.length <= 850 &&
        /[.!?]$/.test(row.text.trim()) &&
        (row === base || /(?:^thoi han |\bkhong duoc )/.test(normalizeLegal(row.text))),
    );
    sections.push(
      heading +
        " · " +
        base.article +
        "\n" +
        rules.map((row) => "“" + row.text.trim() + "” " + row.citation).join("\n"),
    );
  }
  const edits = sources.filter((row) => row.referenceId !== first.referenceId);
  const parent = edits.find((row) => !row.point && row.clause);
  if (
    !parent?.referenceId ||
    !parent.article ||
    !parent.effectiveDate ||
    !links[parent.referenceId]?.some(([id]) => id === first.referenceId) ||
    edits.some(
      (row) =>
        row.referenceId !== parent.referenceId ||
        row.sourceUrl !== parent.sourceUrl ||
        row.article !== parent.article ||
        row.clause !== parent.clause ||
        row.effectiveDate !== parent.effectiveDate,
    )
  )
    return;
  const target = normalizeLegal(parent.text).match(/^sua doi bo sung mot so khoan cua dieu (\d+[a-z]?) nhu sau$/)?.[1];
  if (!target || !anchors.some((row) => row.article === "Điều " + target)) return;
  const changes: string[] = [];
  for (const row of edits) {
    if (!row.point || !/^sua doi bo sung khoan /.test(normalizeLegal(row.text))) continue;
    const parsed = amendmentText(row);
    if (!parsed) return;
    changes.push(
      "Khoản " +
        parsed.clause +
        (parsed.partial ? " (trích một phần)" : "") +
        "\n“" +
        parsed.sentence +
        "” " +
        parent.citation +
        row.citation,
    );
  }
  if (!changes.length) return;
  const intro =
    first.title +
    " " +
    first.citation +
    second.citation +
    ". " +
    (parent.symbol.startsWith("Luật") ? parent.symbol : "Luật số " + parent.symbol) +
    " sửa đổi một số khoản của Điều " +
    target +
    ", có ngày hiệu lực theo danh mục là " +
    formatAssistantTemporalValue(parent.effectiveDate) +
    " " +
    parent.citation +
    ".";
  return cited(
    [
      intro,
      ...sections,
      "Nội dung sửa đổi tại Điều " + target + " " + parent.citation,
      ...changes,
      "Đây là các đoạn liên quan trong kho. Cần đối chiếu toàn văn để xác định đầy đủ các trường hợp và ngoại lệ.",
    ].join("\n\n"),
    sources,
  );
}
