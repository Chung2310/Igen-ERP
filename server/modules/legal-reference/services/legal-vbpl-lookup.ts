import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import type { ReviewRecord } from "./legal-approved";

type Candidate = Pick<
  ReviewRecord,
  | "_id"
  | "symbol"
  | "issueDate"
  | "issuingAuthority"
  | "partial"
  | "sourceCheck"
>;
export const validPublicId =
  /^(?:\d{1,12}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/i;
const key = (value: unknown) =>
  typeof value === "string"
    ? value.normalize("NFC").toUpperCase().replace(/\s/g, "")
    : "";
// Older public catalogues spell Đ with the Icelandic letter eth. Do not
// strip arbitrary punctuation, fold Latin D or simplify document text.
export const symbolKey = (value: unknown) =>
  key(value).replace(/Ð/g, "Đ").replace(/[–‑]/g, "-");

let ids: Promise<Map<string, string>> | undefined;
export function supplementalIds() {
  return (ids ??= readFile("server/assets/legal/vbpl-hints-20260723.json.gz")
    .then((bytes) => {
      const entries = Object.entries<string>(
        JSON.parse(gunzipSync(bytes).toString()),
      );
      if (
        !entries.length ||
        entries.some(
          ([id, ref]) => !/^legacy:\d+$/.test(id) || !validPublicId.test(ref),
        )
      )
        throw new Error("Invalid supplemental VBPL hints");
      return new Map(entries);
    })
    .catch((e) => {
      ids = undefined;
      throw e;
    }));
}

// Only public, year-qualified symbols are sent to the configured directory.
// The external service supplies an ID, never an approval or an arbitrary URL.
export const searchableSymbol = /^\d{1,6}\/\d{4}\/[A-ZĐÐ0-9-]{2,40}$/i;
export function canDiscover(row: Candidate) {
  return (
    !!process.env.APIBOX_API_KEY?.trim() &&
    !row.partial &&
    searchableSymbol.test(row.symbol) &&
    /^\d{4}-\d\d-\d\d$/.test(row.issueDate) &&
    !!key(row.issuingAuthority)
  );
}

let cooldown = 0;
export async function discoverId(row: Candidate): Promise<string | undefined> {
  if (!canDiscover(row) || Date.now() < cooldown) return;
  const { requestApiBox, ApiBoxHttpError } =
    await import("./apibox-sync.service");
  const local =
    /^(?:UBND|HĐND|Ủy ban nhân dân|Hội đồng nhân dân|Tỉnh|Thành phố)\s/iu.test(
      row.issuingAuthority,
    ) || /-(?:UBND|HĐND)$/i.test(row.symbol);
  const year = row.issueDate.slice(0, 4);
  const params = new URLSearchParams({
    q: symbolKey(row.symbol),
    scope: local ? "dp" : "tw",
    year_from: year,
    year_to: year,
    page_size: "50",
  });
  try {
    const result = await requestApiBox(
      "search?" + params,
      process.env.APIBOX_API_KEY!.trim(),
      (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(6000) }),
    );
    if (
      !Array.isArray(result.items) ||
      result.items.length >= 50 ||
      Number(result.total) > result.items.length
    )
      return;
    const matches = new Set<string>();
    for (const item of result.items) {
      if (
        !item ||
        symbolKey(item.number) !== symbolKey(row.symbol) ||
        key(item.agency) !== key(row.issuingAuthority) ||
        item.issuedDate !== row.issueDate.split("-").reverse().join("/")
      )
        continue;
      const id = String(item.id);
      if (!validPublicId.test(id)) return;
      matches.add(id);
    }
    return matches.size === 1 ? [...matches][0] : undefined;
  } catch (e) {
    const after = e instanceof ApiBoxHttpError ? e.retryAfter || "" : "";
    const until = /^\d+$/.test(after)
      ? Date.now() + Number(after) * 1000
      : Date.parse(after);
    cooldown = Date.now() + 60000;
    if (e instanceof ApiBoxHttpError && [401, 402, 403, 429].includes(e.status))
      cooldown = Math.max(
        cooldown,
        Number.isFinite(until) ? until : Date.now() + 3600000,
      );
    // Do not stall the official portal or other Ministry lookups on quota errors.
    return;
  }
}
