import { createHash } from "node:crypto";

type Entry = { changeVerified?: boolean; text: string; citations: string[]; expires: number };
const entries = new Map<string, Entry>();
const ttl = 180_000;

// Always re-authorize and retrieve first. Reuse only the prose and citation
// numbers, never a user's source objects or a previous permission decision.
export function verifiedAnswerKey(
  scope: { companyCode: string; userId: string },
  query: string,
  asOf: Date,
  filters: object,
  evidence: unknown,
  analysis: unknown,
) {
  if (!scope.userId || (!analysis && process.env.LEGAL_CLAIM_REVIEW !== "true"))
    return;
  return createHash("sha256")
    .update(
      JSON.stringify([
        scope.companyCode,
        scope.userId,
        query,
        asOf.toISOString().slice(0, 10),
        filters,
        evidence,
        analysis,
      ]),
    )
    .digest("hex");
}

export function verifiedAnswer(key?: string) {
  if (!key) return;
  const hit = entries.get(key);
  if (hit && hit.expires > Date.now()) return hit;
  entries.delete(key);
}

export function rememberVerifiedAnswer(
  key: string,
  text: string,
  citations: string[],
  changeVerified?: boolean,
) {
  if (text.length > 16000 || !citations.length) return;
  if (entries.size >= 128) entries.delete(entries.keys().next().value!);
  const expires = Date.now() + ttl;
  entries.set(key, { text, citations, expires, changeVerified });
  setTimeout(() => {
    if (entries.get(key)?.expires === expires) entries.delete(key);
  }, ttl).unref();
}
