// Search hints only. No dates, article IDs, legal conclusions or user facts
// are supplied by these rules. The original request goes to the answer verifier.
export function spokenTerms(text: string) {
  return text
    .replace(/\b(?:ko|khg|khongg)\b/g, "khong")
    .replace(/\bk(?= (?:dc|duoc|phai|co|can|cho|lam|biet)|$)/g, "khong")
    .replace(/\b(?:dc|duocj)\b/g, "duoc")
    .replace(/\bcty\b/g, "cong ty")
    .replace(/\bcccd\b/g, "the can cuoc")
    .replace(/\b(?:chay|lai) oto\b/g, "lai xe o to")
    .replace(/\b(?:dau|do) (?:o to|oto|xe hoi|xe may)\b/g, "do xe")
    .replace(
      /\b(?:di lam|lam|xin) (?:giay )?(khai sinh|khai tu)\b/g,
      "dang ky $1",
    )
    .replace(/\bdi (khai sinh|khai tu)\b/g, "dang ky $1")
    .replace(
      /\b(?:lay lai|rut lai|rut) (?:la )?don (khieu nai|to cao|khoi kien)\b/g,
      "rut $1",
    )
    .replace(
      /\b(?:nguoi nao|ai) (?:se |can |phai )?(?:di )?chiu trach nhiem\b/g,
      "trach nhiem",
    )
    .replace(/\b(?:bao nhieu|may) tuoi\b/g, "do tuoi")
    .replace(/\b(?:di )?doi the can cuoc\b/g, "cap doi the can cuoc");
}

type Topic = [string, string, string];
type Facet = [RegExp, RegExp];
const facets: Facet[] = [
  [/\b(?:do tuoi|tuoi nao|tuoi thi)\b/, /^do tuoi /],
  [
    /\b(?:ai phai|ai co trach nhiem|trach nhiem|ai lam)\b/,
    /^(?:thoi han va )?trach nhiem /,
  ],
  [
    /\b(?:o dau|cho nao|den dau|co quan nao)\b/,
    /^(?:tham quyen|noi lam thu tuc|dia diem) /,
  ],
  [
    /\b(?:ho so|giay to|can nop gi|mang theo gi|chuan bi gi)\b/,
    /^(?:ho so|thu tuc|trinh tu thu tuc) /,
  ],
  [
    /\b(?:may ngay|bao nhieu ngay|bao lau|cham nhat|han chot)\b/,
    /^(?:thoi han|trach nhiem) /,
  ],
  [/\b(?:dieu kien|can dap ung|duoc phep)\b/, /^dieu kien /],
];

// Find the longest concrete action shared by the request and the heading.
// Require a single document, and don't narrow cases with competing scopes.
export function spokenHeading(
  text: string,
  topics: Topic[],
  headings: string[],
  allowed: Set<string>,
) {
  if (
    /\b(?:nuoc ngoai|ngoai quoc|ngoai le|mien|phat|vi pham|phi|le phi|tham nhung|tranh chap|boi thuong|so sanh|phan biet|va|hoac|khong phai|bi tu choi|cap lai|sua doi|bo sung|bai bo|thay the|qua han|tre han|cau hoi tiep)\b/.test(
      text,
    )
  )
    return;
  // "Tìm quy định ở đâu" asks for a citation, not a receiving office.
  // Do not turn an exact statutory heading or a facility into a personal action.
  if (
    text.length > 480 ||
    /\b(?:can cu phap ly|quy dinh|dieu luat|van ban|chinh sach|nhiem vu|quyen han|quan ly nha nuoc|hoat dong|bo nhiem|trach nhiem gi|bai do xe|tram dung|diem dung|dich vu)\b/.test(
      text,
    )
  )
    return;
  const matches = facets.filter(([pattern]) => pattern.test(text));
  if (matches.length > 1) return;
  const facet = matches[0]?.[1];
  const direct = /\b(?:rut (?:khieu nai|to cao|khoi kien)|do xe)\b/.exec(
    text,
  )?.[0];
  if (!facet && !direct) return;
  if (
    /\b(?:khong duoc|thu hoi|xoa|huy bo|that lac|mat the|gia mao|lam gia)\b/.test(
      text,
    )
  )
    return;
  const words = text.split(" ");
  if (words.length > 24) return;
  const actions = new Set<string>();
  for (let i = 0; i < words.length; i++) {
    if (
      !/^(?:dang|cap|gia|nhan|nop|chuyen|khai|giai|cong|chung|xin|huy|doi|lam|hoan|rut|do)$/.test(
        words[i],
      )
    )
      continue;
    for (let n = 3; n <= 8 && i + n <= words.length; n++) {
      const phrase = words.slice(i, i + n).join(" ");
      if (
        /^(?:dang ky|giai quyet|gia han|cong chung|chung thuc|khai bao|cap doi) (?:cho|ve|tai|o|cua|doi|khai|thuong|tam|cac|mot|nhung)$/.test(
          phrase,
        )
      )
        continue;
      actions.add(phrase);
    }
  }
  if (direct) actions.add(direct);
  if (!actions.size) return;
  const hits: { id: string; article: string; phrase: string }[] = [];
  for (let i = 0; i < topics.length; i++) {
    const [id, article] = topics[i];
    const heading = headings[i];
    if (
      !allowed.has(id) ||
      /\b(?:nuoc ngoai|ngoai quoc|sua doi|bo sung|bai bo)\b/.test(heading)
    )
      continue;
    if (facet && !facet.test(heading)) continue;
    if (
      !facet &&
      direct &&
      !(
        heading === direct ||
        heading.startsWith(direct + " ") ||
        (heading.endsWith(" " + direct) && heading.split(" ").length <= 4)
      )
    )
      continue;
    for (const phrase of actions) {
      if ((" " + heading + " ").includes(" " + phrase + " "))
        hits.push({ id, article, phrase });
    }
  }
  const best = hits.sort((a, b) => b.phrase.length - a.phrase.length)[0];
  if (
    !best ||
    hits.some(
      (h) =>
        !best.phrase.includes(h.phrase) ||
        (h.id !== best.id && h.phrase === best.phrase),
    )
  )
    return;
  const articles = [
    ...new Set(
      hits.filter((h) => h.phrase === best.phrase).map((h) => h.article),
    ),
  ];
  if (articles.length > 2) return;
  return { ids: [best.id], articles, listArticle: true };
}
