import mongoose from "mongoose";
import type { LegalTarget, Part } from "./legal-seed";
import { eligible } from "./legal-natural";

export type Decision = "review" | "published" | "rejected" | "withdrawn";
export type ReviewRecord = {
  _id: string;
  page: string;
  line: number;
  symbol: string;
  title: string;
  issuingAuthority: string;
  issueDate: string;
  identity: string;
  textHash: string;
  status: Decision;
  revision?: number;
  sourceUrl?: string;
  effectiveDate?: string;
  expiryDate?: string | null;
  jurisdiction?: string;
  field?: string;
  history?: {
    actor: string;
    at: Date;
    status: Decision;
    note: string;
    sourceUrl?: string;
  }[];
};
type TextPart = Pick<
  Part,
  "id" | "_id" | "article" | "clause" | "point" | "chapter" | "vector" | "text"
> & { position: number };
export const reviewRecords = () =>
  mongoose.connection.db!.collection<ReviewRecord>("legal_review_records");
export const reviewChunks = () =>
  mongoose.connection.db!.collection<TextPart>("legal_review_chunks");

let prepared: Promise<unknown> | undefined;
let database: typeof mongoose.connection.db;
export function prepareReview() {
  if (database !== mongoose.connection.db) {
    database = mongoose.connection.db;
    prepared = undefined;
  }
  return (prepared ??= reviewRecords()
    .createIndexes([
      { key: { status: 1, _id: 1 } },
      { key: { status: 1, symbol: 1, _id: 1 } },
      {
        key: { identity: 1 },
        unique: true,
        partialFilterExpression: { status: "published" },
      },
      {
        key: { sourceUrl: 1 },
        unique: true,
        partialFilterExpression: { status: "published" },
      },
    ])
    .catch((error) => {
      prepared = undefined;
      throw error;
    }));
}

function metadata(row: ReviewRecord) {
  if (
    row.status !== "published" ||
    !row.sourceUrl ||
    !row.effectiveDate ||
    !row.jurisdiction
  )
    return [];
  return [
    {
      id: row._id,
      symbol: row.symbol,
      title: row.title,
      issuingAuthority: row.issuingAuthority,
      field: row.field || "",
      jurisdiction: row.jurisdiction,
      issueDate: row.issueDate,
      effectiveDate: row.effectiveDate,
      expiryDate: row.expiryDate ?? null,
      sourceUrl: row.sourceUrl,
      status: "effective",
    },
  ];
}

export async function publishedEntries() {
  const rows = await reviewRecords()
    .find(
      { status: "published" },
      {
        projection: { history: 0 },
        hint: { status: 1, _id: 1 },
        maxTimeMS: 3000,
      },
    )
    .toArray()
    .catch((error) => {
      // During the initial background index build, keep the original
      // corpus available without scanning hundreds of thousands of rows.
      if ([2, 26, 27, 50].includes(error?.code)) return [];
      throw error;
    });
  return rows.flatMap(metadata);
}

// Staged text has no authority by itself. Recheck the live approval even
// when another instance still holds a cached catalog containing a withdrawn ID.
export async function publishedMatches(
  query: string,
  day: string,
  filters: Parameters<typeof eligible>[2],
  target: LegalTarget,
  allowed: string[],
): Promise<Part[]> {
  if (!allowed.length) return [];
  const matches = await reviewChunks()
    .find(
      {
        id: { $in: allowed },
        ...(!target.ids && { $text: { $search: target.anchor ?? query } }),
        ...(target.articles && { article: { $in: target.articles } }),
      },
      { promoteBuffers: true, maxTimeMS: 2500 },
    )
    .limit(target.ids && !target.terms ? 3000 : 300)
    .toArray();
  if (!matches.length) return [];
  const ids = [...new Set(matches.map((m) => m.id))];
  const rows = await reviewRecords()
    .find(
      { _id: { $in: ids }, status: "published" },
      { projection: { history: 0 } },
    )
    .toArray();
  const live = new Map(
    rows
      .flatMap(metadata)
      .filter((r) => eligible(r, day, filters))
      .map((r) => [r.id, r]),
  );
  return matches.flatMap(({ position, ...chunk }) => {
    const doc = live.get(chunk.id);
    return doc ? [{ ...chunk, ...doc }] : [];
  });
}
